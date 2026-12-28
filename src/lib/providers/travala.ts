/**
 * Travala stay provider adapter (Mode A deep-link + MCP search when configured).
 * Never invents inventory: unconfigured credentials return enabled: false.
 */

import {
  cacheGetOrSet,
  normalizeCacheKey,
  withRateLimit,
  type RateLimitOptions,
} from "@/lib/cache/redis";
import { providerFetch } from "@/lib/providers/http";
import type { StayOption, StayRate } from "@/lib/providers/stay-types";

const SEARCH_TIMEOUT_MS = 25_000;
const STAYS_CACHE_TTL = 180;
const DEFAULT_MCP_URL = "https://travel-mcp.travala.com/mcp";

export type TravalaStaySearchInput = {
  location: string;
  checkin: string;
  checkout: string;
  adults?: number;
  rooms?: Array<{ adults: number; children?: number[] }>;
  currency?: string;
  latitude?: number;
  longitude?: number;
  limit?: number;
  minPrice?: number;
  maxPrice?: number;
};

export type TravalaSearchResult = {
  enabled: boolean;
  stays: StayOption[];
  sessionId: string | null;
};

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

export const TRAVALA_RATE_LIMIT: RateLimitOptions = {
  name: "travala",
  maxRequests: positiveInt(process.env.TRAVALA_RATE_LIMIT_PER_MIN, 30),
  windowMs: 60_000,
};

export function getTravalaApiKey(): string | null {
  const key = process.env.TRAVALA_API_KEY?.trim() || "";
  return key || null;
}

export function getTravalaMcpUrl(): string | null {
  const url = process.env.TRAVALA_MCP_URL?.trim() || "";
  return url || null;
}

export function getTravalaAffiliateId(): string | null {
  const id =
    process.env.TRAVALA_AFFILIATE_ID?.trim() ||
    process.env.TRAVALA_AFFILIATE_REF?.trim() ||
    "";
  return id || null;
}

export function isTravalaConfigured(): boolean {
  return Boolean(getTravalaApiKey() || getTravalaMcpUrl());
}

function roomOccupancyStrings(input: TravalaStaySearchInput): string[] {
  if (input.rooms?.length) {
    return input.rooms.map((room) => {
      const kids = (room.children ?? []).filter((age) => Number.isFinite(age));
      return kids.length ? `${room.adults},${kids.join(",")}` : String(room.adults);
    });
  }
  return [String(input.adults ?? 2)];
}

export function buildTravalaBookingUrl(input: {
  hotelId: string;
  checkin: string;
  checkout: string;
  packageId?: string | null;
  location?: string;
}): string {
  const base = `https://www.travala.com/hotel/${encodeURIComponent(input.hotelId)}`;
  const params = new URLSearchParams();
  params.set("checkIn", input.checkin);
  params.set("checkOut", input.checkout);
  if (input.packageId) params.set("packageId", input.packageId);
  if (input.location) params.set("destination", input.location);
  const affiliate = getTravalaAffiliateId();
  if (affiliate) params.set("ref", affiliate);
  return `${base}?${params.toString()}`;
}

function parseRefundability(raw: unknown): StayRate["cancellationPolicies"] {
  const text = typeof raw === "string" ? raw.toLowerCase() : "";
  if (text.includes("free_cancellation") || text.includes("free cancellation")) {
    const match = text.match(/(\d{4}-\d{2}-\d{2})/);
    return {
      refundableTag: "RFN",
      cancelTime: match ? `${match[1]} 00:00:00` : null,
      amount: 0,
      currency: null,
      timezone: "GMT",
    };
  }
  if (text.includes("non") || text.includes("nrfn")) {
    return {
      refundableTag: "NRFN",
      cancelTime: null,
      amount: null,
      currency: null,
      timezone: "GMT",
    };
  }
  return {
    refundableTag: "NRFN",
    cancelTime: null,
    amount: null,
    currency: null,
    timezone: "GMT",
  };
}

