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
  type StayRankContext,
  type TripQueryPlan,
} from "@/lib/ai/trip-planner";
import {
  buildCuratedPickHandoff,
  getCurationSourcesForTrip,
  getDiningBookingLinks,
  type BookingChannel,
  type CuratedPickHandoff,
} from "@/lib/ai/curation-sources";
import {
  buildSourceAwarePlaceQueries,
  getArchetypePlaybook,
  type CuratedQuery,
  type DietaryProfile,
  type DiscoveryTag,
  type TripArchetype,
} from "@/lib/ai/taste-engine";
import {
  isDuffelConfigured,
  searchDuffelPlaces,
  searchFlights,
  type NormalizedFlightOffer,
} from "@/lib/providers/duffel";
import {
  flightHubFallbackNote,
  flightSearchDestinations,
} from "@/lib/providers/flight-hubs";
import { lookupLocalIataPlace } from "@/lib/providers/place-aliases";
import {
  geocode,
  isGoogleMapsConfigured,
  isMapboxConfigured,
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

export type CuratedPlacePin = Omit<NormalizedPlacePin, "source"> & {
  discoveryTag?: DiscoveryTag;
  editorialCue?: string;
  source:
    | "google_places"
    | "stay"
    | "geocode"
    | "friend_rec"
    | "editorial"
    | "engine"
    | "social_tastemaker";
  discoveryTier?: "iconic" | "insider" | "friend_pick";
  bookingChannel?: BookingChannel;
  bookingUrl?: string;
  bookableInEngine?: boolean;
  handoff?: CuratedPickHandoff;
};

/**
 * Build archetype- and diet-aware Places queries instead of generic
 * "best restaurants in <city>".
 */
export function buildPlacesSearchQueries(plan: TripQueryPlan): CuratedQuery[] {
  const destination =
    plan.destination.label || plan.destination.raw || "destination";
  const interests = [
    ...(plan.activities?.interests || []),
    ...(plan.vibe || []),
    ...(plan.activities?.wishList || [])
      .filter((w) => w.status !== "dropped")
      .map((w) => w.title),
  ];
  const archetype = inferArchetypeFromPlan(plan);
  const diets = inferDietsFromPlan(plan);
  return buildSourceAwarePlaceQueries({
    destination,
    country: plan.destination.countryCode ?? undefined,
    archetype,
    diets,
    mixedGroup: diets.includes("mixed_group"),
    discoveryStyle: "balanced",
    interests,
  });
}

/**
 * Activity / "things to do" queries from curation sources + archetype taste,
 * never generic "top attractions museums things to do".
 */
export function buildActivitySearchQueries(plan: TripQueryPlan): CuratedQuery[] {
  const city = plan.destination.label || plan.destination.raw || "destination";
  const archetype = inferArchetypeFromPlan(plan);
  const playbook = getArchetypePlaybook(archetype);
  const sources = getCurationSourcesForTrip({
    destination: city,
    country: plan.destination.countryCode ?? undefined,
    archetype,
    limit: 4,
  });
  const wishes = (plan.activities?.wishList || [])
    .filter((w) => w.status !== "dropped")
    .map((w) => w.title)
    .slice(0, 2);
  const interests = (plan.activities?.interests || plan.vibe || []).slice(0, 2);
  const queries: CuratedQuery[] = [];

  for (const s of sources.slice(0, 2)) {
    queries.push({
      q: `${city} ${s.name} experiences day trips`,
      tag: s.scope === "global" ? "iconic" : "insider",
      editorialCue: s.name,
    });
  }

  if (archetype === "food_culture") {
    queries.push({
      q: `${city} neighborhood food markets walking tours`,
      tag: "insider",
      editorialCue: "food and culture walk",
    });
  } else if (archetype === "party_nightlife" || archetype === "bachelor_bachelorette") {
    queries.push({
      q: `${city} rooftop bars live music nightlife`,
      tag: "iconic",
      editorialCue: "night energy",
    });
  } else if (archetype === "adventure") {
    queries.push({
      q: `${city} outdoor adventure day trips hiking`,
      tag: "insider",
      editorialCue: "adventure day",
    });
  } else if (archetype === "ski") {
    queries.push({
      q: `${city} ski experiences apres activities`,
      tag: "iconic",
      editorialCue: "mountain day",
    });
  } else if (archetype === "honeymoon_romance") {
    queries.push({
      q: `${city} scenic walks sunset viewpoints galleries`,
      tag: "insider",
      editorialCue: "quiet romance",
    });
  } else if (archetype === "family") {
    queries.push({
      q: `${city} family friendly parks museums experiences`,
      tag: "iconic",
      editorialCue: "family day",
    });
  } else {
    queries.push({
      q: playbook
        ? `${city} ${playbook.label.toLowerCase()} neighborhood experiences`
        : `${city} local neighborhood experiences day trips`,
      tag: "insider",
      editorialCue: playbook?.label || "local experiences",
    });
  }

  for (const wish of wishes) {
    queries.push({
      q: `${city} ${wish}`,
      tag: "insider",
      editorialCue: `wish list: ${wish}`,
    });
  }
  for (const interest of interests) {
    queries.push({
      q: `${city} ${interest}`,
      tag: "insider",
      editorialCue: "trip interest",
    });
  }

  // Always keep at least one activity query.
  if (!queries.length) {
    queries.push({
      q: `${city} local experiences day trips`,
      tag: "insider",
      editorialCue: "local experiences",
    });
  }
  return queries.slice(0, 4);
}

/**
 * Fill missing trip-center / preferred-area coords from real signals only:
 * stay inventory centroid + geocoded preferred neighborhoods.
 */
export async function enrichStayRankContext(
  base: StayRankContext,
  plan: TripQueryPlan,
  stays: Array<{ latitude?: number | null; longitude?: number | null }>,
): Promise<StayRankContext> {
  const next: StayRankContext = {
    ...base,
    locationAnchors: [...(base.locationAnchors || [])],
  };

  if (!next.tripCenter) {
    const pts = stays.filter(
      (s) =>
        typeof s.latitude === "number" &&
        typeof s.longitude === "number" &&
        Number.isFinite(s.latitude) &&
        Number.isFinite(s.longitude),
    ) as Array<{ latitude: number; longitude: number }>;
    if (pts.length >= 2) {
      next.tripCenter = {
        latitude: pts.reduce((sum, p) => sum + p.latitude, 0) / pts.length,
        longitude: pts.reduce((sum, p) => sum + p.longitude, 0) / pts.length,
      };
    } else if (pts.length === 1) {
      next.tripCenter = {
        latitude: pts[0]!.latitude,
        longitude: pts[0]!.longitude,
      };
    }
  }

  const city = plan.destination.label || plan.destination.raw || "";
  const labels = [
    ...(next.preferredNeighborhoods || []),
    next.preferredAreaLabel,
  ]
    .map((s) => String(s || "").trim())
    .filter(Boolean);
  const canGeocode = isGoogleMapsConfigured() || isMapboxConfigured();
  if (canGeocode && labels.length && city) {
    for (const label of labels.slice(0, 2)) {
      const already = (next.locationAnchors || []).some(
        (a) => a.label?.toLowerCase() === label.toLowerCase(),
      );
      if (already) continue;
      try {
        const hits = await geocode({ address: `${label}, ${city}` });
        const hit = hits.find(
          (h) => typeof h.lat === "number" && typeof h.lng === "number",
        );
        if (hit && typeof hit.lat === "number" && typeof hit.lng === "number") {
          next.locationAnchors = [
            ...(next.locationAnchors || []),
            { label, latitude: hit.lat, longitude: hit.lng },
          ];
        }
      } catch {
        // Geocode optional; ranking still works on other signals.
      }
    }
  }

  return next;
}

export function buildStayRankContext(plan: TripQueryPlan): StayRankContext {
  const archetype = inferArchetypeFromPlan(plan);
  const playbook = getArchetypePlaybook(archetype);
  const destLat = plan.destination.nuitee?.latitude;
  const destLng = plan.destination.nuitee?.longitude;
  const tripCenter =
    typeof destLat === "number" && typeof destLng === "number"
      ? { latitude: destLat, longitude: destLng }
      : null;
  const locationAnchors = (plan.stays.anchors || [])
    .filter(
      (a) =>
        typeof a.latitude === "number" && typeof a.longitude === "number",
    )
    .map((a) => ({
      label: a.label,
      latitude: a.latitude,
      longitude: a.longitude,
    }));
  const lockedLabels = (plan.activities?.lockedAnchors || [])
    .map((a) => a.location || a.title)
    .map((s) => String(s || "").trim())
    .filter(Boolean);
  const preferredNeighborhoods = [
    ...(plan.stays.neighborhoods || []),
    ...lockedLabels.filter((label) =>
      /malasa|chamber|chueca|retiro|salon|centro|ipanema|leblon|poblado|chiado/i.test(
        label,
      ),
    ),
  ];
  const hay = [...(plan.vibe || []), ...(plan.activities?.interests || [])]
    .join(" ")
    .toLowerCase();
  const stayDynamic = /shared[_\s-]?villa|villa|one roof|under one roof/.test(hay)
    ? "shared_villa"
    : /boutique|private rooms?/.test(hay)
      ? "boutique_rooms"
      : undefined;
  return {
    preferredNeighborhoods,
    preferredAreaLabel: preferredNeighborhoods[0],
    locationAnchors,
    tripCenter,
    userRecommendations: plan.activities?.userRecommendations || [],
    archetype,
    stayStrategy: playbook?.stayStrategy,
    stayDynamic,
    roomsNeeded: plan.party.rooms?.length || 1,
    travelers: plan.party.travelers,
    couples: plan.party.couples,
    refundablePreference: plan.stays.refundablePreference,
  };
}

function inferArchetypeFromPlan(plan: TripQueryPlan): TripArchetype | undefined {
  const hay = [
    ...(plan.vibe || []),
    ...(plan.activities?.interests || []),
    ...(plan.activities?.lockedAnchors || []).map((a) => a.title),
  ]
    .join(" ")
    .toLowerCase();
  if (/ski|apres|powder/.test(hay)) return "ski";
  if (/bachelor|bachelorette|stag|hen/.test(hay)) return "bachelor_bachelorette";
  if (/honeymoon|romantic|anniversary/.test(hay)) return "honeymoon_romance";
  if (/nightlife|party|festival|club/.test(hay)) return "party_nightlife";
  if (/family|kids/.test(hay)) return "family";
  if (/hike|adventure|trek|surf/.test(hay)) return "adventure";
  if (/food|culinary|wine|design|museum/.test(hay)) return "food_culture";
  if (/solo/.test(hay)) return "solo";
  // Wedding guest crews usually want friends-weekend / couples lodging, not honeymoon.
  if (/wedding/.test(hay) && (plan.party.couples || 0) >= 1) return "friends_couples";
  if (/wedding/.test(hay) && (plan.party.travelers || 0) >= 3) return "friends_weekend";
  if ((plan.party.couples || 0) >= 2) return "friends_couples";
  if ((plan.party.travelers || 0) >= 3) return "friends_weekend";
  return undefined;
}

function inferDietsFromPlan(plan: TripQueryPlan): DietaryProfile[] {
  const hay = [...(plan.vibe || []), ...(plan.activities?.interests || [])]
    .join(" ")
    .toLowerCase();
  const diets: DietaryProfile[] = [];
  if (/vegan/.test(hay)) diets.push("vegan");
  if (/vegetarian/.test(hay)) diets.push("vegetarian");
  if (/kosher/.test(hay)) diets.push("kosher");
  if (/halal/.test(hay)) diets.push("halal");
  if (/gluten/.test(hay)) diets.push("gluten_free");
  if (/mixed.?group|mixed.?diet/.test(hay)) diets.push("mixed_group");
  return diets;
}

/** Pure helper: tag a Places hit as a friend recommendation with booking handoff. */
export function tagFriendRecommendationPin(
  pin: NormalizedPlacePin,
  placeName: string,
  city?: string,
  country?: string,
): CuratedPlacePin {
  const handoff = buildCuratedPickHandoff({
    name: pin.name || placeName,
    city,
    country,
    bookableInEngine: false,
    source: "friend_rec",
    discoveryTier: "friend_pick",
  });
  return {
    ...pin,
    source: "friend_rec",
    discoveryTier: "friend_pick",
    discoveryTag: "insider",
    editorialCue: `friend pick: ${placeName}`,
    bookingChannel: handoff.bookingChannel,
    bookingUrl: handoff.bookingUrl,
    bookableInEngine: false,
    handoff,
  };
}

/**
 * Resolve bring-your-own friend recommendations via targeted Places lookups.
 * Never drops a pick when Google is unavailable: synthesizes an off-engine handoff card.
 */
export async function resolveFriendRecommendations(input: {
  recommendations: string[];
  destination: string;
  country?: string;
}): Promise<CuratedPlacePin[]> {
  const city = input.destination;
  const country = input.country;
  const out: CuratedPlacePin[] = [];

  for (const placeName of input.recommendations) {
    const q = `${placeName} ${city}`.trim();
    if (isGoogleMapsConfigured()) {
      try {
        const hits = await searchPlaces({ q });
        const hit = hits[0];
        if (hit) {
          out.push(tagFriendRecommendationPin(hit, placeName, city, country));
          continue;
        }
      } catch {
        // Fall through to off-engine synthetic card.
      }
    }

    const handoff = buildCuratedPickHandoff({
      name: placeName,
      city,
      country,
      bookableInEngine: false,
      source: "friend_rec",
      discoveryTier: "friend_pick",
    });
    out.push({
      placeId: `friend:${placeName.toLowerCase().replace(/\s+/g, "-")}`,
      name: placeName,
      address: city || null,
      lat: null,
      lng: null,
      rating: null,
      types: ["friend_recommendation"],
      source: "friend_rec",
      discoveryTier: "friend_pick",
      discoveryTag: "insider",
      editorialCue: `friend pick: ${placeName}`,
      bookingChannel: handoff.bookingChannel,
      bookingUrl: handoff.bookingUrl,
      bookableInEngine: false,
      handoff,
    });
  }

  return out;
}

export function collectUserRecommendationsFromPlan(
  plan: TripQueryPlan,
  extra?: string[],
): string[] {
  const fromPlan = plan.activities?.userRecommendations || [];
  const fromInterests = (plan.activities?.interests || [])
    .map((s) => {
      const m = s.match(/^friend pick:\s*(.+)$/i);
      return m?.[1]?.trim();
    })
    .filter((s): s is string => Boolean(s));
  const all = [...(extra || []), ...fromPlan, ...fromInterests];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of all) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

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
  places: CuratedPlacePin[];
  friendPicks: CuratedPlacePin[];
  diningHandoffs: CuratedPickHandoff[];
  /** Set when production offers came from a nearby hub airport. */
  flightHubNote?: string | null;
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
  const localAlias = lookupLocalIataPlace(query);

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

  let city =
    duffelFiltered.find((p) => p.type === "city" && p.iataCode) ??
    duffelFiltered.find((p) => p.iataCode) ??
    null;

  // Ski / mountain hubs and common origins: local alias when Duffel is empty
  // or returns no usable IATA (live smoke: Aspen / Mexico City unresolved).
  if (!city?.iataCode && localAlias) {
    city = {
      type: localAlias.type,
      name: localAlias.name,
      iataCode: localAlias.iataCode,
      iataCityCode: localAlias.type === "city" ? localAlias.iataCode : null,
      iataCountryCode: localAlias.iataCountryCode,
      cityName: localAlias.name,
      airportCodes: localAlias.airportCodes,
      latitude: null,
      longitude: null,
    };
  }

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
      : city?.name ?? localAlias?.name ?? query,
    countryCode: city?.iataCountryCode ?? localAlias?.iataCountryCode ?? null,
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
  options: {
    hideTestInventory?: boolean;
    userRecommendations?: string[];
  } = {},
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
  let usedFlightDestination: string | null = destIata ?? null;

  const flightResults = await Promise.all(
    plan.dates.matrix.map((pair) =>
      settledUnit("duffel", pair.id, async () => {
        if (!isDuffelConfigured() || !originIata || destCandidates.length === 0) {
          throw new Error("Duffel not configured or places unresolved");
        }
        let best: NormalizedFlightOffer[] = [];
        let bestDestination: string | null = null;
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
            bestDestination = destination;
            break;
          }
          // Keep test inventory from the primary airport if hubs also empty.
          if (!options.hideTestInventory && offers.length > 0 && best.length === 0) {
            best = offers;
            bestDestination = destination;
          }
        }
        if (bestDestination) usedFlightDestination = bestDestination;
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

  const friendRecNames = collectUserRecommendationsFromPlan(
    plan,
    options.userRecommendations,
  );
  const cityLabel = plan.destination.label || plan.destination.raw;
  const countryCode = plan.destination.countryCode ?? undefined;

  const placesUnit = settledUnit("google_places", undefined, async () => {
    if (!isGoogleMapsConfigured()) {
      throw new Error("Google Maps not configured");
    }
    const foodQueries = buildPlacesSearchQueries(plan);
    const activityQueries = buildActivitySearchQueries(plan);
    const city = plan.destination.label || plan.destination.raw || "destination";
    // Keep food + activities both populated from curation / archetype queries.
    const selected: CuratedQuery[] = [
      foodQueries[0] || {
        q: `${city} Michelin Bib Gourmand restaurants`,
        tag: "iconic" as const,
        editorialCue: "Michelin / Bib Gourmand",
      },
      foodQueries[1],
      activityQueries[0],
      activityQueries[1],
    ].filter((q): q is CuratedQuery => Boolean(q));
    const batches = await Promise.all(
      selected.map(async (query) => {
        const places = await searchPlaces({ q: query.q });
        return places.map((p) => ({ place: p, query }));
      }),
    );
    const seen = new Set<string>();
    const places: Array<{
      place: (typeof batches)[number][number]["place"];
      query: (typeof selected)[number];
    }> = [];
    for (const batch of batches) {
      for (const row of batch) {
        const key = row.place.placeId || row.place.name;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        places.push(row);
      }
    }
    return places.map(({ place: p, query }) => {
      const tag = query.tag;
      const cue = query.editorialCue;
      const links = getDiningBookingLinks(p.name, cityLabel, countryCode);
      const primaryLink = links[0];
      const handoff = buildCuratedPickHandoff({
        name: p.name,
        city: cityLabel,
        country: countryCode,
        bookableInEngine: false,
        source: "editorial",
        discoveryTier: tag === "iconic" ? "iconic" : "insider",
        preferChannel: primaryLink?.channel,
      });
      const discoveryTier: "iconic" | "insider" =
        tag === "iconic" ? "iconic" : "insider";
      return {
        ...p,
        discoveryTag: tag,
        editorialCue: cue,
        source: "editorial" as const,
        discoveryTier,
        bookingChannel: handoff.bookingChannel,
        bookingUrl: handoff.bookingUrl,
        bookableInEngine: false,
        handoff,
      };
    }) as CuratedPlacePin[];
  });

  const friendUnit = settledUnit("friend_recommendations", undefined, async () =>
    resolveFriendRecommendations({
      recommendations: friendRecNames,
      destination: cityLabel,
      country: countryCode,
    }),
  );

  const [pinResult, placesResult, friendResult] = await Promise.all([
    pinUnit,
    placesUnit,
    friendUnit,
  ]);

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

  providerStatus.push(pinResult, placesResult, friendResult);

  const anchorId = plan.dates.matrix.find((p) => p.isAnchor)?.id ?? plan.dates.matrix[0]?.id;
  const anchorFlights = (anchorId && flightsByDate[anchorId]) || [];
  const anchorStays = (anchorId && staysByDate[anchorId]) || [];

  const flightBuckets = rankFlightOffers(anchorFlights, {
    hideTestInventory: options.hideTestInventory,
    maxConnections: plan.flights.maxConnections,
  });
  const stayRankContext = await enrichStayRankContext(
    buildStayRankContext(plan),
    plan,
    anchorStays,
  );
  const stayBuckets = rankStayOptions(anchorStays, stayRankContext);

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

  const friendPicks =
    friendResult.status === "ok"
      ? (friendResult.results as CuratedPlacePin[])
      : [];

  const editorialPlaces: CuratedPlacePin[] =
    placesResult.status === "ok"
      ? (placesResult.results as CuratedPlacePin[])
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
              bookableInEngine: true,
              bookingChannel: "direct_travis" as const,
              bookingUrl: "",
            }))
        : [];

  const places = [...friendPicks, ...editorialPlaces];
  const diningHandoffs = places
    .map((p) => p.handoff)
    .filter((h): h is CuratedPickHandoff => Boolean(h));

  const flightHubNote = flightHubFallbackNote(destIata, usedFlightDestination);

  return {
    plan,
    recommendations: {
      flights: flightBuckets,
      stays: stayBuckets,
      places,
      friendPicks,
      diningHandoffs,
      flightHubNote,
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
