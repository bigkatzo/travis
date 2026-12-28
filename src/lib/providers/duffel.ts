/**
 * Duffel flights provider (Managed Content / test tokens).
 * Typed fetch against https://api.duffel.com with Duffel-Version: v2.
 *
 * Field paths verified in docs/PROVIDER_PLAYBOOK.md (live sandbox Dec 2026).
 */

import {
  cacheGetOrSet,
  DUFFEL_RATE_LIMIT,
  normalizeCacheKey,
  withRateLimit,
} from "@/lib/cache/redis";
import { getDuffelAccessToken, isDuffelConfigured } from "@/lib/providers/env";
import { providerFetch } from "@/lib/providers/http";

const DUFFEL_BASE = "https://api.duffel.com";
const SEARCH_TIMEOUT_MS = 25_000;
const ORDER_TIMEOUT_MS = 130_000;
const OFFER_CACHE_TTL = 180;
const SEAT_MAP_CACHE_TTL = 60;
const PLACES_CACHE_TTL = 30 * 24 * 3600;

export type DuffelCabinClass =
  | "economy"
  | "premium_economy"
  | "business"
  | "first";

export type DuffelCondition = {
  allowed: boolean;
  /** Keep penalty currency as returned; it may differ from the offer currency. */
  penaltyAmount: string | null;
  penaltyCurrency: string | null;
};

export type DuffelPaymentRequirements = {
  requiresInstantPayment: boolean | null;
  paymentRequiredBy: string | null;
  priceGuaranteeExpiresAt: string | null;
};

export type NormalizedFlightOffer = {
  id: string;
  totalAmount: string;
  totalCurrency: string;
  taxAmount: string | null;
  baseAmount: string | null;
  cabinClass: string | null;
  cabinClassMarketingName: string | null;
  airline: {
    iataCode: string | null;
    name: string | null;
    logoLockupUrl: string | null;
    logoSymbolUrl: string | null;
  };
  duration: string | null;
  stops: number;
  slices: NormalizedFlightSlice[];
  baggage: {
    checkedBags: number | null;
    carryOnBags: number | null;
    summary: string | null;
  };
  conditions: {
    refundBeforeDeparture: DuffelCondition | null;
    changeBeforeDeparture: DuffelCondition | null;
  };
  paymentRequirements: DuffelPaymentRequirements | null;
  expiresAt: string | null;
  rawPassengerIds: string[];
  /** Duffel Airways (ZZ) synthetic test inventory. */
  isTestInventory: boolean;
};

export type NormalizedFlightSlice = {
  id: string;
  origin: string | null;
  destination: string | null;
  duration: string | null;
  stops: number;
  fareBrandName: string | null;
  segments: NormalizedFlightSegment[];
};

export type NormalizedFlightSegment = {
  id: string;
  origin: string | null;
  destination: string | null;
  departingAt: string | null;
  arrivingAt: string | null;
  duration: string | null;
  marketingCarrier: string | null;
  operatingCarrier: string | null;
  flightNumber: string | null;
  aircraft: string | null;
  cabinClass: string | null;
  cabinClassMarketingName: string | null;
};

export type FlightSearchInput = {
  slices: Array<{
    origin: string;
    destination: string;
    departureDate: string;
  }>;
  passengers: Array<{
    type: "adult" | "child" | "infant_without_seat";
    age?: number;
  }>;
  cabinClass?: DuffelCabinClass;
  maxConnections?: number;
};

type DuffelOfferConditionRaw = {
  allowed?: boolean;
  penalty_amount?: string | null;
  penalty_currency?: string | null;
} | null;

type DuffelSegmentPassengerRaw = {
  passenger_id?: string | null;
  cabin_class?: string | null;
  cabin_class_marketing_name?: string | null;
  baggages?: Array<{ type?: string; quantity?: number }>;
};

