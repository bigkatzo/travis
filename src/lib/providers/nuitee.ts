/**
 * Nuitee LiteAPI provider (stays, experiences, eSIM).
 * Data/search: https://api.liteapi.travel/v3.0
 * Book: https://book.liteapi.travel/v3.0
 *
 * Field paths verified in docs/PROVIDER_PLAYBOOK.md (live sandbox Dec 2026).
 */

import {
  cacheGetOrSet,
  normalizeCacheKey,
  NUITEE_RATE_LIMIT,
  withRateLimit,
} from "@/lib/cache/redis";
import { getNuiteeApiKey, isNuiteeConfigured } from "@/lib/providers/env";
import { ProviderHttpError, providerFetch } from "@/lib/providers/http";

const DATA_BASE = "https://api.liteapi.travel/v3.0";
const BOOK_BASE = "https://book.liteapi.travel/v3.0";
const SEARCH_TIMEOUT_MS = 25_000;
const STAYS_CACHE_TTL = 180;
const HOTEL_CACHE_TTL = 900;
const CATALOG_CACHE_TTL = 7 * 24 * 3600;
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

export type OccupancyInput = {
  adults: number;
  children?: number[];
};

export type StaySearchInput = {
  checkin: string;
  checkout: string;
  currency?: string;
  adults?: number;
  /** Multi-room occupancies. When set, overrides `adults`. */
  occupancies?: OccupancyInput[];
  hotelIds?: string[];
  cityName?: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  radius?: number;
  placeId?: string;
  limit?: number;
  /** Use min-rates (lighter) for map pins. Requires hotelIds (resolved if missing). */
  minRatesOnly?: boolean;
  guestNationality?: string;
  roomMapping?: boolean;
};

/**
 * Build the hotels/rates location fields. When placeId is set, omit lat/lng
 * (Nuitee returns 0 results when both are combined).
 */
export function stayLocationParams(input: {
  placeId?: string;
  cityName?: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  radius?: number;
}): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (input.placeId) {
    out.placeId = input.placeId;
  } else if (
    typeof input.latitude === "number" &&
    typeof input.longitude === "number"
  ) {
    out.latitude = input.latitude;
    out.longitude = input.longitude;
    out.radius = input.radius ?? 5000;
  }
  if (input.cityName) out.cityName = input.cityName;
  if (input.countryCode) out.countryCode = input.countryCode;
  return out;
}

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
  rateId?: string | null;
  name?: string | null;
  boardName?: string | null;
  boardType?: string | null;
  occupancyNumber?: number | null;
  retailRate?: {
    total?: Array<{ amount?: number; currency?: string }> | null;
  } | null;
  cancellationPolicies?: CancellationPoliciesRaw;
};

/** One bookable offer. offerId and offerRetailRate live here, not on rates[]. */
export type RoomTypeRaw = {
  offerId?: string | null;
  roomTypeId?: string | null;
  offerRetailRate?: { amount?: number; currency?: string } | null;
  suggestedSellingPrice?: { amount?: number; currency?: string } | null;
  rates?: RateRaw[] | null;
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
  roomTypes?: RoomTypeRaw[] | null;
  rates?: RateRaw[] | null;
  /** min-rates pin price */
  price?: number | null;
  offerId?: string | null;
};

/** Top-level hotels[] when includeHotelData: true (join by id === data[].hotelId). */
export type HotelsMetaRaw = {
  id?: string | number;
  name?: string | null;
  main_photo?: string | null;
  thumbnail?: string | null;
  address?: string | null;
  country_code?: string | null;
  city_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  rating?: number | null;
  stars?: number | null;
  review_count?: number | null;
};

