/**
 * Travala stay provider adapter (card + crypto).
 * When TRAVALA_API_KEY or TRAVALA_MCP_URL is set, queries live inventory and
 * normalizes into StayOption. When unset, returns { enabled: false, stays: [] }
 * with zero mock inventory.
 */
import {
  cacheGetOrSet,
  normalizeCacheKey,
  TRAVALA_RATE_LIMIT,
  withRateLimit,
} from "@/lib/cache/redis";
import {
  getTravalaApiBaseUrl,
  getTravalaApiKey,
  getTravalaMcpUrl,
  isTravalaConfigured,
} from "@/lib/providers/env";
import { ProviderHttpError, providerFetch } from "@/lib/providers/http";
import type {
  StayOption,
  StaySearchQuery,
} from "@/lib/providers/stay-types";

const SEARCH_TIMEOUT_MS = 25_000;
const STAYS_CACHE_TTL = 180;
const DEFAULT_API_BASE = "https://api.travala.com/v1";

export type TravalaSearchResult = {
  enabled: boolean;
  stays: StayOption[];
};

type TravalaStayRaw = {
  id?: string | number;
  hotelId?: string | number;
  hotel_id?: string | number;
  name?: string | null;
  hotelName?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  countryCode?: string | null;
  stars?: number | null;
  starRating?: number | null;
  rating?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  lat?: number | null;
  lng?: number | null;
  photo?: string | null;
  mainPhoto?: string | null;
  image?: string | null;
  currency?: string | null;
  total?: number | null;
  totalAmount?: number | null;
  price?: number | null;
  amount?: number | null;
  offerId?: string | null;
  rateId?: string | null;
  roomName?: string | null;
  boardName?: string | null;
  boardType?: string | null;
  refundable?: boolean | null;
  freeCancellation?: boolean | null;
  freeCancellationUntil?: string | null;
  cancelTime?: string | null;
  bookingUrl?: string | null;
  deepLink?: string | null;
  url?: string | null;
  paymentMethods?: string[] | null;
};

function asList(payload: unknown): TravalaStayRaw[] {
  if (Array.isArray(payload)) return payload as TravalaStayRaw[];
  if (!payload || typeof payload !== "object") return [];
  const row = payload as Record<string, unknown>;
  for (const key of ["stays", "hotels", "data", "results", "items"]) {
    if (Array.isArray(row[key])) return row[key] as TravalaStayRaw[];
  }
  if (row.result && typeof row.result === "object") return asList(row.result);
  return [];
}