type DuffelOfferRaw = {
  id?: string;
  total_amount?: string;
  total_currency?: string;
  tax_amount?: string | null;
  base_amount?: string | null;
  /** Absent on live offers (verified). Prefer segment passenger cabin_class. */
  cabin_class?: string | null;
  expires_at?: string | null;
  total_emissions_kg?: string | null;
  owner?: {
    iata_code?: string | null;
    name?: string | null;
    logo_lockup_url?: string | null;
    logo_symbol_url?: string | null;
  } | null;
  conditions?: {
    refund_before_departure?: DuffelOfferConditionRaw;
    change_before_departure?: DuffelOfferConditionRaw;
  } | null;
  payment_requirements?: {
    requires_instant_payment?: boolean | null;
    payment_required_by?: string | null;
    price_guarantee_expires_at?: string | null;
  } | null;
  slices?: Array<{
    id?: string;
    duration?: string | null;
    fare_brand_name?: string | null;
    origin?: { iata_code?: string | null } | null;
    destination?: { iata_code?: string | null } | null;
    segments?: Array<{
      id?: string;
      departing_at?: string | null;
      arriving_at?: string | null;
      duration?: string | null;
      origin?: { iata_code?: string | null } | null;
      destination?: { iata_code?: string | null } | null;
      marketing_carrier?: { iata_code?: string | null } | null;
      operating_carrier?: { iata_code?: string | null } | null;
      marketing_carrier_flight_number?: string | null;
      aircraft?: { name?: string | null } | null;
      passengers?: DuffelSegmentPassengerRaw[];
    }>;
  }>;
  passengers?: Array<{ id?: string }>;
  available_services?: unknown[];
};

function normalizeCondition(raw: DuffelOfferConditionRaw): DuffelCondition | null {
  if (!raw || typeof raw.allowed !== "boolean") return null;
  // Never assume offer currency for the penalty (verified: GBP penalties on USD offers).
  return {
    allowed: raw.allowed,
    penaltyAmount: raw.penalty_amount ?? null,
    penaltyCurrency: raw.penalty_currency ?? null,
  };
}

function summarizeBaggage(offer: DuffelOfferRaw): NormalizedFlightOffer["baggage"] {
  let checked: number | null = null;
  let carryOn: number | null = null;

  for (const slice of offer.slices ?? []) {
    for (const segment of slice.segments ?? []) {
      for (const passenger of segment.passengers ?? []) {
        for (const bag of passenger.baggages ?? []) {
          const qty = typeof bag.quantity === "number" ? bag.quantity : 0;
          if (bag.type === "checked") {
            checked = checked === null ? qty : Math.min(checked, qty);
          }
          if (bag.type === "carry_on") {
            carryOn = carryOn === null ? qty : Math.min(carryOn, qty);
          }
        }
      }
    }
  }

  const parts: string[] = [];
  if (checked !== null) parts.push(`${checked} checked`);
  if (carryOn !== null) parts.push(`${carryOn} carry-on`);

  return {
    checkedBags: checked,
    carryOnBags: carryOn,
    summary: parts.length ? parts.join(", ") : null,
  };
}

/**
 * Cabin class lives on slices[].segments[].passengers[] (verified).
 * There is no top-level cabin_class on the offer.
 */
export function extractCabinClass(offer: DuffelOfferRaw): {
  cabinClass: string | null;
  cabinClassMarketingName: string | null;
} {
  const cabins = new Set<string>();
  const marketing = new Set<string>();

  for (const slice of offer.slices ?? []) {
    for (const segment of slice.segments ?? []) {
      for (const passenger of segment.passengers ?? []) {
        if (passenger.cabin_class) cabins.add(passenger.cabin_class);
        if (passenger.cabin_class_marketing_name) {
          marketing.add(passenger.cabin_class_marketing_name);
        }
      }
    }
  }

  if (cabins.size === 0) {
    // Fallback only for fixtures that still set the legacy field.
    return {
      cabinClass: offer.cabin_class ?? null,
      cabinClassMarketingName: null,
    };
  }

  if (cabins.size === 1) {
    return {
      cabinClass: [...cabins][0] ?? null,
      cabinClassMarketingName:
        marketing.size === 1 ? ([...marketing][0] ?? null) : null,
    };
  }

  return {
    cabinClass: `mixed (${[...cabins].sort().join(", ")})`,
    cabinClassMarketingName:
      marketing.size > 0 ? [...marketing].sort().join(", ") : null,
  };
}

