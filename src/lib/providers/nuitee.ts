/**
 * Nuitee LiteAPI provider (stays, experiences, eSIM).
 * Data/search: https://api.liteapi.travel/v3.0
 * Book: https://book.liteapi.travel/v3.0
 */

import {
  cacheGetOrSet,
  normalizeCacheKey,
  NUITEE_RATE_LIMIT,
  withRateLimit,
} from "@/lib/cache/redis";
import { getNuiteeApiKey, isNuiteeConfigured } from "@/lib/providers/env";
import { providerFetch } from "@/lib/providers/http";

const DATA_BASE = "https://api.liteapi.travel/v3.0";
const BOOK_BASE = "https://book.liteapi.travel/v3.0";
const SEARCH_TIMEOUT_MS = 25_000;
const STAYS_CACHE_TTL = 180;
const HOTEL_CACHE_TTL = 900;
const EXPERIENCES_CACHE_TTL = 600;
const ESIM_CACHE_TTL = 900;

export type RefundableTag = "RFN" | "NRFN";

export type NormalizedCancelPolicy = {
  refundableTag: RefundableTag;
  cancelTime: string | null;
  amount: number | null;
  currency: string | null;
  timezone: string | null;
  infos: Array<{
    cancelTime: string | null;
    amount: number | null;
    currency: string | null;
    type: string | null;
    timezone: string | null;
  }>;
};

export type NormalizedStayRate = {
  offerId: string | null;
  name: string | null;
  boardName: string | null;
  boardType: string | null;
  totalAmount: number | null;
  currency: string | null;
  cancellationPolicies: NormalizedCancelPolicy;
};

export type NormalizedStayOption = {
  hotelId: string;
  name: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  starRating: number | null;
  rating: number | null;
  latitude: number | null;
  longitude: number | null;
  mainPhoto: string | null;
  rates: NormalizedStayRate[];
  /** Cheapest RFN total minus cheapest NRFN total when both exist (plain dollars). */
  refundableDelta: number | null;
  currency: string | null;
};

export type StaySearchInput = {
  checkin: string;
  checkout: string;
  currency?: string;
  adults?: number;
  hotelIds?: string[];
  cityName?: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  radius?: number;
  placeId?: string;
  limit?: number;
  /** Use min-rates (lighter) for map pins. */
  minRatesOnly?: boolean;
};

type CancelPolicyInfoRaw = {
  cancelTime?: string | null;
  amount?: number | null;
  currency?: string | null;
  type?: string | null;
  timezone?: string | null;
};

type CancellationPoliciesRaw = {
  refundableTag?: string | null;
  cancelPolicyInfos?: CancelPolicyInfoRaw[] | null;
  hotelRemarks?: string[] | null;
} | null;

type RateRaw = {
  offerId?: string | null;
  name?: string | null;
  boardName?: string | null;
  boardType?: string | null;
  retailRate?: {
    total?: Array<{ amount?: number; currency?: string }> | null;
  } | null;
  cancellationPolicies?: CancellationPoliciesRaw;
};

type HotelRatesRaw = {
  hotelId?: string | number;
  name?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  starRating?: number | null;
  rating?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  main_photo?: string | null;
  mainPhoto?: string | null;
  hotelDescription?: string | null;
  roomTypes?: Array<{ rates?: RateRaw[] }> | null;
  rates?: RateRaw[] | null;
};

function parseRefundableTag(raw: string | null | undefined): RefundableTag {
  return raw === "RFN" ? "RFN" : "NRFN";
}

export function normalizeCancellationPolicies(
  raw: CancellationPoliciesRaw,
): NormalizedCancelPolicy {
  const infos = (raw?.cancelPolicyInfos ?? []).map((info) => ({
    cancelTime: info.cancelTime ?? null,
    amount: typeof info.amount === "number" ? info.amount : null,
    currency: info.currency ?? null,
    type: info.type ?? null,
    timezone: info.timezone ?? "GMT",
  }));

  // Prefer the earliest non-zero fee deadline for display; fall back to first.
  const primary =
    infos.find((info) => info.amount !== null && info.amount > 0) ?? infos[0] ?? null;

  return {
    refundableTag: parseRefundableTag(raw?.refundableTag),
    cancelTime: primary?.cancelTime ?? null,
    amount: primary?.amount ?? null,
    currency: primary?.currency ?? null,
    timezone: primary?.timezone ?? "GMT",
    infos,
  };
}

