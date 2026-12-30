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
import { prefetchSearch, withPrefetchRateLimit } from "@/lib/cache/intake-prefetch-cache";
import { providerFetch } from "@/lib/providers/http";

export const SAME_FLIGHT_AIRPORT_ERROR = "Departure and arrival use the same airport";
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
  /** Only present if the provider actually reports remaining seats. */
  seatsLeft?: number;
  /** Duffel Airways (ZZ) synthetic test inventory. */
  isTestInventory: boolean;
  /** Present on view=itineraries responses: single_ticket covers all slices, split_ticket covers one slice. */
  ticketType?: "single_ticket" | "split_ticket";
  /** Groups over 9: this card combines one Duffel offer per party, all on the same flights and cabin. */
  splitBooking?: SplitBookingInfo;
  /** Departure city this offer was searched from, when travelers fly from different cities. */
  departureHub?: string;
};

export type NormalizedFlightSlice = {
  id: string;
  origin: string | null;
  destination: string | null;
  duration: string | null;
  stops: number;
  fareBrandName: string | null;
  comparisonKey?: string | null;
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
    type?: "adult" | "child" | "infant_without_seat";
    age?: number;
  }>;
  cabinClass?: DuffelCabinClass;
  maxConnections?: number;
  /** Keeps identical party searches apart so each party gets its own bookable offer ids. */
  cacheScope?: string;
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
    comparison_key?: string | null;
    origin?: { iata_code?: string | null } | null;
    destination?: { iata_code?: string | null } | null;
    segments?: Array<{
      id?: string;
      departing_at?: string | null;
      arriving_at?: string | null;
      duration?: string | null;
      stops?: unknown[] | null;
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

/** True only when refund before departure is allowed with zero penalty. */
export function isFreeCancel(cond: DuffelCondition | null | undefined): boolean {
  if (!cond?.allowed) return false;
  if (cond.penaltyAmount == null || cond.penaltyAmount === "") return true;
  const num = Number(cond.penaltyAmount);
  return Number.isFinite(num) && num === 0;
}

/**
 * Duffel v2 rejects passengers that specify both type and age (HTTP 422).
 * Send { age } only for children/infants (< 18) and { type: "adult" } for adults.
 */
export function formatDuffelPassenger(p: {
  type?: "adult" | "child" | "infant_without_seat";
  age?: number;
}): { type: "adult" } | { age: number } {
  if (typeof p.age === "number" && Number.isFinite(p.age) && p.age < 18) {
    return { age: Math.max(0, Math.round(p.age)) };
  }
  if (p.type === "child") return { age: 10 };
  if (p.type === "infant_without_seat") return { age: 1 };
  return { type: "adult" };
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

    const internalStops = (slice.segments ?? []).reduce(
      (sum, seg) => sum + (Array.isArray(seg.stops) ? seg.stops.length : 0),
      0,
    );
    const fallbackComparisonKey = segments
      .map((s) => `${s.marketingCarrier ?? ""}${s.flightNumber ?? ""}@${s.departingAt ?? ""}`)
      .join(">");
    return {
      id: slice.id ?? "",
      origin: slice.origin?.iata_code ?? segments[0]?.origin ?? null,
      destination:
        slice.destination?.iata_code ??
        segments[segments.length - 1]?.destination ??
        null,
      duration: slice.duration ?? null,
      stops: Math.max(0, segments.length - 1) + internalStops,
      fareBrandName: slice.fare_brand_name ?? null,
      comparisonKey: slice.comparison_key ?? (fallbackComparisonKey || null),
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

  const isSafeToRetry =
    (options.method ?? "GET").toUpperCase() === "GET" ||
    path.startsWith("/air/offer_requests");
  return withPrefetchRateLimit(DUFFEL_RATE_LIMIT, () =>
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
      ...(isSafeToRetry ? { retry: { retryOn429: true, maxAttempts: 3, retryTransient: true } } : {}),
    }),
    isSafeToRetry,
  );
}