export type HotelCatalogEntry = {
  id: string;
  name: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  starRating: number | null;
  rating: number | null;
  latitude: number | null;
  longitude: number | null;
  mainPhoto: string | null;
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

/**
 * Normalize a single rate row. Prefer room-type offerId / offerRetailRate when
 * provided (verified: rates[] never carry offerId; multi-room total is on the
 * room type).
 */
export function normalizeStayRate(
  raw: RateRaw,
  roomType?: Pick<RoomTypeRaw, "offerId" | "offerRetailRate"> | null,
): NormalizedStayRate {
  const offerTotal = roomType?.offerRetailRate;
  const perRoomTotal = raw.retailRate?.total?.[0];
  const amount =
    typeof offerTotal?.amount === "number"
      ? offerTotal.amount
      : typeof perRoomTotal?.amount === "number"
        ? perRoomTotal.amount
        : null;
  const currency = offerTotal?.currency ?? perRoomTotal?.currency ?? null;

  return {
    offerId: roomType?.offerId ?? raw.offerId ?? null,
    name: raw.name ?? null,
    boardName: raw.boardName ?? null,
    boardType: raw.boardType ?? null,
    totalAmount: amount,
    currency,
    cancellationPolicies: normalizeCancellationPolicies(raw.cancellationPolicies ?? null),
  };
}

/** One NormalizedStayRate per roomTypes[] entry (one bookable offer). */
export function normalizeStayRateFromRoomType(roomType: RoomTypeRaw): NormalizedStayRate {
  const firstRate = roomType.rates?.[0] ?? {};
  return normalizeStayRate(firstRate, roomType);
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

/**
 * Join top-level hotels[] metadata onto data[] by id === hotelId.
 * Arrays return in different orders (verified); never join by index.
 */
export function joinHotelsMetadata(
  data: HotelRatesRaw[],
  hotels: HotelsMetaRaw[] = [],
): HotelRatesRaw[] {
  if (!hotels.length) return data;
  const byId = new Map(
    hotels
      .filter((h) => h.id !== undefined && h.id !== null)
      .map((h) => [String(h.id), h]),
  );

  return data.map((item) => {
    const meta = byId.get(String(item.hotelId ?? ""));
    if (!meta) return item;
    return {
      ...item,
      name: meta.name ?? item.name ?? null,
      address: meta.address ?? item.address ?? null,
      city: meta.city_name ?? item.city ?? null,
      country: meta.country_code ?? item.country ?? null,
      starRating:
        typeof meta.stars === "number"
          ? meta.stars
          : typeof item.starRating === "number"
            ? item.starRating
            : null,
      rating:
        typeof meta.rating === "number"
          ? meta.rating
          : typeof item.rating === "number"
            ? item.rating
            : null,
      latitude:
        typeof meta.latitude === "number"
          ? meta.latitude
          : typeof item.latitude === "number"
            ? item.latitude
            : null,
      longitude:
        typeof meta.longitude === "number"
          ? meta.longitude
          : typeof item.longitude === "number"
            ? item.longitude
            : null,
      main_photo: meta.main_photo ?? item.main_photo ?? null,
      mainPhoto: meta.main_photo ?? item.mainPhoto ?? null,
    };
  });
}

export function normalizeStayOption(raw: HotelRatesRaw): NormalizedStayOption {
  const roomTypeRates = (raw.roomTypes ?? []).map(normalizeStayRateFromRoomType);
  // Legacy / min-rates flat rates (no roomTypes): keep offerId on the rate if present.
  const flatRates = (raw.rates ?? []).map((rate) => normalizeStayRate(rate));
  // min-rates: single pin price + offerId at hotel level.
  const minRateFallback: NormalizedStayRate[] =
    roomTypeRates.length === 0 &&
    flatRates.length === 0 &&
    typeof raw.price === "number"
      ? [
          {
            offerId: raw.offerId ?? null,
            name: null,
            boardName: null,
            boardType: null,
            totalAmount: raw.price,
            currency: null,
            cancellationPolicies: normalizeCancellationPolicies(null),
          },
        ]
      : [];

  const rates =
    roomTypeRates.length > 0
      ? roomTypeRates
      : flatRates.length > 0
        ? flatRates
        : minRateFallback;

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

function buildOccupancies(input: StaySearchInput): OccupancyInput[] {
  if (input.occupancies?.length) return input.occupancies;
  return [{ adults: input.adults ?? 2 }];
}

export function staySearchCacheKey(input: StaySearchInput): string {
  const occ = buildOccupancies(input)
    .map((o) => {
      const kids = (o.children ?? []).join(".");
      return kids ? `${o.adults}a-c${kids}` : `${o.adults}a`;
    })
    .join("|");
  return normalizeCacheKey([
    "nuitee",
    "stays",
    "search",
    input.checkin,
    input.checkout,
    input.currency ?? "USD",
    occ,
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

export async function listHotelCatalog(input: {
  placeId?: string;
  cityName?: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  radius?: number;
  limit?: number;
}): Promise<HotelCatalogEntry[]> {
  if (!isNuiteeConfigured()) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }

  const key = normalizeCacheKey([
    "nuitee",
    "catalog",
    input.placeId,
    input.countryCode,
    input.cityName,
    input.latitude,
    input.longitude,
    input.radius,
    input.limit ?? 50,
  ]);

  return cacheGetOrSet(key, CATALOG_CACHE_TTL, async () => {
    const query: Record<string, string | number | undefined> = {
      limit: input.limit ?? 50,
    };
    if (input.placeId) {
      query.placeId = input.placeId;
    } else if (
      typeof input.latitude === "number" &&
      typeof input.longitude === "number"
    ) {
      query.latitude = input.latitude;
      query.longitude = input.longitude;
      query.radius = input.radius ?? 5000;
    }
    if (input.cityName) query.cityName = input.cityName;
    if (input.countryCode) query.countryCode = input.countryCode;

    const response = await nuiteeRequest<{
      data?: Array<{
        id?: string;
        name?: string | null;
        address?: string | null;
        city?: string | null;
        country?: string | null;
        stars?: number | null;
        rating?: number | null;
        latitude?: number | null;
        longitude?: number | null;
        main_photo?: string | null;
      }>;
    }>(DATA_BASE, "/data/hotels", { query });

    return (response.data ?? [])
      .filter((h) => Boolean(h.id))
      .map((h) => ({
        id: String(h.id),
        name: h.name ?? null,
        address: h.address ?? null,
        city: h.city ?? null,
        country: h.country ?? null,
        starRating: typeof h.stars === "number" ? h.stars : null,
        rating: typeof h.rating === "number" ? h.rating : null,
        latitude: typeof h.latitude === "number" ? h.latitude : null,
        longitude: typeof h.longitude === "number" ? h.longitude : null,
        mainPhoto: h.main_photo ?? null,
      }));
  });
}

export async function searchNuiteePlaces(textQuery: string): Promise<
  Array<{
    placeId: string;
    displayName: string;
    formattedAddress: string | null;
    types: string[];
  }>
> {
  if (!isNuiteeConfigured()) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }

  const key = normalizeCacheKey(["geo", "nuitee", "places", textQuery, "en"]);
  return cacheGetOrSet(key, 30 * 24 * 3600, async () => {
    const response = await nuiteeRequest<{
      data?: Array<{
        placeId?: string;
        displayName?: string;
        formattedAddress?: string;
        types?: string[];
      }>;
    }>(DATA_BASE, "/data/places", {
      query: { textQuery },
    });
    return (response.data ?? [])
      .filter((p) => Boolean(p.placeId))
      .map((p) => ({
        placeId: String(p.placeId),
        displayName: p.displayName ?? textQuery,
        formattedAddress: p.formattedAddress ?? null,
        types: p.types ?? [],
      }));
  });
}

export async function searchStays(input: StaySearchInput): Promise<NormalizedStayOption[]> {
  if (!isNuiteeConfigured()) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }

  const key = staySearchCacheKey(input);
  return cacheGetOrSet(key, STAYS_CACHE_TTL, async () => {
    const currency = input.currency ?? "USD";
    const guestNationality = input.guestNationality ?? "US";
    const occupancies = buildOccupancies(input).map((o) => ({
      adults: o.adults,
      ...(o.children?.length ? { children: o.children } : {}),
    }));

    let hotelIds = input.hotelIds ? [...input.hotelIds] : [];
    let catalogById = new Map<string, HotelCatalogEntry>();

    // min-rates requires hotelIds (verified HTTP 400 for cityName/placeId alone).
    if (input.minRatesOnly && hotelIds.length === 0) {
      const catalog = await listHotelCatalog({
        placeId: input.placeId,
        cityName: input.cityName,
        countryCode: input.countryCode,
        latitude: input.latitude,
        longitude: input.longitude,
        radius: input.radius,
        limit: input.limit ?? 50,
      });
      hotelIds = catalog.map((h) => h.id);
      catalogById = new Map(catalog.map((h) => [h.id, h]));
      if (hotelIds.length === 0) return [];
    }

    if (input.minRatesOnly) {
      const body: Record<string, unknown> = {
        hotelIds,
        checkin: input.checkin,
        checkout: input.checkout,
        currency,
        occupancies,
        guestNationality,
      };

      try {
        const response = await nuiteeRequest<{
          data?: HotelRatesRaw[];
          error?: { code?: number; message?: string };
        }>(DATA_BASE, "/hotels/min-rates", {
          method: "POST",
          body,
          timeoutMs: SEARCH_TIMEOUT_MS,
        });

        if (response.error?.code === 2001) return [];

        return (response.data ?? []).map((item) => {
          const catalog = catalogById.get(String(item.hotelId ?? ""));
          const stay = normalizeStayOption({
            ...item,
            name: catalog?.name ?? item.name ?? null,
            address: catalog?.address ?? item.address ?? null,
            city: catalog?.city ?? item.city ?? null,
            country: catalog?.country ?? item.country ?? null,
            starRating: catalog?.starRating ?? item.starRating ?? null,
            rating: catalog?.rating ?? item.rating ?? null,
            latitude: catalog?.latitude ?? item.latitude ?? null,
            longitude: catalog?.longitude ?? item.longitude ?? null,
            main_photo: catalog?.mainPhoto ?? item.main_photo ?? null,
            mainPhoto: catalog?.mainPhoto ?? item.mainPhoto ?? null,
          });
          return {
            ...stay,
            currency: stay.currency ?? currency,
            rates: stay.rates.map((rate) => ({
              ...rate,
              currency: rate.currency ?? currency,
            })),
          };
        });
      } catch (error) {
        if (error instanceof ProviderHttpError && error.status === 400) {
          // Defensive: treat empty-hotel-ids as zero results.
          return [];
        }
        throw error;
      }
    }

    const body: Record<string, unknown> = {
      checkin: input.checkin,
      checkout: input.checkout,
      currency,
      occupancies,
      guestNationality,
      includeHotelData: true,
      roomMapping: input.roomMapping ?? true,
      maxRatesPerHotel: 5,
      limit: input.limit ?? 50,
    };

    if (hotelIds.length) body.hotelIds = hotelIds;
    if (input.cityName) body.cityName = input.cityName;
    if (input.countryCode) body.countryCode = input.countryCode;
    // placeId alone returns live stays; combining it with lat/lng yields 0 hits.
    if (input.placeId) {
      body.placeId = input.placeId;
    } else if (
      typeof input.latitude === "number" &&
      typeof input.longitude === "number"
    ) {
      body.latitude = input.latitude;
      body.longitude = input.longitude;
      body.radius = input.radius ?? 5000;
    }

    const response = await nuiteeRequest<{
      data?: HotelRatesRaw[];
      hotels?: HotelsMetaRaw[];
      error?: { code?: number; message?: string };
    }>(DATA_BASE, "/hotels/rates", {
      method: "POST",
      body,
      timeoutMs: SEARCH_TIMEOUT_MS,
    });

    // Verified: error.code 2001 arrives as HTTP 200 with no data.
    if (response.error?.code === 2001) return [];

    const joined = joinHotelsMetadata(response.data ?? [], response.hotels ?? []);
    return joined.map(normalizeStayOption);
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

    try {
      const response = await nuiteeRequest<{ data?: unknown[] }>(
        DATA_BASE,
        "/experiences/tours",
        { query },
      );
      return response.data ?? [];
    } catch (error) {
      // Verified: Experiences API may return 403 / 40301 when not enabled.
      if (error instanceof ProviderHttpError && error.status === 403) {
        return [];
      }
      throw error;
    }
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

const PREBOOK_TIMEOUT_MS = 25_000;

type PrebookRateRaw = {
  retailRate?: {
    taxesAndFees?: Array<{ included?: boolean; amount?: number; currency?: string }> | null;
  } | null;
  cancellationPolicies?: CancellationPoliciesRaw;
};

export type NuiteePrebookResult = {
  prebookId: string;
  hotelId: string;
  checkin: string | null;
  checkout: string | null;
  price: number;
  currency: string;
  /** Taxes and fees already included in `price`, in major units. */
  includedTaxes: number;
  cancellationPolicy: NormalizedCancelPolicy | null;
  priceDifferencePercent: number | null;
  cancellationChanged: boolean;
  boardChanged: boolean;
};

/**
 * POST /rates/prebook: live re-quote before Stripe authorization.
 * offerId must come from roomTypes[].offerId (never a rate id).
 */
export async function prebookStayOffer(
  offerId: string,
): Promise<NuiteePrebookResult> {
  if (!isNuiteeConfigured()) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }
  const id = offerId.trim();
  if (!id) throw new Error("offerId is required for Nuitee prebook");

  const response = await nuiteeRequest<{
    data?: {
      prebookId?: string;
      hotelId?: string;
      checkin?: string;
      checkout?: string;
      price?: number;
      currency?: string;
      priceDifferencePercent?: number;
      cancellationChanged?: boolean;
      boardChanged?: boolean;
      roomTypes?: Array<{ rates?: PrebookRateRaw[] | null }> | null;
    };
  }>(BOOK_BASE, "/rates/prebook", {
    method: "POST",
    timeoutMs: PREBOOK_TIMEOUT_MS,
    body: { offerId: id, usePaymentSdk: false },
  });

  const data = response.data ?? {};
  const prebookId = typeof data.prebookId === "string" ? data.prebookId.trim() : "";
  const price = typeof data.price === "number" ? data.price : Number(data.price);
  const currency = typeof data.currency === "string" ? data.currency.trim().toUpperCase() : "";

  if (!prebookId || !currency || !Number.isFinite(price) || price <= 0) {
    throw new Error("Nuitee prebook returned an incomplete price payload");
  }

  const rates = (data.roomTypes ?? []).flatMap((room) => room.rates ?? []);
  let includedTaxes = 0;
  for (const rate of rates) {
    for (const tax of rate.retailRate?.taxesAndFees ?? []) {
      if (
        tax.included === true &&
        typeof tax.amount === "number" &&
        tax.amount > 0 &&
        (!tax.currency || tax.currency.toUpperCase() === currency)
      ) {
        includedTaxes += tax.amount;
      }
    }
  }
  const policies = rates
    .filter((rate) => rate.cancellationPolicies)
    .map((rate) => normalizeCancellationPolicies(rate.cancellationPolicies ?? null));

  return {
    prebookId,
    hotelId: typeof data.hotelId === "string" ? data.hotelId : "",
    checkin: data.checkin ?? null,
    checkout: data.checkout ?? null,
    price,
    currency,
    includedTaxes,
    cancellationPolicy:
      policies.find((policy) => policy.refundableTag === "NRFN") ?? policies[0] ?? null,
    priceDifferencePercent:
      typeof data.priceDifferencePercent === "number"
        ? data.priceDifferencePercent
        : null,
    cancellationChanged: Boolean(data.cancellationChanged),
    boardChanged: Boolean(data.boardChanged),
  };
}

export type NuiteeBookGuest = {
  occupancyNumber: number;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  remarks?: string;
};

export type NuiteeBookHolder = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
};

export type BookStayOfferInput = {
  prebookId: string;
  holder: NuiteeBookHolder;
  guests: NuiteeBookGuest[];
  /** Travis booking UUID (Nuitee idempotency via clientReference). */
  clientReference: string;
};

export type NuiteeBookResult = {
  bookingId: string;
  confirmationCode: string | null;
  status: string | null;
  hotelConfirmationCode: string | null;
  raw: unknown;
};

/**
 * POST /rates/book after a successful Stripe authorization hold.
 * Uses ACC_CREDIT_CARD when Travis is merchant of record (sandbox + live MoR).
 */
export async function bookStayOffer(
  input: BookStayOfferInput,
): Promise<NuiteeBookResult> {
  if (!isNuiteeConfigured()) {
    throw new Error("NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured");
  }
  const prebookId = input.prebookId.trim();
  if (!prebookId) throw new Error("prebookId is required for Nuitee book");
  if (!input.guests.length) {
    throw new Error("At least one guest is required for Nuitee book");
  }

  const response = await nuiteeRequest<{
    data?: {
      bookingId?: string;
      status?: string;
      hotelConfirmationCode?: string | null;
      confirmationCode?: string | null;
      supplierBookingId?: string | null;
    };
    error?: { code?: number; message?: string };
  }>(BOOK_BASE, "/rates/book", {
    method: "POST",
    timeoutMs: PREBOOK_TIMEOUT_MS,
    body: {
      prebookId,
      holder: {
        firstName: input.holder.firstName.trim(),
        lastName: input.holder.lastName.trim(),
        email: input.holder.email.trim(),
        phone: input.holder.phone.trim(),
      },
      guests: input.guests.map((guest) => ({
        occupancyNumber: guest.occupancyNumber,
        firstName: guest.firstName.trim(),
        lastName: guest.lastName.trim(),
        email: guest.email.trim(),
        ...(guest.phone?.trim() ? { phone: guest.phone.trim() } : {}),
        ...(guest.remarks?.trim() ? { remarks: guest.remarks.trim() } : {}),
      })),
      payment: { method: "ACC_CREDIT_CARD" },
      clientReference: input.clientReference.trim(),
    },
  });

  if (response.error?.message) {
    throw new Error(response.error.message);
  }

  const data = response.data ?? {};
  const bookingId = typeof data.bookingId === "string" ? data.bookingId.trim() : "";
  if (!bookingId) {
    throw new Error("Nuitee book response missing bookingId");
  }

  const confirmationCode =
    (typeof data.hotelConfirmationCode === "string" && data.hotelConfirmationCode.trim()
      ? data.hotelConfirmationCode.trim()
      : null) ||
    (typeof data.confirmationCode === "string" && data.confirmationCode.trim()
      ? data.confirmationCode.trim()
      : null) ||
    (typeof data.supplierBookingId === "string" && data.supplierBookingId.trim()
      ? data.supplierBookingId.trim()
      : null);

  return {
    bookingId,
    confirmationCode,
    status: typeof data.status === "string" ? data.status : null,
    hotelConfirmationCode:
      typeof data.hotelConfirmationCode === "string"
        ? data.hotelConfirmationCode.trim() || null
        : null,
    raw: data,
  };
}

export { isNuiteeConfigured };
