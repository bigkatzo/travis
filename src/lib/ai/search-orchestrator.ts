/**
 * Parallel fan-out orchestrator for Create Trip from Chat.
 * Runs Duffel flights, Nuitee stays / map pins, and Google Places behind
 * Redis cache + rate-limit guards with graceful partial results.
 */

import {
  buildCancellationAdvocacy,
  buildDateSavingsMatrix,
  perPersonAmount,
  rankFlightOffers,
  rankStayOptions,
  type AdvocacyHighlight,
  type DateMatrixRow,
  type TripQueryPlan,
} from "@/lib/ai/trip-planner";
import {
  isDuffelConfigured,
  searchDuffelPlaces,
  searchFlights,
  type NormalizedFlightOffer,
} from "@/lib/providers/duffel";
import { flightSearchDestinations } from "@/lib/providers/flight-hubs";
import {
  isGoogleMapsConfigured,
  searchPlaces,
  type NormalizedPlacePin,
} from "@/lib/providers/maps";
import {
  isNuiteeConfigured,
  searchNuiteePlaces,
  searchStays,
  type NormalizedStayOption,
} from "@/lib/providers/nuitee";
import { searchAllStays, stayOptionToNormalized } from "@/lib/providers/stays";
import { isTravalaConfigured } from "@/lib/providers/travala";
import type { StayOption } from "@/lib/providers/stay-types";
import type { ResolvedPlace } from "@/lib/ai/schemas";

/** Cap parallel Nuitee date-matrix calls to avoid "Rate limit exceeded for nuitee". */
const NUITEE_DATE_CONCURRENCY = 2;

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array<R>(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i]!, i);
    }
  }
  await Promise.all(Array.from({ length: limit }, () => run()));
  return results;
}

export type ProviderUnitStatus =
  | "ok"
  | "empty"
  | "timeout"
  | "rate_limited"
  | "error"
  | "not_enabled"
  | "skipped";

export type ProviderUnitResult<T> = {
  status: ProviderUnitStatus;
  provider: string;
  datePairId?: string;
  results: T;
  fetchedAt: string;
  error?: string;
};

export type OrchestratorRecommendations = {
  flights: ReturnType<typeof rankFlightOffers>;
  stays: ReturnType<typeof rankStayOptions>;
  places: NormalizedPlacePin[];
  perPerson: {
    cheapestFlight: number | null;
    cheapestStay: number | null;
    tripEstimate: number | null;
  };
};

export type OrchestratorResult = {
  plan: TripQueryPlan;
  recommendations: OrchestratorRecommendations;
  dateMatrix: DateMatrixRow[];
  advocacyHighlights: AdvocacyHighlight[];
  providerStatus: ProviderUnitResult<unknown>[];
  flightsByDate: Record<string, NormalizedFlightOffer[]>;
  staysByDate: Record<string, NormalizedStayOption[]>;
  /** Aggregated Nuitee + Travala stays (provider-tagged StayOption). */
  stayOptionsByDate: Record<string, StayOption[]>;
};