function majorAmount(raw: TravalaStayRaw): number | null {
  for (const value of [raw.totalAmount, raw.total, raw.price, raw.amount]) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

function bookingHandoffUrl(raw: TravalaStayRaw, hotelId: string): string | null {
  const direct =
    (typeof raw.bookingUrl === "string" && raw.bookingUrl.trim()) ||
    (typeof raw.deepLink === "string" && raw.deepLink.trim()) ||
    (typeof raw.url === "string" && raw.url.trim()) ||
    "";
  if (direct) return direct;
  if (!hotelId) return null;
  return `https://www.travala.com/hotel/${encodeURIComponent(hotelId)}`;
}

export function normalizeTravalaStay(
  raw: TravalaStayRaw,
  fallbackCurrency = "USD",
): StayOption | null {
  const hotelId = String(raw.hotelId ?? raw.hotel_id ?? raw.id ?? "").trim();
  if (!hotelId) return null;

  const totalAmount = majorAmount(raw);
  const currency =
    (typeof raw.currency === "string" && raw.currency.trim().toUpperCase()) ||
    fallbackCurrency;
  const refundable = Boolean(raw.refundable ?? raw.freeCancellation);
  const cancelTime = raw.freeCancellationUntil ?? raw.cancelTime ?? null;
  const offerId =
    (typeof raw.offerId === "string" && raw.offerId.trim()) ||
    (typeof raw.rateId === "string" && raw.rateId.trim()) ||
    `travala:${hotelId}`;

  const paymentMethods = Array.isArray(raw.paymentMethods)
    ? raw.paymentMethods
        .map((m) => String(m).toLowerCase())
        .filter((m): m is "card" | "crypto" => m === "card" || m === "crypto")
    : (["card", "crypto"] as const);

  const methods = paymentMethods.length
    ? Array.from(new Set(paymentMethods))
    : (["card", "crypto"] as Array<"card" | "crypto">);

  return {
    provider: "travala",
    paymentMethods: methods,
    hotelId,
    name: raw.name ?? raw.hotelName ?? null,
    address: raw.address ?? null,
    city: raw.city ?? null,
    country: raw.country ?? raw.countryCode ?? null,
    starRating:
      typeof raw.starRating === "number"
        ? raw.starRating
        : typeof raw.stars === "number"
          ? raw.stars
          : null,
    rating: typeof raw.rating === "number" ? raw.rating : null,
    latitude:
      typeof raw.latitude === "number"
        ? raw.latitude
        : typeof raw.lat === "number"
          ? raw.lat
          : null,
    longitude:
      typeof raw.longitude === "number"
        ? raw.longitude
        : typeof raw.lng === "number"
          ? raw.lng
          : null,
    mainPhoto: raw.mainPhoto ?? raw.photo ?? raw.image ?? null,
    rates:
      totalAmount == null
        ? []
        : [
            {
              offerId,
              name: raw.roomName ?? null,
              boardName: raw.boardName ?? null,
              boardType: raw.boardType ?? null,
              totalAmount,
              currency,
              cancellationPolicies: {
                refundableTag: refundable ? "RFN" : "NRFN",
                cancelTime,
                amount: null,
                currency: null,
                timezone: "GMT",
                infos: cancelTime
                  ? [
                      {
                        cancelTime,
                        amount: 0,
                        currency,
                        type: "free_cancellation",
                        timezone: "GMT",
                      },
                    ]
                  : [],
              },
            },
          ],
    refundableDelta: null,
    currency,
    bookingUrl: bookingHandoffUrl(raw, hotelId),
    deepLink: bookingHandoffUrl(raw, hotelId),
  };
}

function travalaCacheKey(input: StaySearchQuery): string {
  return normalizeCacheKey([
    "travala",
    "stays",
    "search",
    input.checkin,
    input.checkout,
    input.currency ?? "USD",
    input.adults ?? 2,
    input.cityName,
    input.countryCode,
    input.placeId,
    input.latitude,
    input.longitude,
    input.radius,
    input.limit ?? 20,
  ]);
}

async function travalaRestSearch(input: StaySearchQuery): Promise<StayOption[]> {
  const apiKey = getTravalaApiKey();
  if (!apiKey) return [];

  const base = (getTravalaApiBaseUrl() || DEFAULT_API_BASE).replace(/\/$/, "");
  const currency = input.currency ?? "USD";
  const response = await withRateLimit(TRAVALA_RATE_LIMIT, () =>
    providerFetch<unknown>({
      provider: "travala",
      url: `${base}/stays/search`,
      method: "POST",
      timeoutMs: SEARCH_TIMEOUT_MS,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "X-API-Key": apiKey,
      },
      body: {
        checkin: input.checkin,
        checkout: input.checkout,
        currency,
        adults: input.adults ?? 2,
        cityName: input.cityName,
        countryCode: input.countryCode,
        placeId: input.placeId,
        latitude: input.latitude,
        longitude: input.longitude,
        radius: input.radius,
        limit: input.limit ?? 20,
        guestNationality: input.guestNationality ?? "US",
      },
    }),
  );

  return asList(response)
    .map((row) => normalizeTravalaStay(row, currency))
    .filter((stay): stay is StayOption => Boolean(stay));
}

async function travalaMcpSearch(input: StaySearchQuery): Promise<StayOption[]> {
  const mcpUrl = getTravalaMcpUrl();
  if (!mcpUrl) return [];

  const currency = input.currency ?? "USD";
  const apiKey = getTravalaApiKey();
  const response = await withRateLimit(TRAVALA_RATE_LIMIT, () =>
    providerFetch<unknown>({
      provider: "travala",
      url: mcpUrl,
      method: "POST",
      timeoutMs: SEARCH_TIMEOUT_MS,
      headers: {
        ...(apiKey
          ? { Authorization: `Bearer ${apiKey}`, "X-API-Key": apiKey }
          : {}),
      },
      body: {
        jsonrpc: "2.0",
        id: "travis-travala-stays",
        method: "tools/call",
        params: {
          name: "search_stays",
          arguments: {
            checkin: input.checkin,
            checkout: input.checkout,
            currency,
            adults: input.adults ?? 2,
            cityName: input.cityName,
            countryCode: input.countryCode,
            placeId: input.placeId,
            latitude: input.latitude,
            longitude: input.longitude,
            limit: input.limit ?? 20,
          },
        },
      },
    }),
  );

  const row = response && typeof response === "object" ? (response as Record<string, unknown>) : {};
  const result = row.result ?? row;
  return asList(result)
    .map((item) => normalizeTravalaStay(item, currency))
    .filter((stay): stay is StayOption => Boolean(stay));
}

/**
 * Search Travala stays. Never invents inventory when credentials are missing
 * or the upstream call fails open into empty results for aggregator resilience.
 */
export async function searchTravalaStays(input: StaySearchQuery): Promise<TravalaSearchResult> {
  if (!isTravalaConfigured()) {
    return { enabled: false, stays: [] };
  }

  const key = travalaCacheKey(input);
  try {
    const stays = await cacheGetOrSet(key, STAYS_CACHE_TTL, async () => {
      if (getTravalaMcpUrl()) {
        try {
          return await travalaMcpSearch(input);
        } catch (error) {
          if (getTravalaApiKey()) return travalaRestSearch(input);
          throw error;
        }
      }
      return travalaRestSearch(input);
    });
    return { enabled: true, stays };
  } catch (error) {
    if (error instanceof ProviderHttpError && (error.status === 404 || error.status === 501)) {
      return { enabled: true, stays: [] };
    }
    throw error;
  }
}

export { isTravalaConfigured };