export function normalizeDuffelOffer(raw: DuffelOfferRaw): NormalizedFlightOffer {
  const slices: NormalizedFlightSlice[] = (raw.slices ?? []).map((slice) => {
    const segments: NormalizedFlightSegment[] = (slice.segments ?? []).map((segment) => {
      const firstPax = segment.passengers?.[0];
      return {
        id: segment.id ?? "",
        origin: segment.origin?.iata_code ?? null,
        destination: segment.destination?.iata_code ?? null,
        departingAt: segment.departing_at ?? null,
        arrivingAt: segment.arriving_at ?? null,
        duration: segment.duration ?? null,
        marketingCarrier: segment.marketing_carrier?.iata_code ?? null,
        operatingCarrier: segment.operating_carrier?.iata_code ?? null,
        flightNumber: segment.marketing_carrier_flight_number ?? null,
        aircraft: segment.aircraft?.name ?? null,
        cabinClass: firstPax?.cabin_class ?? null,
        cabinClassMarketingName: firstPax?.cabin_class_marketing_name ?? null,
      };
    });

    return {
      id: slice.id ?? "",
      origin: slice.origin?.iata_code ?? segments[0]?.origin ?? null,
      destination:
        slice.destination?.iata_code ??
        segments[segments.length - 1]?.destination ??
        null,
      duration: slice.duration ?? null,
      stops: Math.max(0, segments.length - 1),
      fareBrandName: slice.fare_brand_name ?? null,
      segments,
    };
  });

  const stops = slices.reduce((sum, slice) => sum + slice.stops, 0);
  const duration = slices.map((s) => s.duration).filter(Boolean).join("+") || null;
  const cabin = extractCabinClass(raw);
  const ownerCode = raw.owner?.iata_code ?? null;

  const payment = raw.payment_requirements
    ? {
        requiresInstantPayment:
          typeof raw.payment_requirements.requires_instant_payment === "boolean"
            ? raw.payment_requirements.requires_instant_payment
            : null,
        paymentRequiredBy: raw.payment_requirements.payment_required_by ?? null,
        priceGuaranteeExpiresAt:
          raw.payment_requirements.price_guarantee_expires_at ?? null,
      }
    : null;

  return {
    id: raw.id ?? "",
    totalAmount: raw.total_amount ?? "0",
    totalCurrency: raw.total_currency ?? "USD",
    taxAmount: raw.tax_amount ?? null,
    baseAmount: raw.base_amount ?? null,
    cabinClass: cabin.cabinClass,
    cabinClassMarketingName: cabin.cabinClassMarketingName,
    airline: {
      iataCode: ownerCode,
      name: raw.owner?.name ?? null,
      logoLockupUrl: raw.owner?.logo_lockup_url ?? null,
      logoSymbolUrl: raw.owner?.logo_symbol_url ?? null,
    },
    duration,
    stops,
    slices,
    baggage: summarizeBaggage(raw),
    conditions: {
      refundBeforeDeparture: normalizeCondition(
        raw.conditions?.refund_before_departure ?? null,
      ),
      changeBeforeDeparture: normalizeCondition(
        raw.conditions?.change_before_departure ?? null,
      ),
    },
    paymentRequirements: payment,
    expiresAt: raw.expires_at ?? null,
    rawPassengerIds: (raw.passengers ?? [])
      .map((p) => p.id)
      .filter((id): id is string => Boolean(id)),
    isTestInventory: ownerCode === "ZZ",
  };
}

async function duffelRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    timeoutMs?: number;
    query?: Record<string, string>;
  } = {},
): Promise<T> {
  const token = getDuffelAccessToken();
  if (!token) {
    throw new Error("DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  const url = new URL(path, DUFFEL_BASE);
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      url.searchParams.set(key, value);
    }
  }

  return withRateLimit(DUFFEL_RATE_LIMIT, () =>
    providerFetch<T>({
      provider: "duffel",
      url: url.toString(),
      method: options.method,
      body: options.body,
      timeoutMs: options.timeoutMs ?? SEARCH_TIMEOUT_MS,
      headers: {
        Authorization: `Bearer ${token}`,
        "Duffel-Version": "v2",
        "Accept-Encoding": "gzip",
      },
    }),
  );
}

export function flightSearchCacheKey(input: FlightSearchInput): string {
  const sliceKey = input.slices
    .map((s) => `${s.origin}-${s.destination}-${s.departureDate}`)
    .join(",");
  const paxKey = input.passengers
    .map((p) => (typeof p.age === "number" ? `${p.type}:${p.age}` : p.type))
    .join(",");
  return normalizeCacheKey([
    "duffel",
    "flights",
    "search",
    sliceKey,
    paxKey,
    input.cabinClass ?? "economy",
    input.maxConnections ?? "any",
  ]);
}