export async function resolveLocation(
  query: string,
  kind: "flight_origin" | "flight_destination" | "stay_destination",
  countryHint?: string,
): Promise<ResolvedPlace> {
  const [duffelPlaces, nuiteePlaces] = await Promise.all([
    isDuffelConfigured()
      ? searchDuffelPlaces(query).catch(() => [])
      : Promise.resolve([]),
    isNuiteeConfigured()
      ? searchNuiteePlaces(query).catch(() => [])
      : Promise.resolve([]),
  ]);

  let duffelFiltered = duffelPlaces;
  if (countryHint) {
    const hinted = duffelPlaces.filter(
      (p) => p.iataCountryCode?.toUpperCase() === countryHint.toUpperCase(),
    );
    if (hinted.length) duffelFiltered = hinted;
  }

  const city =
    duffelFiltered.find((p) => p.type === "city" && p.iataCode) ??
    duffelFiltered.find((p) => p.iataCode) ??
    null;

  let nuitee =
    nuiteePlaces.find((p) =>
      countryHint
        ? (p.formattedAddress ?? "").toLowerCase().includes(countryHint.toLowerCase())
        : true,
    ) ??
    nuiteePlaces[0] ??
    null;

  if (kind === "stay_destination" && !nuitee && nuiteePlaces[0]) {
    nuitee = nuiteePlaces[0];
  }

  const alternatives = [
    ...duffelFiltered.slice(0, 3).map((p) => ({
      label: p.name,
      countryCode: p.iataCountryCode,
    })),
    ...nuiteePlaces.slice(0, 3).map((p) => ({
      label: `${p.displayName}${p.formattedAddress ? `, ${p.formattedAddress}` : ""}`,
      countryCode: null as string | null,
    })),
  ];

  const confidence = city || nuitee ? (city && nuitee ? 0.9 : 0.6) : 0.2;

  return {
    raw: query,
    label: nuitee
      ? `${nuitee.displayName}${nuitee.formattedAddress ? `, ${nuitee.formattedAddress}` : ""}`
      : city?.name ?? query,
    countryCode: city?.iataCountryCode ?? null,
    duffel: city?.iataCode
      ? {
          iataCode: city.iataCode,
          type: city.type === "airport" ? "airport" : "city",
          airportCodes:
            city.airportCodes.length > 0
              ? city.airportCodes
              : city.iataCode
                ? [city.iataCode]
                : [],
        }
      : null,
    nuitee: nuitee
      ? {
          placeId: nuitee.placeId,
          latitude: city?.latitude ?? null,
          longitude: city?.longitude ?? null,
        }
      : null,
    confidence,
    alternatives,
  };
}

export async function resolvePlanPlaces(plan: TripQueryPlan): Promise<TripQueryPlan> {
  const next = structuredClone(plan);
  if (!next.origin.duffel || !next.origin.nuitee) {
    next.origin = await resolveLocation(
      next.origin.raw,
      "flight_origin",
      next.origin.countryCode ?? undefined,
    );
  }
  if (!next.destination.duffel || !next.destination.nuitee) {
    next.destination = await resolveLocation(
      next.destination.raw,
      "flight_destination",
      next.destination.countryCode ?? undefined,
    );
  }
  return next;
}