export function flightSearchCacheKey(input: FlightSearchInput): string {
  const sliceKey = input.slices
    .map((s) => `${s.origin}-${s.destination}-${s.departureDate}`)
    .join(",");
  const paxKey = input.passengers
    .map((p) => {
      const fmt = formatDuffelPassenger(p);
      return "age" in fmt ? `age:${fmt.age}` : fmt.type;
    })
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


export type DuffelSearchPassenger = {
  type?: "adult" | "child" | "infant_without_seat";
  age?: number;
};

export type SplitBookingInfo = {
  ticketCount: number;
  groupPassengers: number;
  parties: Array<{
    offerId: string;
    passengers: number;
    totalAmount: string;
    currency: string;
  }>;
};

/** Duffel allows at most 9 passengers per offer request, and at most 3 parties are searched. */
export const DUFFEL_MAX_PASSENGERS_PER_ORDER = 9;
export const DUFFEL_MAX_PARTIES = 3;

function passengerKind(p: DuffelSearchPassenger): "adult" | "child" | "infant" {
  if (p.type === "infant_without_seat") return "infant";
  if (typeof p.age === "number" && Number.isFinite(p.age)) {
    if (p.age < 2) return "infant";
    if (p.age < 18) return "child";
    return "adult";
  }
  if (p.type === "child") return "child";
  return "adult";
}

/**
 * Divide a group into balanced parties of up to 9 (12 -> 6+6, 20 -> 7+7+6).
 * Every infant travels with an adult in the same party, and children travel with adults.
 * Returns null when the group cannot be split within 3 parties (over 27) or infants outnumber adults.
 */
export function splitDuffelParties(passengers: DuffelSearchPassenger[]): DuffelSearchPassenger[][] | null {
  const list = passengers.length ? passengers : [{ type: "adult" as const }];
  const adults = list.filter((p) => passengerKind(p) === "adult");
  const children = list.filter((p) => passengerKind(p) === "child");
  const infants = list.filter((p) => passengerKind(p) === "infant");
  if (list.length <= DUFFEL_MAX_PASSENGERS_PER_ORDER && infants.length <= adults.length) return [list];
  if (infants.length > adults.length) return null;
  const count = Math.ceil(list.length / DUFFEL_MAX_PASSENGERS_PER_ORDER);
  if (count > DUFFEL_MAX_PARTIES) return null;
  const parties: DuffelSearchPassenger[][] = Array.from({ length: count }, () => []);
  const adultCount = parties.map(() => 0);
  const infantCount = parties.map(() => 0);
  // Adults first, spread evenly, so every party has adults for its kids and infants.
  for (const adult of adults) {
    let best = 0;
    for (let i = 1; i < count; i++) {
      if (adultCount[i]! < adultCount[best]! || (adultCount[i] === adultCount[best] && parties[i]!.length < parties[best]!.length)) best = i;
    }
    parties[best]!.push(adult);
    adultCount[best]! += 1;
  }
  const place = (p: DuffelSearchPassenger, infant: boolean) => {
    let best = -1;
    for (let i = 0; i < count; i++) {
      if (parties[i]!.length >= DUFFEL_MAX_PASSENGERS_PER_ORDER) continue;
      if (adultCount[i]! === 0) continue;
      if (infant && infantCount[i]! >= adultCount[i]!) continue;
      if (best < 0 || parties[i]!.length < parties[best]!.length) best = i;
    }
    if (best < 0) return false;
    parties[best]!.push(p);
    if (infant) infantCount[best]! += 1;
    return true;
  };
  for (const infant of infants) if (!place(infant, true)) return null;
  for (const child of children) if (!place(child, false)) return null;
  return parties;
}

/** Same flights, segments and cabin across parties. */
export function flightOfferMatchKey(offer: NormalizedFlightOffer): string {
  return offer.slices
    .map((s) => {
      const flights =
        s.comparisonKey ||
        s.segments.map((seg) => `${seg.marketingCarrier ?? ""}${seg.flightNumber ?? ""}@${seg.departingAt ?? ""}`).join(">");
      const cabins = s.segments.map((seg) => seg.cabinClass ?? "").join(",");
      return `${flights}|${cabins}`;
    })
    .join("||") + `|${offer.cabinClass ?? ""}`;
}

function sumAmount(values: Array<string | null>): string | null {
  let sum = 0;
  for (const v of values) {
    if (v == null) return null;
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    sum += n;
  }
  return sum.toFixed(2);
}

/**
 * Keep only itineraries every party can get, combined into one offer with the summed group total.
 * The combined offer keeps the first party's offer id; every party offer is listed in splitBooking.
 */
export function combinePartyOffers(
  perParty: NormalizedFlightOffer[][],
  parties: DuffelSearchPassenger[][],
): NormalizedFlightOffer[] {
  if (!perParty.length || perParty.some((list) => list.length === 0)) return [];
  const maps = perParty.map((list) => {
    const m = new Map<string, NormalizedFlightOffer>();
    for (const offer of list) {
      const key = flightOfferMatchKey(offer);
      const prev = m.get(key);
      if (!prev || Number(offer.totalAmount) < Number(prev.totalAmount)) m.set(key, offer);
    }
    return m;
  });
  const out: NormalizedFlightOffer[] = [];
  for (const [key, first] of maps[0]!) {
    const matched = [first];
    for (let i = 1; i < maps.length; i++) {
      const hit = maps[i]!.get(key);
      if (!hit) break;
      matched.push(hit);
    }
    if (matched.length !== maps.length) continue;
    const currency = (first.totalCurrency || "").toUpperCase();
    if (matched.some((o) => (o.totalCurrency || "").toUpperCase() !== currency)) continue;
    const total = sumAmount(matched.map((o) => o.totalAmount));
    if (total == null) continue;
    out.push({
      ...first,
      totalAmount: total,
      taxAmount: sumAmount(matched.map((o) => o.taxAmount)),
      baseAmount: sumAmount(matched.map((o) => o.baseAmount)),
      rawPassengerIds: matched.flatMap((o) => o.rawPassengerIds),
      splitBooking: {
        ticketCount: matched.length,
        groupPassengers: parties.reduce((n, p) => n + p.length, 0),
        parties: matched.map((o, i) => ({
          offerId: o.id,
          passengers: parties[i]?.length ?? o.rawPassengerIds.length,
          totalAmount: o.totalAmount,
          currency: o.totalCurrency,
        })),
      },
    });
  }
  return out;
}

function assertDifferentFlightEndpoints(input: FlightSearchInput): void {
  for (const slice of input.slices) {
    if (slice.origin.trim().toUpperCase() === slice.destination.trim().toUpperCase()) {
      throw new Error(SAME_FLIGHT_AIRPORT_ERROR);
    }
  }
}

async function searchFlightsSingle(
  input: FlightSearchInput,
): Promise<NormalizedFlightOffer[]> {
  assertDifferentFlightEndpoints(input);
  if (!isDuffelConfigured()) {
    throw new Error("DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  const key = flightSearchCacheKey(input) + (input.cacheScope ? ":" + input.cacheScope : "");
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
            passengers: input.passengers.map(formatDuffelPassenger),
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

/**
 * Flight search. Groups over 9 are split into balanced parties of up to 9, searched in parallel,
 * and only itineraries every party can get are returned, with the summed group total.
 */
export async function searchFlights(input: FlightSearchInput): Promise<NormalizedFlightOffer[]> {
  return prefetchSearch("flights", "search", input, () => searchFlightsDirect(input));
}

async function searchFlightsDirect(input: FlightSearchInput): Promise<NormalizedFlightOffer[]> {
  const parties = splitDuffelParties(input.passengers);
  if (!parties) {
    throw new Error("This group is too large to quote: more than 27 travelers, or more infants than adults.");
  }
  if (parties.length === 1) return searchFlightsSingle({ ...input, passengers: parties[0]! });
  const results = await Promise.all(parties.map((party, i) => searchFlightsSingle({ ...input, passengers: party, cacheScope: "party" + (i + 1) })));
  return combinePartyOffers(results, parties);
}

type DuffelItinerariesRefAirline = {
  id?: string;
  iata_code?: string | null;
  name?: string | null;
  logo_lockup_url?: string | null;
  logo_symbol_url?: string | null;
};

type DuffelItinerariesRefPlace = {
  id?: string;
  iata_code?: string | null;
  name?: string | null;
};

type DuffelItinerariesRefAircraft = {
  id?: string;
  iata_code?: string | null;
  name?: string | null;
};

type DuffelItinerariesOfferRaw = {
  id?: string;
  type?: "single_ticket" | "split_ticket" | string;
  owner?: string | null;
  total_amount?: string;
  total_currency?: string;
  tax_amount?: string | null;
  base_amount?: string | null;
  expires_at?: string | null;
  conditions?: {
    refund_before_departure?: DuffelOfferConditionRaw;
    change_before_departure?: DuffelOfferConditionRaw;
  } | null;
  payment_requirements?: {
    requires_instant_payment?: boolean | null;
    payment_required_by?: string | null;
    price_guarantee_expires_at?: string | null;
  } | null;
};

type DuffelItinerariesBrandRaw = {
  fare_brand_name?: string | null;
  passengers?: Array<{
    passenger_id?: string | null;
    type?: string | null;
    segments?: Array<{
      cabin_class?: string | null;
      cabin_class_marketing_name?: string | null;
      baggages?: Array<{ type?: string; quantity?: number }>;
    }>;
  }>;
  offers?: DuffelItinerariesOfferRaw[];
};

type DuffelItinerariesSegmentRaw = {
  id?: string;
  origin?: string | null;
  destination?: string | null;
  departing_at?: string | null;
  arriving_at?: string | null;
  duration?: string | null;
  stops?: unknown[] | null;
  marketing_carrier?: string | null;
  operating_carrier?: string | null;
  marketing_carrier_flight_number?: string | null;
  aircraft?: string | null;
};

export type DuffelItinerariesResponseData = {
  references?: {
    airlines?: Record<string, DuffelItinerariesRefAirline>;
    places?: Record<string, DuffelItinerariesRefPlace>;
    aircraft?: Record<string, DuffelItinerariesRefAircraft>;
  };
  slices?: Array<{
    id?: string;
    origin?: string | null;
    destination?: string | null;
    itineraries?: Array<{
      comparison_key?: string | null;
      duration?: string | null;
      segments?: DuffelItinerariesSegmentRaw[];
      brands?: DuffelItinerariesBrandRaw[];
    }>;
  }>;
};

export type MultiCityFlightSearchResult = {
  singleTickets: NormalizedFlightOffer[];
  splitBySlice: NormalizedFlightOffer[][];
  sliceCount: number;
};

function sumSegmentDurations(segments: Array<{ duration?: string | null; departing_at?: string | null; arriving_at?: string | null }>): string | null {
  const first = segments[0]?.departing_at;
  const last = segments[segments.length - 1]?.arriving_at;
  if (segments.length === 1 && segments[0]?.duration) return segments[0].duration;
  let totalMin = 0;
  let allParsed = segments.length > 0;
  for (const s of segments) {
    const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(s.duration ?? "");
    if (!m) {
      allParsed = false;
      break;
    }
    totalMin += Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  }
  if (allParsed && totalMin > 0) {
    const h = Math.floor(totalMin / 60);
    const min = totalMin % 60;
    return `PT${h ? `${h}H` : ""}${min ? `${min}M` : ""}`;
  }
  if (first && last) {
    const ms = Date.parse(last) - Date.parse(first);
    if (Number.isFinite(ms) && ms > 0) {
      const m = Math.round(ms / 60_000);
      return `PT${Math.floor(m / 60)}H${m % 60}M`;
    }
  }
  return null;
}

/**
 * Normalize a Duffel `view=itineraries` + `include_split_ticket=true` offer request
 * into whole-route `single_ticket` offers and per-slice `split_ticket` offers.
 */
export function normalizeDuffelItinerariesResponse(
  data: DuffelItinerariesResponseData,
): MultiCityFlightSearchResult {
  const airlines = data.references?.airlines ?? {};
  const places = data.references?.places ?? {};
  const aircraftMap = data.references?.aircraft ?? {};
  const rawSlices = data.slices ?? [];
  const sliceCount = rawSlices.length;
  const splitBySlice: NormalizedFlightOffer[][] = Array.from({ length: sliceCount }, () => []);

  type SingleAccum = {
    raw: DuffelItinerariesOfferRaw;
    slicesByIndex: Map<number, NormalizedFlightSlice>;
    cabins: Set<string>;
    marketing: Set<string>;
    checked: number | null;
    carryOn: number | null;
    paxIds: Set<string>;
  };
  const singleMap = new Map<string, SingleAccum>();

  const toPayment = (pr: DuffelItinerariesOfferRaw["payment_requirements"]): DuffelPaymentRequirements | null =>
    pr
      ? {
          requiresInstantPayment: typeof pr.requires_instant_payment === "boolean" ? pr.requires_instant_payment : null,
          paymentRequiredBy: pr.payment_required_by ?? null,
          priceGuaranteeExpiresAt: pr.price_guarantee_expires_at ?? null,
        }
      : null;

  for (const [si, rawSlice] of rawSlices.entries()) {
    for (const itin of rawSlice.itineraries ?? []) {
      const rawSegs = itin.segments ?? [];
      const internalStops = rawSegs.reduce(
        (sum, seg) => sum + (Array.isArray(seg.stops) ? seg.stops.length : 0),
        0,
      );
      const sliceDuration = itin.duration ?? sumSegmentDurations(rawSegs);

      for (const brand of itin.brands ?? []) {
        const paxList = brand.passengers ?? [];
        const firstPaxSegs = paxList[0]?.segments ?? [];
        const segments: NormalizedFlightSegment[] = rawSegs.map((seg, segIdx) => {
          const paxSeg = firstPaxSegs[segIdx];
          const mkt = seg.marketing_carrier ? airlines[seg.marketing_carrier] : undefined;
          const op = seg.operating_carrier ? airlines[seg.operating_carrier] : undefined;
          const ac = seg.aircraft ? aircraftMap[seg.aircraft] : undefined;
          return {
            id: seg.id ?? `seg_${si}_${segIdx}`,
            origin: (seg.origin ? places[seg.origin]?.iata_code : null) ?? seg.origin ?? null,
            destination: (seg.destination ? places[seg.destination]?.iata_code : null) ?? seg.destination ?? null,
            departingAt: seg.departing_at ?? null,
            arrivingAt: seg.arriving_at ?? null,
            duration: seg.duration ?? null,
            marketingCarrier: mkt?.iata_code ?? null,
            operatingCarrier: op?.iata_code ?? null,
            flightNumber: seg.marketing_carrier_flight_number ?? null,
            aircraft: ac?.name ?? ac?.iata_code ?? seg.aircraft ?? null,
            cabinClass: paxSeg?.cabin_class ?? null,
            cabinClassMarketingName: paxSeg?.cabin_class_marketing_name ?? null,
          };
        });

        const compKey =
          itin.comparison_key ??
          (segments.map((s) => `${s.marketingCarrier ?? ""}${s.flightNumber ?? ""}@${s.departingAt ?? ""}`).join(">") || null);

        const normSlice: NormalizedFlightSlice = {
          id: rawSlice.id ?? `sli_${si}`,
          origin:
            (rawSlice.origin ? places[rawSlice.origin]?.iata_code : null) ??
            segments[0]?.origin ??
            null,
          destination:
            (rawSlice.destination ? places[rawSlice.destination]?.iata_code : null) ??
            segments[segments.length - 1]?.destination ??
            null,
          duration: sliceDuration,
          stops: Math.max(0, segments.length - 1) + internalStops,
          fareBrandName: brand.fare_brand_name ?? null,
          comparisonKey: compKey,
          segments,
        };

        const brandCabins = new Set<string>();
        const brandMarketing = new Set<string>();
        let checked: number | null = null;
        let carryOn: number | null = null;
        const paxIds: string[] = [];
        for (const p of paxList) {
          if (p.passenger_id) paxIds.push(p.passenger_id);
          for (const ps of p.segments ?? []) {
            if (ps.cabin_class) brandCabins.add(ps.cabin_class);
            if (ps.cabin_class_marketing_name) brandMarketing.add(ps.cabin_class_marketing_name);
            for (const bag of ps.baggages ?? []) {
              const qty = typeof bag.quantity === "number" ? bag.quantity : 0;
              if (bag.type === "checked") checked = checked === null ? qty : Math.min(checked, qty);
              if (bag.type === "carry_on") carryOn = carryOn === null ? qty : Math.min(carryOn, qty);
            }
          }
        }

        for (const offer of brand.offers ?? []) {
          if (!offer.id) continue;
          const ownerRef = offer.owner ? airlines[offer.owner] : undefined;
          const ownerCode = ownerRef?.iata_code ?? null;

          if (offer.type === "single_ticket") {
            let acc = singleMap.get(offer.id);
            if (!acc) {
              acc = {
                raw: offer,
                slicesByIndex: new Map(),
                cabins: new Set(),
                marketing: new Set(),
                checked: null,
                carryOn: null,
                paxIds: new Set(),
              };
              singleMap.set(offer.id, acc);
            }
            if (!acc.slicesByIndex.has(si)) {
              acc.slicesByIndex.set(si, normSlice);
            }
            for (const c of brandCabins) acc.cabins.add(c);
            for (const m of brandMarketing) acc.marketing.add(m);
            if (checked !== null) acc.checked = acc.checked === null ? checked : Math.min(acc.checked, checked);
            if (carryOn !== null) acc.carryOn = acc.carryOn === null ? carryOn : Math.min(acc.carryOn, carryOn);
            for (const pid of paxIds) acc.paxIds.add(pid);
          } else if (offer.type === "split_ticket") {
            const parts: string[] = [];
            if (checked !== null) parts.push(`${checked} checked`);
            if (carryOn !== null) parts.push(`${carryOn} carry-on`);
            splitBySlice[si]!.push({
              id: offer.id,
              totalAmount: offer.total_amount ?? "0",
              totalCurrency: offer.total_currency ?? "USD",
              taxAmount: offer.tax_amount ?? null,
              baseAmount: offer.base_amount ?? null,
              cabinClass: brandCabins.size === 1 ? ([...brandCabins][0] ?? null) : brandCabins.size > 1 ? `mixed (${[...brandCabins].sort().join(", ")})` : null,
              cabinClassMarketingName: brandMarketing.size > 0 ? [...brandMarketing].sort().join(", ") : null,
              airline: {
                iataCode: ownerCode,
                name: ownerRef?.name ?? null,
                logoLockupUrl: ownerRef?.logo_lockup_url ?? null,
                logoSymbolUrl: ownerRef?.logo_symbol_url ?? null,
              },
              duration: normSlice.duration,
              stops: normSlice.stops,
              slices: [normSlice],
              baggage: { checkedBags: checked, carryOnBags: carryOn, summary: parts.length ? parts.join(", ") : null },
              conditions: {
                refundBeforeDeparture: normalizeCondition(offer.conditions?.refund_before_departure ?? null),
                changeBeforeDeparture: normalizeCondition(offer.conditions?.change_before_departure ?? null),
              },
              paymentRequirements: toPayment(offer.payment_requirements),
              expiresAt: offer.expires_at ?? null,
              rawPassengerIds: paxIds,
              isTestInventory: ownerCode === "ZZ",
              ticketType: "split_ticket",
            });
          }
        }
      }
    }
  }

  const singleTickets: NormalizedFlightOffer[] = [];
  for (const acc of singleMap.values()) {
    if (sliceCount > 0 && acc.slicesByIndex.size < sliceCount) continue;
    const orderedSlices: NormalizedFlightSlice[] = [];
    for (let i = 0; i < sliceCount; i++) {
      const s = acc.slicesByIndex.get(i);
      if (s) orderedSlices.push(s);
    }
    const ownerRef = acc.raw.owner ? airlines[acc.raw.owner] : undefined;
    const ownerCode = ownerRef?.iata_code ?? null;
    const parts: string[] = [];
    if (acc.checked !== null) parts.push(`${acc.checked} checked`);
    if (acc.carryOn !== null) parts.push(`${acc.carryOn} carry-on`);
    singleTickets.push({
      id: acc.raw.id ?? "",
      totalAmount: acc.raw.total_amount ?? "0",
      totalCurrency: acc.raw.total_currency ?? "USD",
      taxAmount: acc.raw.tax_amount ?? null,
      baseAmount: acc.raw.base_amount ?? null,
      cabinClass: acc.cabins.size === 1 ? ([...acc.cabins][0] ?? null) : acc.cabins.size > 1 ? `mixed (${[...acc.cabins].sort().join(", ")})` : null,
      cabinClassMarketingName: acc.marketing.size > 0 ? [...acc.marketing].sort().join(", ") : null,
      airline: {
        iataCode: ownerCode,
        name: ownerRef?.name ?? null,
        logoLockupUrl: ownerRef?.logo_lockup_url ?? null,
        logoSymbolUrl: ownerRef?.logo_symbol_url ?? null,
      },
      duration: orderedSlices.map((s) => s.duration).filter(Boolean).join("+") || null,
      stops: orderedSlices.reduce((sum, s) => sum + s.stops, 0),
      slices: orderedSlices,
      baggage: { checkedBags: acc.checked, carryOnBags: acc.carryOn, summary: parts.length ? parts.join(", ") : null },
      conditions: {
        refundBeforeDeparture: normalizeCondition(acc.raw.conditions?.refund_before_departure ?? null),
        changeBeforeDeparture: normalizeCondition(acc.raw.conditions?.change_before_departure ?? null),
      },
      paymentRequirements: toPayment(acc.raw.payment_requirements),
      expiresAt: acc.raw.expires_at ?? null,
      rawPassengerIds: [...acc.paxIds],
      isTestInventory: ownerCode === "ZZ",
      ticketType: "single_ticket",
    });
  }

  return { singleTickets, splitBySlice, sliceCount };
}

/**
 * Combined multi-city offer request using Duffel's view=itineraries and include_split_ticket=true.
 * Returns both whole-route single_ticket offers and per-slice split_ticket one-way offers in one call.
 */
async function searchMultiCityFlightsSingle(
  input: FlightSearchInput,
): Promise<MultiCityFlightSearchResult> {
  assertDifferentFlightEndpoints(input);
  if (!isDuffelConfigured()) {
    throw new Error("DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  const key = `${flightSearchCacheKey(input)}:itineraries` + (input.cacheScope ? ":" + input.cacheScope : "");
  return cacheGetOrSet(key, OFFER_CACHE_TTL, async () => {
    const response = await duffelRequest<{ data?: DuffelItinerariesResponseData }>(
      "/air/offer_requests",
      {
        method: "POST",
        timeoutMs: SEARCH_TIMEOUT_MS,
        query: { return_offers: "true", view: "itineraries" },
        body: {
          data: {
            include_split_ticket: true,
            slices: input.slices.map((slice) => ({
              origin: slice.origin.toUpperCase(),
              destination: slice.destination.toUpperCase(),
              departure_date: slice.departureDate,
            })),
            passengers: input.passengers.map(formatDuffelPassenger),
            cabin_class: input.cabinClass ?? "economy",
            ...(typeof input.maxConnections === "number"
              ? { max_connections: input.maxConnections }
              : {}),
          },
        },
      },
    );

    return normalizeDuffelItinerariesResponse(response.data ?? {});
  });
}

/** Multi-city search with the same party split as searchFlights for groups over 9. */
export async function searchMultiCityFlights(input: FlightSearchInput): Promise<MultiCityFlightSearchResult> {
  return prefetchSearch("flights", "multi-city", input, () => searchMultiCityFlightsDirect(input));
}

async function searchMultiCityFlightsDirect(input: FlightSearchInput): Promise<MultiCityFlightSearchResult> {
  const parties = splitDuffelParties(input.passengers);
  if (!parties) {
    throw new Error("This group is too large to quote: more than 27 travelers, or more infants than adults.");
  }
  if (parties.length === 1) return searchMultiCityFlightsSingle({ ...input, passengers: parties[0]! });
  const results = await Promise.all(parties.map((party, i) => searchMultiCityFlightsSingle({ ...input, passengers: party, cacheScope: "party" + (i + 1) })));
  const sliceCount = Math.max(...results.map((r) => r.splitBySlice.length));
  return {
    singleTickets: combinePartyOffers(results.map((r) => r.singleTickets), parties),
    splitBySlice: Array.from({ length: sliceCount }, (_, i) =>
      combinePartyOffers(results.map((r) => r.splitBySlice[i] ?? []), parties),
    ),
    sliceCount,
  };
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