export function normalizeStayRate(raw: RateRaw): NormalizedStayRate {
  const total = raw.retailRate?.total?.[0];
  return {
    offerId: raw.offerId ?? null,
    name: raw.name ?? null,
    boardName: raw.boardName ?? null,
    boardType: raw.boardType ?? null,
    totalAmount: typeof total?.amount === "number" ? total.amount : null,
    currency: total?.currency ?? null,
    cancellationPolicies: normalizeCancellationPolicies(raw.cancellationPolicies ?? null),
  };
}

/**
 * Plain-dollar delta: cheapest refundable (RFN) total minus cheapest
 * non-refundable (NRFN) total when both exist for the hotel. Positive means
 * RFN costs more. Null when either side is missing.
 */
export function computeRefundableDelta(rates: NormalizedStayRate[]): number | null {
  let cheapestRfn: number | null = null;
  let cheapestNrfn: number | null = null;

  for (const rate of rates) {
    if (typeof rate.totalAmount !== "number") continue;
    if (rate.cancellationPolicies.refundableTag === "RFN") {
      cheapestRfn =
        cheapestRfn === null
          ? rate.totalAmount
          : Math.min(cheapestRfn, rate.totalAmount);
    } else {
      cheapestNrfn =
        cheapestNrfn === null
          ? rate.totalAmount
          : Math.min(cheapestNrfn, rate.totalAmount);
    }
  }

  if (cheapestRfn === null || cheapestNrfn === null) return null;
  // Round to cents for stable plain-dollar display.
  return Math.round((cheapestRfn - cheapestNrfn) * 100) / 100;
}

export function normalizeStayOption(raw: HotelRatesRaw): NormalizedStayOption {
  const nestedRates = (raw.roomTypes ?? []).flatMap((room) => room.rates ?? []);
  const rates = [...(raw.rates ?? []), ...nestedRates].map(normalizeStayRate);

  return {
    hotelId: String(raw.hotelId ?? ""),
    name: raw.name ?? null,
    address: raw.address ?? null,
    city: raw.city ?? null,
    country: raw.country ?? null,
    starRating: typeof raw.starRating === "number" ? raw.starRating : null,
    rating: typeof raw.rating === "number" ? raw.rating : null,
    latitude: typeof raw.latitude === "number" ? raw.latitude : null,
    longitude: typeof raw.longitude === "number" ? raw.longitude : null,
    mainPhoto: raw.mainPhoto ?? raw.main_photo ?? null,
    rates,
    refundableDelta: computeRefundableDelta(rates),
    currency: rates.find((r) => r.currency)?.currency ?? null,
  };
}

async function nuiteeRequest<T>(
  base: string,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    query?: Record<string, string | number | undefined>;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const apiKey = getNuiteeApiKey();
  if (!apiKey) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }

  const url = new URL(path.startsWith("http") ? path : `${base}${path}`);
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value === undefined || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }

  return withRateLimit(NUITEE_RATE_LIMIT, () =>
    providerFetch<T>({
      provider: "nuitee",
      url: url.toString(),
      method: options.method,
      body: options.body,
      timeoutMs: options.timeoutMs ?? SEARCH_TIMEOUT_MS,
      headers: {
        "X-API-Key": apiKey,
      },
    }),
  );
}

export function staySearchCacheKey(input: StaySearchInput): string {
  return normalizeCacheKey([
    "nuitee",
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
    (input.hotelIds ?? []).join(","),
    input.minRatesOnly ? "min" : "full",
    input.limit ?? 50,
  ]);
}