export async function searchDuffelPlaces(query: string): Promise<
  Array<{
    type: string;
    name: string;
    iataCode: string | null;
    iataCityCode: string | null;
    iataCountryCode: string | null;
    cityName: string | null;
    airportCodes: string[];
    latitude: number | null;
    longitude: number | null;
  }>
> {
  if (!isDuffelConfigured()) {
    throw new Error("DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  const key = normalizeCacheKey(["geo", "duffel", "places", query]);
  return cacheGetOrSet(key, PLACES_CACHE_TTL, async () => {
    const response = await duffelRequest<{
      data?: Array<{
        type?: string;
        name?: string;
        iata_code?: string | null;
        iata_city_code?: string | null;
        iata_country_code?: string | null;
        city_name?: string | null;
        latitude?: number | null;
        longitude?: number | null;
        airports?: Array<{ iata_code?: string | null }>;
        city?: { name?: string | null; iata_code?: string | null } | null;
      }>;
    }>("/places/suggestions", {
      query: { query },
    });

    return (response.data ?? []).map((place) => ({
      type: place.type ?? "unknown",
      name: place.name ?? query,
      iataCode: place.iata_code ?? null,
      iataCityCode: place.iata_city_code ?? null,
      iataCountryCode: place.iata_country_code ?? null,
      cityName: place.city_name ?? place.city?.name ?? null,
      airportCodes: (place.airports ?? [])
        .map((a) => a.iata_code)
        .filter((code): code is string => Boolean(code)),
      latitude: typeof place.latitude === "number" ? place.latitude : null,
      longitude: typeof place.longitude === "number" ? place.longitude : null,
    }));
  });
}

export async function searchFlights(
  input: FlightSearchInput,
): Promise<NormalizedFlightOffer[]> {
  if (!isDuffelConfigured()) {
    throw new Error("DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  const key = flightSearchCacheKey(input);
  return cacheGetOrSet(key, OFFER_CACHE_TTL, async () => {
    const response = await duffelRequest<{ data?: { offers?: DuffelOfferRaw[] } }>(
      "/air/offer_requests",
      {
        method: "POST",
        timeoutMs: SEARCH_TIMEOUT_MS,
        query: { return_offers: "true" },
        body: {
          data: {
            slices: input.slices.map((slice) => ({
              origin: slice.origin.toUpperCase(),
              destination: slice.destination.toUpperCase(),
              departure_date: slice.departureDate,
            })),
            passengers: input.passengers.map((p) =>
              typeof p.age === "number" ? { type: p.type, age: p.age } : { type: p.type },
            ),
            cabin_class: input.cabinClass ?? "economy",
            ...(typeof input.maxConnections === "number"
              ? { max_connections: input.maxConnections }
              : {}),
          },
        },
      },
    );

    const offers = response.data?.offers ?? [];
    return offers.map(normalizeDuffelOffer);
  });
}

export async function getFlightOffer(
  offerId: string,
): Promise<NormalizedFlightOffer & { availableServices: unknown[] }> {
  if (!isDuffelConfigured()) {
    throw new Error("DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  // Offer IDs are case-sensitive (verified mixed case).
  const key = normalizeCacheKey(["duffel", "offer", offerId], {
    preserveCase: true,
  });
  return cacheGetOrSet(key, OFFER_CACHE_TTL, async () => {
    const response = await duffelRequest<{ data?: DuffelOfferRaw }>(
      `/air/offers/${encodeURIComponent(offerId)}`,
      {
        timeoutMs: SEARCH_TIMEOUT_MS,
        query: { return_available_services: "true" },
      },
    );
    const offer = normalizeDuffelOffer(response.data ?? {});
    return {
      ...offer,
      availableServices: response.data?.available_services ?? [],
    };
  });
}

/** Uncached offer lookup used before any money moves. */
export async function refreshFlightOffer(offerId: string): Promise<NormalizedFlightOffer> {
  const response = await duffelRequest<{ data?: DuffelOfferRaw }>(
    `/air/offers/${encodeURIComponent(offerId)}`,
    { timeoutMs: SEARCH_TIMEOUT_MS },
  );
  return normalizeDuffelOffer(response.data ?? {});
}

export async function getSeatMaps(offerId: string): Promise<unknown[]> {
  if (!isDuffelConfigured()) {
    throw new Error("DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  const key = normalizeCacheKey(["duffel", "seat-maps", offerId], {
    preserveCase: true,
  });
  return cacheGetOrSet(key, SEAT_MAP_CACHE_TTL, async () => {
    const response = await duffelRequest<{ data?: unknown[] }>("/air/seat_maps", {
      timeoutMs: SEARCH_TIMEOUT_MS,
      query: { offer_id: offerId },
    });
    return response.data ?? [];
  });
}

/** Exported for live booking execution. */
export const DUFFEL_ORDER_TIMEOUT_MS = ORDER_TIMEOUT_MS;

export type DuffelOrderPassenger = {
  /** Duffel offer passenger id (`pas_...`). */
  id: string;
  givenName: string;
  familyName: string;
  bornOn: string;
  gender: "m" | "f";
  title?: string;
  email: string;
  phoneNumber: string;
};

export type CreateDuffelOrderInput = {
  offerId: string;
  /** Amount and currency must match the live offer total. */
  amount: string;
  currency: string;
  passengers: DuffelOrderPassenger[];
  /** Stripe/Travis booking id used as Duffel Idempotency-Key. */
  idempotencyKey: string;
  /** Prefer instant when the offer requires immediate payment. */
  type?: "instant" | "hold";
};

export type DuffelOrderResult = {
  orderId: string;
  bookingReference: string | null;
  /** Airline PNR / record locator when present. */
  pnr: string | null;
  totalAmount: string | null;
  totalCurrency: string | null;
  raw: unknown;
};

/**
 * Create a live Duffel order for a re-priced offer.
 * Uses balance payment for Managed Content / Travis MoR sandbox keys.
 */
export async function createDuffelOrder(
  input: CreateDuffelOrderInput,
): Promise<DuffelOrderResult> {
  if (!isDuffelConfigured()) {
    throw new Error("DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }
  const offerId = input.offerId.trim();
  if (!offerId) throw new Error("offerId is required for Duffel order");
  if (!input.passengers.length) {
    throw new Error("At least one passenger is required for Duffel order");
  }

  const orderType = input.type ?? "instant";
  const body: Record<string, unknown> = {
    type: orderType,
    selected_offers: [offerId],
    passengers: input.passengers.map((p) => ({
      id: p.id,
      given_name: p.givenName.trim(),
      family_name: p.familyName.trim(),
      born_on: p.bornOn.trim(),
      gender: p.gender,
      title: p.title?.trim() || undefined,
      email: p.email.trim(),
      phone_number: p.phoneNumber.trim(),
    })),
  };
  if (orderType === "instant") {
    body.payments = [
      {
        type: "balance",
        amount: input.amount,
        currency: input.currency.toUpperCase(),
      },
    ];
  }

  const token = getDuffelAccessToken();
  if (!token) {
    throw new Error("DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  const response = await withRateLimit(DUFFEL_RATE_LIMIT, () =>
    providerFetch<{
      data?: {
        id?: string;
        booking_reference?: string | null;
        total_amount?: string | null;
        total_currency?: string | null;
        slices?: Array<{
          segments?: Array<{
            passengers?: Array<{
              passenger_id?: string | null;
            }>;
          }>;
        }>;
        synced_at?: string | null;
        documents?: Array<{
          passenger_ids?: string[];
          unique_identifier?: string | null;
          type?: string | null;
        }>;
      };
    }>({
      provider: "duffel",
      url: `${DUFFEL_BASE}/air/orders`,
      method: "POST",
      timeoutMs: ORDER_TIMEOUT_MS,
      headers: {
        Authorization: `Bearer ${token}`,
        "Duffel-Version": "v2",
        "Accept-Encoding": "gzip",
        "Idempotency-Key": input.idempotencyKey.slice(0, 255),
      },
      body: { data: body },
    }),
  );

  const data = response.data ?? {};
  const orderId = typeof data.id === "string" ? data.id.trim() : "";
  if (!orderId) {
    throw new Error("Duffel order response missing order id");
  }

  const bookingReference =
    typeof data.booking_reference === "string" && data.booking_reference.trim()
      ? data.booking_reference.trim()
      : null;
  const pnrFromDocs =
    (data.documents ?? [])
      .map((doc) =>
        typeof doc.unique_identifier === "string" ? doc.unique_identifier.trim() : "",
      )
      .find(Boolean) || null;

  return {
    orderId,
    bookingReference,
    pnr: bookingReference ?? pnrFromDocs,
    totalAmount: data.total_amount ?? null,
    totalCurrency: data.total_currency ?? null,
    raw: data,
  };
}

export { isDuffelConfigured };
