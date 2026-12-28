/**
 * Duffel flights provider (Managed Content / test tokens).
 * Typed fetch against https://api.duffel.com with Duffel-Version: v2.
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

export type DuffelCabinClass =
  | "economy"
  | "premium_economy"
  | "business"
  | "first";

export type DuffelCondition = {
  allowed: boolean;
  penaltyAmount: string | null;
  penaltyCurrency: string | null;
};

export type NormalizedFlightOffer = {
  id: string;
  totalAmount: string;
  totalCurrency: string;
  taxAmount: string | null;
  baseAmount: string | null;
  cabinClass: string | null;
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
  expiresAt: string | null;
  rawPassengerIds: string[];
};

export type NormalizedFlightSlice = {
  id: string;
  origin: string | null;
  destination: string | null;
  duration: string | null;
  stops: number;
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
};

export type FlightSearchInput = {
  slices: Array<{
    origin: string;
    destination: string;
    departureDate: string;
  }>;
  passengers: Array<{ type: "adult" | "child" | "infant_without_seat" }>;
  cabinClass?: DuffelCabinClass;
  maxConnections?: number;
};

type DuffelOfferConditionRaw = {
  allowed?: boolean;
  penalty_amount?: string | null;
  penalty_currency?: string | null;
} | null;

type DuffelOfferRaw = {
  id?: string;
  total_amount?: string;
  total_currency?: string;
  tax_amount?: string | null;
  base_amount?: string | null;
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
  slices?: Array<{
    id?: string;
    duration?: string | null;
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
      passengers?: Array<{
        cabin_class?: string | null;
        baggages?: Array<{ type?: string; quantity?: number }>;
      }>;
    }>;
  }>;
  passengers?: Array<{ id?: string }>;
  available_services?: unknown[];
};

function normalizeCondition(raw: DuffelOfferConditionRaw): DuffelCondition | null {
  if (!raw || typeof raw.allowed !== "boolean") return null;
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

export function normalizeDuffelOffer(raw: DuffelOfferRaw): NormalizedFlightOffer {
  const slices: NormalizedFlightSlice[] = (raw.slices ?? []).map((slice) => {
    const segments: NormalizedFlightSegment[] = (slice.segments ?? []).map((segment) => ({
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
    }));

    return {
      id: slice.id ?? "",
      origin: slice.origin?.iata_code ?? segments[0]?.origin ?? null,
      destination:
        slice.destination?.iata_code ??
        segments[segments.length - 1]?.destination ??
        null,
      duration: slice.duration ?? null,
      stops: Math.max(0, segments.length - 1),
      segments,
    };
  });

  const stops = slices.reduce((sum, slice) => sum + slice.stops, 0);
  const duration = slices.map((s) => s.duration).filter(Boolean).join("+") || null;

  return {
    id: raw.id ?? "",
    totalAmount: raw.total_amount ?? "0",
    totalCurrency: raw.total_currency ?? "USD",
    taxAmount: raw.tax_amount ?? null,
    baseAmount: raw.base_amount ?? null,
    cabinClass: raw.cabin_class ?? null,
    airline: {
      iataCode: raw.owner?.iata_code ?? null,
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
    expiresAt: raw.expires_at ?? null,
    rawPassengerIds: (raw.passengers ?? [])
      .map((p) => p.id)
      .filter((id): id is string => Boolean(id)),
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
    throw new Error("DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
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
  const paxKey = input.passengers.map((p) => p.type).join(",");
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

export async function searchFlights(
  input: FlightSearchInput,
): Promise<NormalizedFlightOffer[]> {
  if (!isDuffelConfigured()) {
    throw new Error("DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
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
            passengers: input.passengers.map((p) => ({ type: p.type })),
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
    throw new Error("DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  const key = normalizeCacheKey(["duffel", "offer", offerId]);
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

export async function getSeatMaps(offerId: string): Promise<unknown[]> {
  if (!isDuffelConfigured()) {
    throw new Error("DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured");
  }

  const key = normalizeCacheKey(["duffel", "seat-maps", offerId]);
  return cacheGetOrSet(key, SEAT_MAP_CACHE_TTL, async () => {
    const response = await duffelRequest<{ data?: unknown[] }>("/air/seat_maps", {
      timeoutMs: SEARCH_TIMEOUT_MS,
      query: { offer_id: offerId },
    });
    return response.data ?? [];
  });
}

/** Exported for future booking flow (Step 3). */
export const DUFFEL_ORDER_TIMEOUT_MS = ORDER_TIMEOUT_MS;

export { isDuffelConfigured };