export async function searchStays(input: StaySearchInput): Promise<NormalizedStayOption[]> {
  if (!isNuiteeConfigured()) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }

  const key = staySearchCacheKey(input);
  return cacheGetOrSet(key, STAYS_CACHE_TTL, async () => {
    const adults = input.adults ?? 2;
    const currency = input.currency ?? "USD";
    const path = input.minRatesOnly ? "/hotels/min-rates" : "/hotels/rates";

    const body: Record<string, unknown> = {
      checkin: input.checkin,
      checkout: input.checkout,
      currency,
      occupancies: [{ adults }],
      guestNationality: "US",
      includeHotelData: true,
      maxRatesPerHotel: input.minRatesOnly ? 1 : 5,
      limit: input.limit ?? 50,
    };

    if (input.hotelIds?.length) body.hotelIds = input.hotelIds;
    if (input.cityName) body.cityName = input.cityName;
    if (input.countryCode) body.countryCode = input.countryCode;
    if (typeof input.latitude === "number" && typeof input.longitude === "number") {
      body.latitude = input.latitude;
      body.longitude = input.longitude;
      body.radius = input.radius ?? 5000;
    }
    if (input.placeId) body.placeId = input.placeId;

    const response = await nuiteeRequest<{ data?: HotelRatesRaw[] }>(DATA_BASE, path, {
      method: "POST",
      body,
      timeoutMs: SEARCH_TIMEOUT_MS,
    });

    return (response.data ?? []).map(normalizeStayOption);
  });
}

export async function getHotelDetails(hotelId: string): Promise<{
  hotel: unknown;
  reviews: unknown;
}> {
  if (!isNuiteeConfigured()) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }

  const key = normalizeCacheKey(["nuitee", "hotel", hotelId]);
  return cacheGetOrSet(key, HOTEL_CACHE_TTL, async () => {
    const [hotel, reviews] = await Promise.all([
      nuiteeRequest<{ data?: unknown }>(DATA_BASE, "/data/hotel", {
        query: { hotelId },
      }),
      nuiteeRequest<{ data?: unknown }>(DATA_BASE, "/data/reviews", {
        query: { hotelId, getSentiment: "true" },
      }),
    ]);

    return {
      hotel: hotel.data ?? hotel,
      reviews: reviews.data ?? reviews,
    };
  });
}

export type ExperienceSearchInput = {
  language?: string;
  currency?: string;
  textSearch?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  limit?: number;
};

export async function searchExperiences(input: ExperienceSearchInput): Promise<unknown[]> {
  if (!isNuiteeConfigured()) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }

  const language = input.language ?? "en";
  const currency = input.currency ?? "USD";
  const key = normalizeCacheKey([
    "nuitee",
    "experiences",
    language,
    currency,
    input.textSearch,
    input.latitude,
    input.longitude,
    input.radiusKm,
    input.limit ?? 20,
  ]);

  return cacheGetOrSet(key, EXPERIENCES_CACHE_TTL, async () => {
    const query: Record<string, string | number | undefined> = {
      language,
      currency,
      textSearch: input.textSearch,
      "pagination[limit]": input.limit ?? 20,
    };
    if (
      typeof input.latitude === "number" &&
      typeof input.longitude === "number" &&
      typeof input.radiusKm === "number"
    ) {
      query["location[latitude]"] = input.latitude;
      query["location[longitude]"] = input.longitude;
      query["location[radiusKm]"] = input.radiusKm;
    }

    const response = await nuiteeRequest<{ data?: unknown[] }>(
      DATA_BASE,
      "/experiences/tours",
      { query },
    );
    return response.data ?? [];
  });
}

export async function listEsimPackages(destinationCode: string): Promise<unknown[]> {
  if (!isNuiteeConfigured()) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }

  const code = destinationCode.trim().toUpperCase();
  const key = normalizeCacheKey(["nuitee", "esim", code]);
  return cacheGetOrSet(key, ESIM_CACHE_TTL, async () => {
    const response = await nuiteeRequest<{ data?: unknown[] }>(
      DATA_BASE,
      `/data/esimply/destinations/${encodeURIComponent(code)}/packages`,
    );
    return response.data ?? [];
  });
}

/** Book base exported for Step 3 booking routes. */
export const NUITEE_BOOK_BASE = BOOK_BASE;

export { isNuiteeConfigured };