type TravalaHotelRaw = {
  hotelId?: string | number;
  id?: string | number;
  name?: string | null;
  rating?: number | null;
  star?: number | null;
  stars?: number | null;
  pricePerNight?: number | null;
  totalPrice?: number | null;
  price?: number | null;
  currency?: string | null;
  packageId?: string | null;
  offerId?: string | null;
  refundability?: string | null;
  freeCancellationUntil?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  photo?: string | null;
  mainPhoto?: string | null;
  image?: string | null;
  bookingUrl?: string | null;
  url?: string | null;
};

function nightsBetween(checkin: string, checkout: string): number {
  const start = Date.parse(`${checkin}T00:00:00Z`);
  const end = Date.parse(`${checkout}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  return Math.max(1, Math.round((end - start) / 86_400_000));
}

export function normalizeTravalaHotel(
  raw: TravalaHotelRaw,
  input: TravalaStaySearchInput,
): StayOption | null {
  const hotelId = String(raw.hotelId ?? raw.id ?? "").trim();
  if (!hotelId) return null;

  const currency = (raw.currency || input.currency || "USD").toUpperCase();
  const nights = nightsBetween(input.checkin, input.checkout);
  const total =
    typeof raw.totalPrice === "number"
      ? raw.totalPrice
      : typeof raw.price === "number"
        ? raw.price
        : typeof raw.pricePerNight === "number"
          ? raw.pricePerNight * nights
          : null;
  const offerId =
    (typeof raw.packageId === "string" && raw.packageId.trim()) ||
    (typeof raw.offerId === "string" && raw.offerId.trim()) ||
    null;

  const cancellation = raw.freeCancellationUntil
    ? {
        refundableTag: "RFN" as const,
        cancelTime: `${String(raw.freeCancellationUntil).slice(0, 10)} 00:00:00`,
        amount: 0,
        currency,
        timezone: "GMT",
      }
    : parseRefundability(raw.refundability);

  const rate: StayRate = {
    offerId,
    name: null,
    boardName: null,
    boardType: null,
    totalAmount: total,
    currency,
    cancellationPolicies: cancellation,
  };

  const bookingUrl =
    (typeof raw.bookingUrl === "string" && raw.bookingUrl.trim()) ||
    (typeof raw.url === "string" && raw.url.trim()) ||
    buildTravalaBookingUrl({
      hotelId,
      checkin: input.checkin,
      checkout: input.checkout,
      packageId: offerId,
      location: input.location,
    });

  return {
    provider: "travala",
    hotelId,
    offerId,
    name: raw.name ?? null,
    address: raw.address ?? null,
    city: raw.city ?? null,
    country: raw.country ?? null,
    starRating:
      typeof raw.star === "number"
        ? raw.star
        : typeof raw.stars === "number"
          ? raw.stars
          : null,
    rating: typeof raw.rating === "number" ? raw.rating : null,
    latitude: typeof raw.latitude === "number" ? raw.latitude : null,
    longitude: typeof raw.longitude === "number" ? raw.longitude : null,
    mainPhoto: raw.mainPhoto ?? raw.photo ?? raw.image ?? null,
    rates: [rate],
    refundableDelta: null,
    currency,
    paymentMethods: ["card", "crypto"],
    bookingUrl,
  };
}

function extractHotels(payload: unknown): { sessionId: string | null; hotels: TravalaHotelRaw[] } {
  if (!payload || typeof payload !== "object") {
    return { sessionId: null, hotels: [] };
  }
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object"
      ? (root.data as Record<string, unknown>)
      : root;
  const sessionId =
    typeof data.sessionId === "string"
      ? data.sessionId
      : typeof root.sessionId === "string"
        ? root.sessionId
        : null;
  const hotelsRaw = data.hotels ?? data.results ?? root.hotels ?? root.results;
  const hotels = Array.isArray(hotelsRaw) ? (hotelsRaw as TravalaHotelRaw[]) : [];
  return { sessionId, hotels };
}

async function searchViaRest(
  baseUrl: string,
  apiKey: string | null,
  input: TravalaStaySearchInput,
): Promise<{ sessionId: string | null; hotels: TravalaHotelRaw[] }> {
  const url = new URL("/searching/mcp/search-hotel", baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  const body: Record<string, unknown> = {
    location: input.location,
    checkIn: input.checkin,
    checkOut: input.checkout,
    rooms: roomOccupancyStrings(input),
    limit: input.limit ?? 20,
  };
  if (typeof input.latitude === "number") body.lat = input.latitude;
  if (typeof input.longitude === "number") body.lng = input.longitude;
  if (typeof input.minPrice === "number") body.minPrice = input.minPrice;
  if (typeof input.maxPrice === "number") body.maxPrice = input.maxPrice;

  const response = await providerFetch<unknown>({
    provider: "travala",
    url: url.toString(),
    method: "POST",
    timeoutMs: SEARCH_TIMEOUT_MS,
    headers: {
      ...(apiKey ? { Authorization: `Bearer ${apiKey}`, "X-API-Key": apiKey } : {}),
    },
    body,
  });
  return extractHotels(response);
}

async function searchViaMcp(
  mcpUrl: string,
  apiKey: string | null,
  input: TravalaStaySearchInput,
): Promise<{ sessionId: string | null; hotels: TravalaHotelRaw[] }> {
  const response = await providerFetch<{
    result?: { content?: Array<{ type?: string; text?: string }> };
  }>({
    provider: "travala",
    url: mcpUrl,
    method: "POST",
    timeoutMs: SEARCH_TIMEOUT_MS,
    headers: {
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "travala_search_hotel",
        arguments: {
          location: input.location,
          checkIn: input.checkin,
          checkOut: input.checkout,
          rooms: roomOccupancyStrings(input),
          lat: input.latitude,
          lng: input.longitude,
          minPrice: input.minPrice,
          maxPrice: input.maxPrice,
          response_format: "json",
        },
      },
    },
  });

  const text = response.result?.content?.find((c) => c.type === "text")?.text;
  if (!text) return { sessionId: null, hotels: [] };
  try {
    return extractHotels(JSON.parse(text));
  } catch {
    return { sessionId: null, hotels: [] };
  }
}

export function travalaSearchCacheKey(input: TravalaStaySearchInput): string {
  return normalizeCacheKey([
    "travala",
    "stays",
    "search",
    input.location,
    input.checkin,
    input.checkout,
    roomOccupancyStrings(input).join(";"),
    input.currency ?? "USD",
    input.latitude,
    input.longitude,
    input.limit ?? 20,
    input.minPrice,
    input.maxPrice,
  ]);
}

/**
 * Search Travala stays. Returns { enabled: false, stays: [] } when unconfigured.
 */
export async function searchTravalaStays(
  input: TravalaStaySearchInput,
): Promise<TravalaSearchResult> {
  if (!isTravalaConfigured()) {
    return { enabled: false, stays: [], sessionId: null };
  }

  const location = input.location.trim();
  if (!location || !input.checkin || !input.checkout) {
    return { enabled: true, stays: [], sessionId: null };
  }

  const key = travalaSearchCacheKey(input);
  return cacheGetOrSet(key, STAYS_CACHE_TTL, async () =>
    withRateLimit(TRAVALA_RATE_LIMIT, async () => {
      const apiKey = getTravalaApiKey();
      const mcpUrl = getTravalaMcpUrl();
      const raw = mcpUrl
        ? await searchViaMcp(mcpUrl, apiKey, input)
        : await searchViaRest(
            process.env.TRAVALA_API_BASE_URL?.trim() || "https://api.travala.com",
            apiKey,
            input,
          );

      const stays = raw.hotels
        .map((hotel) => normalizeTravalaHotel(hotel, input))
        .filter((stay): stay is StayOption => Boolean(stay))
        .slice(0, input.limit ?? 20);

      return {
        enabled: true,
        stays,
        sessionId: raw.sessionId,
      };
    }),
  );
}

export { DEFAULT_MCP_URL };