async function settledUnit<T>(
  provider: string,
  datePairId: string | undefined,
  run: () => Promise<T>,
): Promise<ProviderUnitResult<T>> {
  const fetchedAt = new Date().toISOString();
  try {
    const results = await run();
    const empty =
      (Array.isArray(results) && results.length === 0) ||
      results === null ||
      results === undefined;
    return {
      status: empty ? "empty" : "ok",
      provider,
      datePairId,
      results,
      fetchedAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    const status: ProviderUnitStatus = /rate limit/i.test(message)
      ? "rate_limited"
      : /timeout|504/i.test(message)
        ? "timeout"
        : /not enabled|403/i.test(message)
          ? "not_enabled"
          : "error";
    return {
      status,
      provider,
      datePairId,
      results: [] as T,
      fetchedAt,
      error: message,
    };
  }
}

export async function runSearchOrchestrator(
  planInput: TripQueryPlan,
  options: { hideTestInventory?: boolean } = {},
): Promise<OrchestratorResult> {
  const plan = await resolvePlanPlaces(planInput);
  const providerStatus: ProviderUnitResult<unknown>[] = [];
  const flightsByDate: Record<string, NormalizedFlightOffer[]> = {};
  const staysByDate: Record<string, NormalizedStayOption[]> = {};
  const stayOptionsByDate: Record<string, StayOption[]> = {};
  const flightTotals: Record<string, number | null> = {};
  const stayTotals: Record<string, number | null> = {};

  const originIata = plan.origin.duffel?.iataCode;
  const destIata = plan.destination.duffel?.iataCode;
  const placeId = plan.destination.nuitee?.placeId;
  const adults = plan.party.adults;
  const childrenAges = plan.party.childrenAges;

  const passengers: Array<{
    type: "adult" | "child" | "infant_without_seat";
    age?: number;
  }> = [
    ...Array.from({ length: adults }, () => ({ type: "adult" as const })),
    ...childrenAges.map((age) =>
      age < 2
        ? { type: "infant_without_seat" as const, age }
        : { type: "child" as const, age },
    ),
  ];

  const destCandidates = flightSearchDestinations(destIata);

  const flightResults = await Promise.all(
    plan.dates.matrix.map((pair) =>
      settledUnit("duffel", pair.id, async () => {
        if (!isDuffelConfigured() || !originIata || destCandidates.length === 0) {
          throw new Error("Duffel not configured or places unresolved");
        }
        let best: NormalizedFlightOffer[] = [];
        for (const destination of destCandidates) {
          const offers = await searchFlights({
            slices: [
              {
                origin: originIata,
                destination,
                departureDate: pair.depart,
              },
              {
                origin: destination,
                destination: originIata,
                departureDate: pair.return,
              },
            ],
            passengers,
            cabinClass: plan.flights.cabinClass,
            maxConnections: plan.flights.maxConnections ?? undefined,
          });
          const filtered = options.hideTestInventory
            ? offers.filter((o) => !o.isTestInventory)
            : offers;
          if (filtered.length > 0) {
            best = filtered;
            break;
          }
          // Keep test inventory from the primary airport if hubs also empty.
          if (!options.hideTestInventory && offers.length > 0 && best.length === 0) {
            best = offers;
          }
        }
        return best;
      }),
    ),
  );

  // placeId alone returns live stays; sending lat/lng with placeId makes Nuitee
  // return 0 results. Only fall back to coords when placeId is absent.
  const stayCoords =
    placeId
      ? { latitude: undefined, longitude: undefined }
      : {
          latitude: plan.destination.nuitee?.latitude ?? undefined,
          longitude: plan.destination.nuitee?.longitude ?? undefined,
        };

  const stayResults = await mapPool(
    plan.dates.matrix,
    NUITEE_DATE_CONCURRENCY,
    (pair) =>
      settledUnit(
        isNuiteeConfigured() || isTravalaConfigured() ? "stays" : "nuitee",
        pair.id,
        async () => {
          if (!isNuiteeConfigured() && !isTravalaConfigured()) {
            throw new Error("No stay providers configured");
          }
          const aggregated = await searchAllStays({
            checkin: pair.depart,
            checkout: pair.return,
            currency: plan.currency,
            occupancies: plan.party.rooms.map((r) => ({
              adults: r.adults,
              children: r.children,
            })),
            placeId: placeId ?? undefined,
            cityName: placeId ? undefined : plan.destination.raw,
            countryCode: plan.destination.countryCode ?? undefined,
            latitude: stayCoords.latitude,
            longitude: stayCoords.longitude,
            location: plan.destination.label || plan.destination.raw,
            limit: 20,
            roomMapping: true,
            providers: [
              ...(isNuiteeConfigured() ? (["nuitee"] as const) : []),
              ...(isTravalaConfigured() ? (["travala"] as const) : []),
            ],
          });
          return aggregated.stays;
        },
      ),
  );

  const pinUnit = settledUnit("nuitee:min-rates", plan.dates.matrix[0]?.id, async () => {
    if (!isNuiteeConfigured() || !plan.dates.matrix[0]) {
      throw new Error("Nuitee map pins unavailable");
    }
    const anchor = plan.dates.matrix[0];
    return searchStays({
      checkin: anchor.depart,
      checkout: anchor.return,
      currency: plan.currency,
      occupancies: plan.party.rooms.map((r) => ({
        adults: r.adults,
        children: r.children,
      })),
      placeId: placeId ?? undefined,
      cityName: placeId ? undefined : plan.destination.raw,
      countryCode: plan.destination.countryCode ?? undefined,
      latitude: stayCoords.latitude,
      longitude: stayCoords.longitude,
      minRatesOnly: true,
      limit: 30,
    });
  });

  const placesUnit = settledUnit("google_places", undefined, async () => {
    if (!isGoogleMapsConfigured()) {
      throw new Error("Google Maps not configured");
    }
    return searchPlaces({
      q: `${plan.destination.label} restaurants attractions`,
    });
  });

  const [pinResult, placesResult] = await Promise.all([pinUnit, placesUnit]);

  for (const unit of flightResults) {
    providerStatus.push(unit);
    if (unit.datePairId && unit.status === "ok") {
      const offers = unit.results as NormalizedFlightOffer[];
      flightsByDate[unit.datePairId] = offers;
      const prices = offers.map((o) => Number(o.totalAmount)).filter(Number.isFinite);
      flightTotals[unit.datePairId] = prices.length ? Math.min(...prices) : null;
    } else if (unit.datePairId) {
      flightsByDate[unit.datePairId] = [];
      flightTotals[unit.datePairId] = null;
    }
  }

  for (const unit of stayResults) {
    providerStatus.push(unit);
    if (unit.datePairId && unit.status === "ok") {
      let stayOptions = unit.results as StayOption[];
      if (plan.stays.refundablePreference === "required") {
        stayOptions = stayOptions.filter((s) =>
          s.rates.some((r) => r.cancellationPolicies.refundableTag === "RFN"),
        );
      }
      if (typeof plan.stays.minStars === "number") {
        stayOptions = stayOptions.filter(
          (s) => (s.starRating ?? 0) >= (plan.stays.minStars ?? 0),
        );
      }
      stayOptionsByDate[unit.datePairId] = stayOptions;
      const stays = stayOptions.map(stayOptionToNormalized);
      staysByDate[unit.datePairId] = stays;
      const prices = stays
        .flatMap((s) => s.rates.map((r) => r.totalAmount))
        .filter((n): n is number => typeof n === "number");
      stayTotals[unit.datePairId] = prices.length ? Math.min(...prices) : null;
    } else if (unit.datePairId) {
      stayOptionsByDate[unit.datePairId] = [];
      staysByDate[unit.datePairId] = [];
      stayTotals[unit.datePairId] = null;
    }
  }

  providerStatus.push(pinResult, placesResult);

  const anchorId = plan.dates.matrix.find((p) => p.isAnchor)?.id ?? plan.dates.matrix[0]?.id;
  const anchorFlights = (anchorId && flightsByDate[anchorId]) || [];
  const anchorStays = (anchorId && staysByDate[anchorId]) || [];

  const flightBuckets = rankFlightOffers(anchorFlights, {
    hideTestInventory: options.hideTestInventory,
    maxConnections: plan.flights.maxConnections,
  });
  const stayBuckets = rankStayOptions(anchorStays);

  const dateMatrix = buildDateSavingsMatrix({
    matrix: plan.dates.matrix,
    flightTotals,
    stayTotals,
    travelers: plan.party.travelers,
  });

  const advocacyHighlights = buildCancellationAdvocacy(
    anchorStays,
    plan.party.travelers,
  );

  const cheapestFlight = flightBuckets.cheapest[0]
    ? Number(flightBuckets.cheapest[0].totalAmount)
    : null;
  const cheapestStay = stayBuckets.cheapest[0]
    ? Math.min(
        ...stayBuckets.cheapest[0].rates
          .map((r) => r.totalAmount)
          .filter((n): n is number => typeof n === "number"),
      )
    : null;
  const tripEstimate =
    typeof cheapestFlight === "number" && typeof cheapestStay === "number"
      ? cheapestFlight + cheapestStay
      : null;

  const places =
    placesResult.status === "ok"
      ? (placesResult.results as NormalizedPlacePin[])
      : pinResult.status === "ok"
        ? (pinResult.results as NormalizedStayOption[])
            .filter((s) => typeof s.latitude === "number" && typeof s.longitude === "number")
            .map((s) => ({
              placeId: `stay:${s.hotelId}`,
              name: s.name ?? s.hotelId,
              address: s.address,
              lat: s.latitude,
              lng: s.longitude,
              rating: s.rating,
              types: ["lodging"],
              source: "stay" as const,
            }))
        : [];

  return {
    plan,
    recommendations: {
      flights: flightBuckets,
      stays: stayBuckets,
      places,
      perPerson: {
        cheapestFlight:
          typeof cheapestFlight === "number"
            ? perPersonAmount(cheapestFlight, plan.party.travelers)
            : null,
        cheapestStay:
          typeof cheapestStay === "number"
            ? perPersonAmount(cheapestStay, plan.party.travelers)
            : null,
        tripEstimate:
          typeof tripEstimate === "number"
            ? perPersonAmount(tripEstimate, plan.party.travelers)
            : null,
      },
    },
    dateMatrix,
    advocacyHighlights,
    providerStatus,
    flightsByDate,
    staysByDate,
    stayOptionsByDate,
  };
}
