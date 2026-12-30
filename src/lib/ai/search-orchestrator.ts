/**
 * Parallel fan-out orchestrator for Create Trip from Chat.
 * Runs Duffel flights, Nuitee stays / map pins, and Google Places behind
 * Redis cache + rate-limit guards with graceful partial results.
 */

import type { FlightLeg } from "@/lib/ai/flight-intent";
import { addDaysIso, buildTripDateState, currentDate, earliestProposedStart, shiftTripRoute, tripDateMatrix, type TripDateMode, type TripDateState } from "@/lib/brain/dates";
import { cheapestOfferPrice, buildAlternativeDateItems, createDateSearchRound, dateSearchSignature, searchDatePair, selectStayDatePairs, type DateSearchRound } from "@/lib/brain/query-planner";
import { currentPrefetchContext } from "@/lib/cache/intake-prefetch-cache";
import { groupSearchHints, matchesDealbreaker, placeMatchesInterest, selectGroupSearches, type GroupPlaceSearch, type TripGroupProfile } from "@/lib/ai/trip-group";
import { buildCityItinerary, cityName, isMultiCity, legsForStops, normalizeCityStops, returnsHome, type CityStop, type CityStopInput } from "@/lib/ai/multi-city";
import { flexibleShifts, monthRangeFromText, routeLegsOfPlan, searchMultiCityLegFlights } from "@/lib/ai/multi-city-flights";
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
import { curatedAreaGuide } from "@/lib/ai/area-guide";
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
  browseCurationForTrip,
  curatedFoodAndActivityNames,
  curatedStayCitations,
  curatedStayNames,
  sanitizeBrowseResult,
  type BrowseExtractedPlace,
  type BrowseProfileHints,
  type CurationBrowseResult,
} from "@/lib/browse";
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
import { SAME_AIRPORT_ERROR, summarizeFlightSearch, type FlightSearchStatus } from "@/lib/trips/flight-search-status";
import { sameCityName } from "@/lib/ai/origin-intent";
import { resolveNearbyAirport } from "@/lib/providers/nearby-airports";
import { isGenericInterest } from "@/lib/trips/activity-interests";
import { findNamedOsmPlace, searchTripInterests } from "@/lib/trips/interest-places";
import {
  geocode,
  isGoogleMapsConfigured,
  isMapboxConfigured,
  searchPlaces,
  type NormalizedPlacePin,
} from "@/lib/providers/maps";
import {
  inferGuestNationality,
  isNuiteeConfigured,
  listHotelCatalog,
  searchNuiteePlaces,
  searchStays,
  type NormalizedStayOption,
} from "@/lib/providers/nuitee";
import { nuiteeToStayOption, searchAllStays, stayOptionToNormalized } from "@/lib/providers/stays";
import { isTravalaConfigured } from "@/lib/providers/travala";
import type { StayOption } from "@/lib/providers/stay-types";
import type { ResolvedPlace } from "@/lib/ai/schemas";

export type CuratedPlacePin = Omit<NormalizedPlacePin, "source"> & {
  discoveryTag?: DiscoveryTag;
  /** Section chosen for a personalized activity or nightlife pick, such as a jazz club. */
  exploreCategory?: "activity" | "food";
  /** Generic traveler interest that led to this pick. */
  matchedInterest?: string;
  editorialCue?: string;
  /** Exact editorial page URL when a real browse citation exists. */
  sourceUrl?: string;
  /** True only when a fetched guide page named this place. */
  curatedFromBrowse?: boolean;
  consensusScore?: number;
  source:
    | "google_places"
    | "stay"
    | "geocode"
    | "friend_rec"
    | "editorial"
    | "engine"
    | "openstreetmap"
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
      // Search hint only; curated badges need a real browsed citation.
      editorialCue: "local experiences",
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
function areaKey(value: string): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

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
  // Fallback when geocoding is unavailable: curated Area Guide coordinates for this city.
  const curatedGuide = curatedAreaGuide(city);
  if (curatedGuide && labels.length) {
    for (const label of labels.slice(0, 2)) {
      const key = areaKey(label);
      const already = (next.locationAnchors || []).some(
        (a) => areaKey(a.label || "") === key,
      );
      if (already || !key) continue;
      const area = curatedGuide.areas.find((a) => {
        const ak = areaKey(a.name);
        return ak === key || ak.includes(key) || key.includes(ak);
      });
      if (area && !(area.lat === 0 && area.lng === 0)) {
        next.locationAnchors = [
          ...(next.locationAnchors || []),
          { label: area.name, latitude: area.lat, longitude: area.lng },
        ];
      }
    }
  }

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
  interests?: string[];
}): Promise<CuratedPlacePin[]> {
  const city = input.destination;
  const country = input.country;
  const out: CuratedPlacePin[] = [];

  for (const placeName of input.recommendations) {
    // Interests are search queries, never places recommended by a friend.
    if (isGenericInterest(placeName, { destination: city, interests: input.interests })) continue;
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

    const osm = await findNamedOsmPlace(placeName, city, country).catch(() => null);
    if (osm) {
      out.push(tagFriendRecommendationPin({
        placeId: osm.placeId,
        name: osm.name,
        address: osm.address,
        lat: osm.lat,
        lng: osm.lng,
        rating: null,
        types: osm.types,
        source: "geocode",
      }, placeName, city, country));
      continue;
    }

    // An unresolved recommendation stays a recommendation, without an invented booking link.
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
  flightSearchStatus?: FlightSearchStatus;
  /** Multi-city: one-way flights for every leg, each item tagged with its leg and its own date. */
  legFlights?: Array<import("@/lib/trips/explore-persist").ExploreItemInsert>;
  /** Flights for alternative date pairs when dates are flexible, each item carrying its own dates. */
  dateOptionFlights?: Array<{ depart: string; ret: string; items: Array<import("@/lib/trips/explore-persist").ExploreItemInsert> }>;
  dateOptionStays?: Array<import("@/lib/trips/explore-persist").ExploreItemInsert>;
  /** Per-city stays and places on a multi-city trip. */
  cities?: Array<CityStop & {
    plan: TripQueryPlan;
    stays: ReturnType<typeof rankStayOptions>;
    places: CuratedPlacePin[];
    friendPicks: CuratedPlacePin[];
  }>;
  perPerson: {
    cheapestFlight: number | null;
    cheapestStay: number | null;
    tripEstimate: number | null;
  };
};

export type OrchestratorBrowseMeta = {
  enabled: boolean;
  cached?: boolean;
  latencyMs?: number;
  costMicrocents?: number;
  placesFound?: number;
  notes?: string[];
  /** URLs actually read (status ok). */
  urlsRead?: string[];
  /** URLs attempted but blocked / unsafe / empty. */
  urlsBlocked?: Array<{ url: string; status: string; error?: string }>;
  places?: Array<{
    name: string;
    kind: string;
    consensusScore: number;
    sourceUrls: string[];
  }>;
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
  browse?: OrchestratorBrowseMeta;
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

  const nearLabel = nuitee
    ? [nuitee.displayName, nuitee.formattedAddress].filter(Boolean).join(", ")
    : undefined;
  let nearby: Awaited<ReturnType<typeof resolveNearbyAirport>> = null;
  if (!city?.iataCode && kind !== "stay_destination" && !(nuitee?.types || []).includes("country")) {
    try {
      nearby = await resolveNearbyAirport(query, { label: nearLabel, countryHint });
    } catch (error) {
      console.warn("[travis/resolve-location]", query, error instanceof Error ? error.message : "unknown");
    }
  }
  if (nearby) {
    city = {
      type: "airport",
      name: nearby.airportName,
      iataCode: nearby.iataCode,
      iataCityCode: null,
      iataCountryCode: nearby.destinationCountryCode,
      cityName: nearby.cityName,
      airportCodes: [nearby.iataCode],
      latitude: nearby.latitude,
      longitude: nearby.longitude,
    };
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
          ...(nearby
            ? {
                nearby: {
                  airportName: nearby.airportName,
                  cityName: nearby.cityName,
                  countryCode: nearby.countryCode,
                  distanceKm: nearby.distanceKm,
                  alternatives: nearby.alternatives,
                },
              }
            : {}),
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

function normalizeHotelMatchKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(hotel|hotels|the|a|an|and|&|spa|resort)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when a Places hit name matches the browsed name closely enough. */
export function placesNameMatches(
  browsedName: string,
  hitName: string,
): boolean {
  const a = normalizeHotelMatchKey(browsedName);
  const b = normalizeHotelMatchKey(hitName);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.includes(a)) return true;
  if (b.length >= 4 && a.includes(b)) return true;
  const aTokens = a.split(" ").filter((t) => t.length > 2);
  const bTokens = new Set(b.split(" ").filter((t) => t.length > 2));
  if (aTokens.length === 0) return false;
  const overlap = aTokens.filter((t) => bTokens.has(t)).length;
  return overlap >= Math.ceil(aTokens.length * 0.7);
}

function placeInDestination(
  hit: { address?: string | null; name?: string | null },
  destination: string,
): boolean {
  const city = (destination.split(",")[0]?.trim() || destination).toLowerCase();
  if (!city) return true;
  const hay = `${hit.address || ""} ${hit.name || ""}`.toLowerCase();
  return hay.includes(city) || hay.includes(normalizeHotelMatchKey(city));
}

async function mapPoolOrch<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i]!);
    }
  }
  await Promise.all(
    Array.from(
      { length: Math.min(concurrency, Math.max(1, items.length)) },
      () => worker(),
    ),
  );
  return results;
}

/**
 * Resolve browsed food/activity names through Google Places (parallel, capped).
 * Drops unresolved / mismatched / no-coord hits. Never passes guide URLs as officialSiteUrl.
 * High consensus is not labeled iconic.
 */
export async function resolveBrowsedPlaces(input: {
  places: BrowseExtractedPlace[];
  destination: string;
  country?: string;
  profile?: BrowseProfileHints;
}): Promise<CuratedPlacePin[]> {
  const city = input.destination.split(",")[0]?.trim() || input.destination;
  const country = input.country;
  const ranked = curatedFoodAndActivityNames(input.places, input.profile);

  if (!isGoogleMapsConfigured()) return [];

  const resolved = await mapPoolOrch(ranked, 4, async (place) => {
    const citation = place.citations[0];
    const sourceUrl = citation?.sourceUrl;
    if (!sourceUrl) return null;
    const cue =
      place.consensusScore > 1
        ? `${citation?.sourceName || "guide"} +${place.consensusScore - 1}`
        : citation?.sourceName || "guide";
    try {
      const hits = await searchPlaces({ q: `${place.name} ${city}`.trim() });
      const hit = hits.find(
        (h) =>
          placesNameMatches(place.name, h.name) &&
          placeInDestination(h, input.destination) &&
          typeof h.lat === "number" &&
          typeof h.lng === "number",
      );
      if (!hit) return null;
      const links = getDiningBookingLinks(hit.name, city, country);
      const handoff = buildCuratedPickHandoff({
        name: hit.name,
        city,
        country,
        bookableInEngine: false,
        source: "editorial",
        discoveryTier: "insider",
        preferChannel: links[0]?.channel,
      });
      const interest = input.profile?.groupHints?.interests.find((i) =>
        placeMatchesInterest({ name: hit.name, types: hit.types, note: place.note }, i));
      const interestSearch = interest
        ? input.profile?.groupHints?.searches?.find((x) => x.interest === interest)
        : undefined;
      return {
        ...hit,
        ...(interest ? {
          matchedInterest: interest,
          ...(interestSearch ? { exploreCategory: interestSearch.category === "food" ? "food" as const : "activity" as const } : {}),
        } : {}),
        discoveryTag: "insider" as const,
        editorialCue: cue,
        sourceUrl,
        curatedFromBrowse: true,
        consensusScore: place.consensusScore,
        source: "editorial" as const,
        discoveryTier: "insider" as const,
        bookingChannel: handoff.bookingChannel,
        bookingUrl: handoff.bookingUrl,
        bookableInEngine: false,
        handoff,
      } satisfies CuratedPlacePin;
    } catch {
      return null;
    }
  });

  const out: CuratedPlacePin[] = [];
  for (const row of resolved) {
    if (row) out.push(row);
  }
  return out;
}

export type CuratedStayHotelMatch = {
  hotelId: string;
  stayName: string;
  sourceName: string;
  sourceUrl: string;
  nuiteeName: string | null;
};

/** Match curated stay names to Nuitee catalog hotelIds with strict normalization. */
export async function matchCuratedStayHotelIds(input: {
  stayNames: string[];
  stayCitations?: Array<{
    name: string;
    sourceName: string;
    sourceUrl: string;
  }>;
  placeId?: string | null;
  cityName?: string;
  countryCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}): Promise<CuratedStayHotelMatch[]> {
  if (!input.stayNames.length || !isNuiteeConfigured()) return [];
  try {
    const catalog = await listHotelCatalog({
      placeId: input.placeId ?? undefined,
      cityName: input.placeId ? undefined : input.cityName,
      countryCode: input.countryCode ?? undefined,
      latitude: input.latitude ?? undefined,
      longitude: input.longitude ?? undefined,
      limit: 200,
    });

    const unmatchedStayNames = input.stayNames
      .slice(0, 8)
      .filter((name) => !catalog.some((h) => h.name && placesNameMatches(name, h.name)));
    const byNameLookups = await mapPoolOrch(
      unmatchedStayNames,
      3,
      async (name) => {
        const batches: typeof catalog = [];
        try {
          const places = await searchNuiteePlaces(
            `${name} ${input.cityName || ""}`.trim(),
          );
          const lodging = places.find((p) =>
            placesNameMatches(name, p.displayName),
          );
          if (lodging) {
            batches.push(
              ...(await listHotelCatalog({
                placeId: lodging.placeId,
                limit: 25,
              })),
            );
          }
        } catch {
          // continue to Google pin lookup
        }
        // Pin the named hotel via Google Places, then pull nearby Nuitee catalog.
        if (isGoogleMapsConfigured()) {
          try {
            const pins = await searchPlaces({
              q: `${name} ${input.cityName || ""}`.trim(),
            });
            const pin = pins.find(
              (p) =>
                placesNameMatches(name, p.name) &&
                typeof p.lat === "number" &&
                typeof p.lng === "number",
            );
            if (pin && typeof pin.lat === "number" && typeof pin.lng === "number") {
              batches.push(
                ...(await listHotelCatalog({
                  latitude: pin.lat,
                  longitude: pin.lng,
                  radius: 1000,
                  limit: 20,
                })),
              );
            }
          } catch {
            // ignore
          }
        }
        return batches;
      },
    );
    const extra = byNameLookups.flat();
    const all = [...catalog];
    const seenCatalog = new Set(catalog.map((h) => h.id));
    for (const h of extra) {
      if (!seenCatalog.has(h.id)) {
        seenCatalog.add(h.id);
        all.push(h);
      }
    }

    const citationByName = new Map(
      (input.stayCitations || []).map((c) => [c.name.toLowerCase(), c]),
    );
    const matches: CuratedStayHotelMatch[] = [];
    for (const name of input.stayNames) {
      const needle = normalizeHotelMatchKey(name);
      if (!needle || needle.length < 4) continue;
      const hit = all.find((h) => placesNameMatches(name, h.name || ""));
      if (!hit?.id || matches.some((m) => m.hotelId === hit.id)) continue;
      const cite = citationByName.get(name.toLowerCase());
      matches.push({
        hotelId: hit.id,
        stayName: name,
        sourceName: cite?.sourceName || "guide",
        sourceUrl: cite?.sourceUrl || "",
        nuiteeName: hit.name,
      });
    }
    return matches.slice(0, 12);
  } catch {
    return [];
  }
}

function browseMetaFromResult(
  enabled: boolean,
  browse: CurationBrowseResult | null,
): OrchestratorBrowseMeta {
  if (!enabled) return { enabled: false };
  if (!browse) {
    return { enabled: true, placesFound: 0, notes: ["Browse unavailable."] };
  }
  const urlsRead: string[] = [];
  const urlsBlocked: Array<{ url: string; status: string; error?: string }> = [];
  for (const attempt of browse.attempts) {
    for (const page of attempt.pages) {
      if (page.status === "ok") {
        urlsRead.push(page.finalUrl || page.url);
      } else {
        urlsBlocked.push({
          url: page.url,
          status: page.status,
          error: page.error,
        });
      }
    }
    if (!attempt.pages.length && attempt.note) {
      urlsBlocked.push({
        url: attempt.attemptedUrls[0] || attempt.sourceId,
        status: "skipped",
        error: attempt.note,
      });
    }
  }
  return {
    enabled: true,
    cached: browse.cached,
    latencyMs: browse.latencyMs,
    costMicrocents: browse.costMicrocents,
    placesFound: browse.places.length,
    notes: browse.notes,
    urlsRead,
    urlsBlocked,
    places: browse.places.slice(0, 40).map((p) => ({
      name: p.name,
      kind: p.kind,
      consensusScore: p.consensusScore,
      sourceUrls: p.citations.map((c) => c.sourceUrl),
    })),
  };
}


/**
 * Duffel slices for the trip's flight shape.
 * round trip: out and back. one-way: outbound only.
 * multi-city / open-jaw: legs from intake when they resolve, otherwise out and back.
 */
async function buildFlightSlices(input: {
  plan: TripQueryPlan;
  originIata: string;
  destination: string;
  depart: string;
  ret: string;
}): Promise<Array<{ origin: string; destination: string; departureDate: string }>> {
  const extra = input.plan as TripQueryPlan & {
    flightType?: string;
    flightLegs?: Array<{ origin?: string; destination?: string; date?: string }>;
  };
  const type = extra.flightType || "round_trip";
  const outbound = {
    origin: input.originIata,
    destination: input.destination,
    departureDate: input.depart,
  };
  if (type === "one_way") return [outbound];
  if ((type === "multi_city" || type === "open_jaw") && (extra.flightLegs?.length || 0) >= 2) {
    const legs = extra.flightLegs || [];
    const anchor = Date.parse(`${input.plan.dates.anchorDepart}T00:00:00Z`);
    const shift = Date.parse(`${input.depart}T00:00:00Z`) - anchor;
    const startMs = Date.parse(`${input.depart}T00:00:00Z`);
    const endMs = Math.max(startMs, Date.parse(`${input.ret}T00:00:00Z`));
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const resolved = await Promise.all(
      legs.map(async (leg) => {
        if (!leg.origin || !leg.destination) return null;
        const [from, to] = await Promise.all([
          resolveLocation(leg.origin, "flight_origin"),
          resolveLocation(leg.destination, "flight_destination"),
        ]);
        const o = from.duffel?.iataCode;
        const d = to.duffel?.iataCode;
        return o && d && o !== d ? { origin: o, destination: d, date: leg.date } : null;
      }),
    );
    if (resolved.every(Boolean)) {
      let prev = startMs;
      return resolved.map((leg, idx) => {
        const l = leg!;
        const spread = startMs + Math.round(((endMs - startMs) * idx) / (resolved.length - 1) / 86_400_000) * 86_400_000;
        const stated = l.date ? Date.parse(`${l.date}T00:00:00Z`) + (Number.isFinite(shift) ? shift : 0) : NaN;
        const at = Math.max(prev, Number.isFinite(stated) ? stated : spread);
        prev = at;
        return { origin: l.origin, destination: l.destination, departureDate: iso(at) };
      });
    }
  }
  return [
    outbound,
    {
      origin: input.destination,
      destination: input.originIata,
      departureDate: input.ret,
    },
  ];
}

type MultiCityPlan = TripQueryPlan & {
  flightType?: string;
  flightLegs?: FlightLeg[];
  cityStops?: CityStopInput[];
  cityItinerary?: CityStop[];
};

type OrchestratorOptions = {
  /** Private group context; never copied into the returned plan. */
  groupProfile?: TripGroupProfile;
  hideTestInventory?: boolean;
  userRecommendations?: string[];
  enableCurationBrowse?: boolean;
  /** Multi-city: true when the traveler gave strict dates, so only the trip dates are searched. */
  flightDatesStrict?: boolean;
  /** Multi-city: traveler text that may name the month or range they want to travel in. */
  flightDateText?: string;
  /** Categories the traveler does not want; the matching provider calls are skipped. */
  skipFlights?: boolean;
  skipStays?: boolean;
  skipActivities?: boolean;
  /** Departure cities when travelers fly from different places. */
  origins?: string[];
  /** True when the traveler chose the dates; false when Travis proposed them. */
  dateExplicit?: boolean;
  /** Internal: search only this plan's anchor, for one city or one custom date. */
  dateOnly?: boolean;
  dateRound?: DateSearchRound;
};

function prepareTripDates(plan: TripQueryPlan, options: OrchestratorOptions): TripDateState {
  const existing = plan.dates.system;
  const legacyStrict = plan.dates.flexibilityDays === 0 && options.flightDatesStrict === undefined && !existing;
  if (options.dateOnly) {
    return buildTripDateState({
      anchorDepart: plan.dates.anchorDepart,
      anchorReturn: plan.dates.anchorReturn,
      mode: "strict",
      explicit: true,
      preserveAnchor: true,
    });
  }
  if (
    existing?.anchor &&
    existing.anchor.depart === plan.dates.anchorDepart &&
    existing.anchor.return === plan.dates.anchorReturn &&
    !(options.flightDatesStrict && existing.mode !== "strict" && !existing.unlockedByCaptain) &&
    !(options.flightDatesStrict === false && existing.mode === "strict")
  ) {
    // Saved candidates stay stable across reads; drop any that have since passed.
    const today = currentDate();
    return {
      ...existing,
      candidates: existing.candidates.filter((c) => c.depart >= today && c.depart >= (existing.explicit ? today : earliestProposedStart(today))),
    };
  }

  let mode: TripDateMode = "flexible";
  let window: { start: string; end: string } | null = null;
  if (options.flightDatesStrict || legacyStrict || existing?.mode === "strict" && options.flightDatesStrict !== false) {
    mode = "strict";
  } else if (existing?.mode === "window" && existing.window) {
    mode = "window";
    window = existing.window;
  } else {
    const text = options.flightDateText || "";
    // A fuzzy month is a window. Exact ISO dates in a brief are not.
    const month = text && !/\d{4}-\d{2}-\d{2}/.test(text) ? monthRangeFromText(text, plan.dates.anchorDepart) : null;
    if (month && plan.dates.anchorDepart >= month.start && plan.dates.anchorDepart <= month.end) {
      mode = "window";
      const nights = Math.round((Date.parse(plan.dates.anchorReturn) - Date.parse(plan.dates.anchorDepart)) / 86400000);
      const lastDeparture = addDaysIso(month.end, -nights);
      window = {
        start: month.start,
        end: lastDeparture >= plan.dates.anchorDepart ? lastDeparture : plan.dates.anchorDepart,
      };
      // Very early/late wording narrows the departure window.
      const lower = text.toLowerCase();
      if (/\bearly\b/.test(lower)) window.end = [addDaysIso(month.start, 9), window.end].sort()[0]!;
      else if (/\bmid\b/.test(lower)) {
        window.start = addDaysIso(month.start, 9);
        window.end = [addDaysIso(month.start, 19), window.end].sort()[0]!;
      } else if (/\blate\b/.test(lower)) window.start = addDaysIso(month.start, 19);
      if (window.end < window.start) window = null;
      if (!window) mode = "flexible";
    }
  }

  const explicit = options.dateExplicit ?? existing?.explicit ?? true;
  const state = buildTripDateState({
    anchorDepart: plan.dates.anchorDepart,
    anchorReturn: plan.dates.anchorReturn,
    mode,
    window,
    flexibilityDays: plan.dates.flexibilityDays,
    events: plan.activities?.lockedAnchors || [],
    customPicks: existing?.customPicks || [],
    explicit,
    preserveAnchor: options.dateExplicit === undefined && !existing,
    vibe: plan.vibe || [],
    countryCode: plan.destination.countryCode,
    destination: plan.destination.label || plan.destination.raw,
    lockedByBooking: existing?.lockedByBooking,
    unlockedByCaptain: existing?.unlockedByCaptain,
  });
  return state;
}

function applyTripDates(plan: TripQueryPlan, options: OrchestratorOptions): void {
  const state = prepareTripDates(plan, options);
  if (options.dateOnly) {
    plan.dates = { ...plan.dates, system: state };
    return;
  }
  if (state.anchor) {
    plan.dates = {
      ...plan.dates,
      anchorDepart: state.anchor.depart,
      anchorReturn: state.anchor.return,
      matrix: tripDateMatrix(state),
    };
  }
  state.searchSignature = dateSearchSignature({ ...plan, dates: { ...plan.dates, system: state } });
  plan.dates.system = state;
}

function dateScope(plan: TripQueryPlan): string {
  const context = currentPrefetchContext();
  return context ? context.id : "trip-" + plan.tripId;
}

/**
 * Search a trip. Multi-city trips get one flight chain plus stays and
 * recommendations for every city, each on that city's own dates.
 */
export async function runSearchOrchestrator(planInput: TripQueryPlan, options: OrchestratorOptions = {}): Promise<OrchestratorResult> {
  const input = planInput as MultiCityPlan;
  if (!isMultiCity(input.flightType)) return runSingleCitySearch(planInput, options);
  const home = cityName(input.origin.label || input.origin.raw);
  const homeRaw = cityName(input.origin.raw);
  const flexible = /^flexible/i.test(input.origin.raw) || !input.origin.duffel?.iataCode;
  const homeCity = flexible ? "" : homeRaw || home;
  const stops = normalizeCityStops(input.cityStops, input.flightLegs, homeCity);
  if (stops.length < 2) return runSingleCitySearch(planInput, options);

  const multiPlan = structuredClone(input);
  applyTripDates(multiPlan, {
    ...options,
    flightDatesStrict: options.flightDatesStrict ?? Boolean(input.dates.system?.mode === "strict"),
  });
  const moved = Math.round((Date.parse(multiPlan.dates.anchorDepart) - Date.parse(input.dates.anchorDepart)) / 86400000);
  const initialLegs = moved ? shiftTripRoute({ flightLegs: input.flightLegs }, moved).flightLegs : input.flightLegs;
  const itinerary = buildCityItinerary({ stops, legs: initialLegs, start: multiPlan.dates.anchorDepart, end: multiPlan.dates.anchorReturn });
  if (itinerary.length < 2) return runSingleCitySearch(planInput, options);
  const back = returnsHome(input.flightLegs, homeCity);
  const legs = homeCity ? legsForStops(itinerary, homeCity, back) : initialLegs || [];
  const start = itinerary[0]!.checkIn;
  const end = itinerary[itinerary.length - 1]!.checkOut;
  const nights = itinerary.reduce((n, s) => n + s.nights, 0);
  const anchorId = input.dates.matrix.find((d) => d.isAnchor)?.id || "anchor";
  const window = (depart: string, ret: string, n: number) => ({
    anchorDepart: depart,
    anchorReturn: ret,
    flexibilityDays: 0,
    allowShorterOrLongerStay: false,
    matrix: [{ id: anchorId, depart, return: ret, offsetDays: 0, nights: n, isAnchor: true }],
  });

  const places = await Promise.all(itinerary.map((s) => resolveLocation(s.city, "flight_destination")));
  // Flights: every leg of the route, searched on its own, for the trip dates and shifted options when flexible.
  const routeLegs = homeCity ? routeLegsOfPlan({ ...input, flightLegs: legs, cityStops: stops, cityItinerary: itinerary } as TripQueryPlan) : [];
  const multiDates = multiPlan.dates.system!;
  const shifts = options.dateOnly
    ? [0]
    : [0, ...multiDates.candidates.map((c) => c.offsetDays)].slice(0, 5);
  const multiRound = options.dateRound || createDateSearchRound(dateScope(input));
  const mcOrigins = [...new Set((options.origins?.length ? options.origins : (input as MultiCityPlan & { origins?: string[] }).origins || []).map((o) => String(o || "").trim()).filter(Boolean))].slice(0, 4);
  const legFlightsPromise = routeLegs.length >= 2 && !options.skipFlights
    ? (mcOrigins.length > 1
        ? Promise.all(
            mcOrigins.map(async (hub) => {
              // Hubs apply to the first leg (out from each departure city) and the last leg (home to each departure city).
              const hubLegs = routeLegs.map((leg, i) => ({
                ...leg,
                ...(i === 0 ? { origin: hub } : {}),
                ...(i === routeLegs.length - 1 && cityName(leg.destination).toLowerCase() === homeCity.toLowerCase() ? { destination: hub } : {}),
              }));
              const res = await searchMultiCityLegFlights({ plan: multiPlan, legs: hubLegs, shifts, hideTestInventory: options.hideTestInventory, round: multiRound }).catch((err) => {
                console.error("[travis/multi-city/flights]", hub, err);
                return null;
              });
              if (!res) return null;
              const lastIndex = routeLegs.length - 1;
              const returnsToHub = cityName(routeLegs[lastIndex]!.destination).toLowerCase() === homeCity.toLowerCase();
              const items = res.items
                .filter((item) => {
                  if (item.metadata.oneTicket) return true;
                  const tag = item.metadata.flightLeg as { index?: number } | undefined;
                  return tag?.index === 0 || (returnsToHub && tag?.index === lastIndex);
                })
                .map((item) => {
                  const ui = (item.metadata.ui || {}) as Record<string, unknown>;
                  const metadata: Record<string, unknown> = { ...item.metadata, departureHub: hub, ui: { ...ui, departureHub: hub } };
                  return { ...item, metadata };
                });
              return { ...res, items };
            }),
          ).then((all) => {
            const found = all.filter((r): r is NonNullable<typeof r> => Boolean(r));
            if (!found.length) return null;
            const base = found[0]!;
            // Middle legs are the same for every hub: keep one copy.
            const items = found.flatMap((r, ri) =>
              r.items.filter((item) => {
                if (ri === 0 || item.metadata.departureHub === undefined) return true;
                const tag = item.metadata.flightLeg as { index?: number; date?: string } | undefined;
                const isEnd = item.metadata.oneTicket || tag?.index === 0 || tag?.index === routeLegs.length - 1;
                if (isEnd) return true;
                return false;
              }),
            );
            (input as MultiCityPlan & { origins?: string[] }).origins = mcOrigins;
            return { ...base, items, status: found.flatMap((r) => r.status) };
          })
        : searchMultiCityLegFlights({ plan: multiPlan, legs: routeLegs, shifts, hideTestInventory: options.hideTestInventory, round: multiRound }).catch((err) => {
            console.error("[travis/multi-city/flights]", err);
            return null;
          }))
    : Promise.resolve(null);
  // Stagger multi-city searches (max 2 cities at a time) so the shared Nuitee limiter does not drop hotels.
  const results = await mapPoolOrch(itinerary.map((stop, i) => ({ stop, i })), 2, async ({ stop, i }) => {
    const sub: MultiCityPlan = {
      ...structuredClone(input),
      destination: places[i]!,
      dates: window(stop.checkIn, stop.checkOut, stop.nights),
      stays: stop.area
        ? { ...input.stays, neighborhoods: [stop.area], anchors: [], boundingBox: null }
        : i === 0 ? input.stays : { ...input.stays, neighborhoods: [], anchors: [], boundingBox: null },
      activities: i === 0 ? input.activities : { ...input.activities, userRecommendations: [] },
      flightType: input.flightType,
      flightLegs: legs,
      cityStops: stops,
    };
    return runSingleCitySearch(sub, {
      ...options,
      dateOnly: true,
      userRecommendations: i === 0 ? options.userRecommendations : [],
      skipFlights: true,
    }).catch((err) => {
      if (i === 0) throw err;
      console.error("[travis/multi-city]", stop.city, err);
      return null;
    });
  });

  const first = results[0]!;
  const legFlights = await legFlightsPromise;
  const cities = results.flatMap((r, i) => r ? [{
    ...itinerary[i]!,
    plan: r.plan,
    stays: r.recommendations.stays,
    places: r.recommendations.places,
    friendPicks: r.recommendations.friendPicks,
  }] : []);
  const staySum = results.reduce((n, r) => n + (r?.recommendations.perPerson.cheapestStay || 0), 0);
  const flight = first.recommendations.perPerson.cheapestFlight;
  const plan: MultiCityPlan = {
    ...first.plan,
    dates: {
      ...window(start, end, nights),
      flexibilityDays: input.dates.flexibilityDays,
      system: options.dateOnly ? input.dates.system : multiDates,
    },
    flightType: input.flightType,
    flightLegs: legs,
    cityStops: stops,
    cityItinerary: itinerary,
  };
  return {
    ...first,
    plan,
    recommendations: {
      ...first.recommendations,
      ...(legFlights ? { legFlights: legFlights.items, flightLegsSearched: legFlights.legs, flightDateShifts: legFlights.shifts } : {}),
      cities,
      flightSearchStatus: summarizeFlightSearch(
        (legFlights?.status || []).map((s) => ({
          provider: "duffel",
          status: s.error ? "error" : s.offers ? "ok" : "empty",
          error: s.error || undefined,
        })),
        legFlights?.items.length || 0,
        { skipped: options.skipFlights },
      ),
      perPerson: {
        cheapestFlight: flight,
        cheapestStay: staySum || null,
        tripEstimate: flight != null || staySum ? (flight || 0) + staySum : null,
      },
    },
    providerStatus: [
      ...results.flatMap((r) => r?.providerStatus || []),
      ...(legFlights?.status.map((s) => ({
        status: (s.error ? "error" : "ok") as ProviderUnitStatus,
        provider: "duffel",
        datePairId: `leg${s.leg}-shift${s.shift}`,
        results: s.offers,
        fetchedAt: new Date().toISOString(),
        ...(s.error ? { error: s.error } : {}),
      })) ?? []),
    ],
  };
}


const STAY_VIBE_WORDS = /\b(?:romantic|beachfront|beach front|boutique|rooftop|luxury|design|adults?[- ]only|spa|wellness|villa|resort|charming|stylish|trendy|quiet|secluded|historic|heritage|eco|glamping|hostel|apartment|aparthotel|family[- ]friendly|business|nightlife|party|infinity pool|oceanfront|ocean view|sea view|lake ?front|ski[- ]in|cabin|riad|ryokan|all[- ]inclusive|honeymoon)\b/i;

/** Vibe or style text for Nuitee aiSearch, or null when the traveler gave no stay vibe. */
export function stayVibeQuery(plan: TripQueryPlan, groupStays?: string): string | null {
  const parts = [...(plan.vibe || []).map((v) => String(v).replace(/_/g, " ").trim()), ...(groupStays ? [groupStays] : [])]
    .filter((v) => v && STAY_VIBE_WORDS.test(v));
  const unique = [...new Set(parts.map((p) => p.toLowerCase()))];
  if (!unique.length) return null;
  const city = plan.destination.label || plan.destination.raw;
  return (unique.slice(0, 3).join(", ") + " hotel in " + city).slice(0, 160);
}

async function runSingleCitySearch(
  planInput: TripQueryPlan,
  options: OrchestratorOptions & {
    groupProfile?: TripGroupProfile;
    skipFlights?: boolean;
    skipStays?: boolean;
    skipActivities?: boolean;
    origins?: string[];
    flightWindow?: TripQueryPlan["dates"];
    hideTestInventory?: boolean;
    userRecommendations?: string[];
    /**
     * When true (authenticated create only), browse curation sources.
     * Pre-login must keep this false so intake never spends browse calls.
     */
    enableCurationBrowse?: boolean;
  } = {},
): Promise<OrchestratorResult> {
  const plan = await resolvePlanPlaces(planInput);
  applyTripDates(plan, options);
  const dateRound = options.dateRound || createDateSearchRound(dateScope(plan));
  const providerStatus: ProviderUnitResult<unknown>[] = [];
  const flightsByDate: Record<string, NormalizedFlightOffer[]> = {};
  const staysByDate: Record<string, NormalizedStayOption[]> = {};
  const stayOptionsByDate: Record<string, StayOption[]> = {};
  const flightTotals: Record<string, number | null> = {};
  const stayTotals: Record<string, number | null> = {};
  const enableBrowse = Boolean(options.enableCurationBrowse);

  const cityLabel = plan.destination.label || plan.destination.raw;
  const countryCode = plan.destination.countryCode ?? undefined;
  const groupHints = groupSearchHints(options.groupProfile);
  const browseProfile: BrowseProfileHints = {
    ...(groupHints ? { groupHints } : {}),
    vibe: plan.vibe || [],
    interests: plan.activities?.interests || [],
    neighborhoods: plan.stays?.neighborhoods || [],
    spendingStyle:
      typeof plan.budget?.ceiling === "number" && plan.budget.ceiling >= 400
        ? "luxury_only"
        : typeof plan.budget?.ceiling === "number" && plan.budget.ceiling <= 120
          ? "budget_af"
          : undefined,
    occasion: groupHints?.occasion || (plan.vibe || []).find((v) =>
      /wedding|birthday|bachelor|honeymoon|anniversary/i.test(v),
    ),
    rooming:
      (plan.party.couples || 0) > 0
        ? "couples"
        : (plan.party.shared || 0) > 0
          ? "shared rooms"
          : (plan.party.solos || 0) > 0
            ? "solos"
            : undefined,
  };

  // Start browse as early as possible (post-login only); overlaps flights/stays.
  const browsePromise = enableBrowse && !options.skipActivities
    ? settledUnit("curation_browse", undefined, async () => {
        const archetype = inferArchetypeFromPlan(plan);
        const dietary = inferDietsFromPlan(plan);
        return browseCurationForTrip({
          destination: cityLabel,
          country: countryCode,
          archetype,
          dietary,
          profile: browseProfile,
        });
      })
    : Promise.resolve({
        status: "skipped" as const,
        provider: "curation_browse",
        results: null as CurationBrowseResult | null,
        fetchedAt: new Date().toISOString(),
        error: "disabled before login",
      } satisfies ProviderUnitResult<CurationBrowseResult | null>);

  let originIata = plan.origin.duffel?.iataCode;
  const destIata = plan.destination.duffel?.iataCode;
  // A group may include someone already at the destination and others flying in.
  if (!options.skipFlights && originIata && destIata && originIata.toUpperCase() === destIata.toUpperCase()) {
    const otherOrigins = options.origins?.length ? options.origins : ((plan as TripQueryPlan & { origins?: string[] }).origins || []);
    for (const name of otherOrigins.slice(0, 4)) {
      if (sameCityName(name, plan.origin.raw) || sameCityName(name, plan.origin.label)) continue;
      const resolved = await resolveLocation(name, "flight_origin").catch(() => null);
      if (resolved?.duffel?.iataCode && resolved.duffel.iataCode.toUpperCase() !== destIata.toUpperCase()) {
        plan.origin = resolved;
        originIata = resolved.duffel.iataCode;
        break;
      }
    }
  }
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
  // Nearby-airport destinations: try one neighboring commercial airport only if the first has no offers.
  const nearbyDestination = plan.destination.duffel?.nearby;
  if (destIata && nearbyDestination?.alternatives?.length) {
    const extra = nearbyDestination.alternatives.find((code) => !destCandidates.includes(code));
    if (extra && destCandidates.length < 2) destCandidates.push(extra);
  }
  let usedFlightDestination: string | null = destIata ?? null;
  let hiddenTestFlights = 0;

  const flightPlan = options.flightWindow ? { ...plan, dates: options.flightWindow } : plan;
  let flightResults = await mapPool(
    (options.skipFlights ? [] : flightPlan.dates.matrix.slice(0, 5)),
    5,
    (pair) =>
      settledUnit("duffel", pair.id, async () => {
        if (!isDuffelConfigured()) {
          throw new Error("Flight search is not configured");
        }
        if (!originIata || destCandidates.length === 0) {
          const missing = [
            !originIata ? plan.origin.raw || plan.origin.label || "the departure city" : null,
            !destCandidates.length ? plan.destination.raw || plan.destination.label || "the destination" : null,
          ].filter(Boolean).join(" or ");
          throw new Error("Could not find an airport for " + missing);
        }
        let best: NormalizedFlightOffer[] = [];
        let bestDestination: string | null = null;
        const differentDestinations = destCandidates.filter(
          (destination) => destination.toUpperCase() !== originIata!.trim().toUpperCase(),
        );
        if (!differentDestinations.length) throw new Error(SAME_AIRPORT_ERROR);
        for (const destination of differentDestinations) {
          if (destination !== differentDestinations[0] && dateRound.flightCalls >= 5) break;
          const flightInput = {
            slices: await buildFlightSlices({
              plan: flightPlan,
              originIata,
              destination,
              depart: pair.depart,
              ret: pair.return,
            }),
            passengers,
            cabinClass: plan.flights.cabinClass,
            maxConnections: plan.flights.maxConnections ?? undefined,
          };
          const offers = await searchDatePair(dateRound, "flights", pair, flightInput, () => searchFlights(flightInput));
          const filtered = options.hideTestInventory
            ? offers.filter((o) => !o.isTestInventory)
            : offers;
          hiddenTestFlights += offers.length - filtered.length;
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
        return best.map((o) => ({ ...o, departureHub: plan.origin.label || plan.origin.raw }));
      }),
  );

  // Different departure cities: search each other hub to the same destination and dates, in parallel (max 4 hubs).
  const planOrigins = (plan as TripQueryPlan & { origins?: string[] }).origins;
  const hubNames = [...new Set((options.origins?.length ? options.origins : planOrigins || []).map((o) => String(o || "").trim()).filter(Boolean))].slice(0, 4);
  if (!options.skipFlights && hubNames.length > 1 && destCandidates.length > 0 && isDuffelConfigured()) {
    const primaryName = (plan.origin.label || plan.origin.raw || "").trim().toLowerCase();
    const otherHubs = hubNames.filter((h) => h.toLowerCase() !== primaryName && h.toLowerCase() !== (plan.origin.raw || "").trim().toLowerCase());
    const resolvedHubs = await Promise.all(otherHubs.map(async (name) => ({ name, iata: (await resolveLocation(name, "flight_origin").catch(() => null))?.duffel?.iataCode ?? null })));
    const seenIata = new Set([originIata].filter(Boolean));
    const hubs = resolvedHubs.filter((h) => h.iata && !seenIata.has(h.iata) && seenIata.add(h.iata));
    const hubPairs = flightPlan.dates.matrix.flatMap((pair) => hubs.map((hub) => ({ hub, pair })));
    const hubResults = await mapPool(
      hubPairs.slice(0, Math.max(0, 5 - dateRound.flightCalls)),
      5,
      ({ hub, pair }) =>
          settledUnit("duffel", pair.id, async () => {
            const hubInput = {
              slices: await buildFlightSlices({
                plan: flightPlan,
                originIata: hub.iata!,
                destination: destCandidates.find((d) => d.toUpperCase() !== hub.iata!.toUpperCase()) ?? destCandidates[0]!,
                depart: pair.depart,
                ret: pair.return,
              }),
              passengers,
              cabinClass: plan.flights.cabinClass,
              maxConnections: plan.flights.maxConnections ?? undefined,
            };
            const offers = await searchDatePair(dateRound, "flights", pair, hubInput, () => searchFlights(hubInput));
            const filtered = options.hideTestInventory ? offers.filter((o) => !o.isTestInventory) : offers;
            return filtered.map((o) => ({ ...o, departureHub: hub.name }));
          }),
    );
    flightResults = [...flightResults, ...hubResults];
    (plan as TripQueryPlan & { origins?: string[] }).origins = hubNames;
  }

  // placeId alone returns live stays; sending lat/lng with placeId makes Nuitee
  // return 0 results. Only fall back to coords when placeId is absent.
  const stayCoords =
    placeId
      ? { latitude: undefined, longitude: undefined }
      : {
          latitude: plan.destination.nuitee?.latitude ?? undefined,
          longitude: plan.destination.nuitee?.longitude ?? undefined,
        };

  const dateFlightOffers: Record<string, NormalizedFlightOffer[]> = {};
  for (const unit of flightResults) {
    if (unit.datePairId && unit.status === "ok") {
      dateFlightOffers[unit.datePairId] = [...(dateFlightOffers[unit.datePairId] || []), ...(unit.results as NormalizedFlightOffer[])];
    }
  }
  const stayDatePairs = selectStayDatePairs(
    plan.dates.matrix,
    Object.fromEntries(Object.entries(dateFlightOffers).map(([id, offers]) => [id, cheapestOfferPrice(offers)])),
  );
  const stayResults = options.skipStays ? [] : await mapPool(
    stayDatePairs,
    NUITEE_DATE_CONCURRENCY,
    (pair) =>
      settledUnit(
        isNuiteeConfigured() || isTravalaConfigured() ? "stays" : "nuitee",
        pair.id,
        async () => {
          if (!isNuiteeConfigured() && !isTravalaConfigured()) {
            throw new Error("No stay providers configured");
          }
          const stayInput = {
            checkin: pair.depart,
            checkout: pair.return,
            currency: plan.currency,
            guestNationality: currentPrefetchContext()?.stayGuestNationality ?? inferGuestNationality({
              origin: plan.origin.raw,
              currency: plan.currency,
            }),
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
            limit: 200,
            ...(plan.stays.refundablePreference === "required" ? { refundableRatesOnly: true } : {}),
            roomMapping: true,
            providers: [
              ...(isNuiteeConfigured() ? (["nuitee"] as const) : []),
              ...(isTravalaConfigured() ? (["travala"] as const) : []),
            ],
          } satisfies Parameters<typeof searchAllStays>[0];
          const aggregated = await searchDatePair(
            dateRound,
            "stays",
            pair,
            stayInput,
            async () => (await searchAllStays(stayInput)).stays,
          );
          return aggregated;
        },
      ),
  );

  const pinUnit = settledUnit("nuitee:min-rates", plan.dates.matrix[0]?.id, async () => {
    if (currentPrefetchContext()?.mode === "prefetch") throw new Error("Map pins run when the trip is built");
    if (options.skipStays) throw new Error("Stays skipped by the traveler");
    if (options.dateOnly) throw new Error("Map pins run when the trip is built");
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
      guestNationality: currentPrefetchContext()?.stayGuestNationality ?? inferGuestNationality({
        origin: plan.origin.raw,
        currency: plan.currency,
      }),
    });
  });

  const friendRecNames = collectUserRecommendationsFromPlan(
    plan,
    options.userRecommendations,
  );

  const placesUnit = settledUnit("google_places", undefined, async () => {
    if (options.skipActivities) throw new Error("Activities skipped by the traveler");
    if (!isGoogleMapsConfigured()) {
      throw new Error("Google Maps not configured");
    }
    const foodQueries = buildPlacesSearchQueries(plan);
    const activityQueries = buildActivitySearchQueries(plan);
    const city = plan.destination.label || plan.destination.raw || "destination";
    // Keep food + activities both populated from Places queries.
    // Do not attach Michelin / guide brand cues without a real browse citation.
    const selected: CuratedQuery[] = [
      foodQueries[0] || {
        q: `${city} restaurants`,
        tag: "iconic" as const,
        editorialCue: "dining shortlist",
      },
      foodQueries[1],
      activityQueries[0],
      activityQueries[1],
    ].filter((q): q is CuratedQuery => Boolean(q));
    if (groupHints?.food) {
      selected[1] = { q: `${city} ${groupHints.food}`, tag: "insider", editorialCue: "dining shortlist" };
    }
    if (groupHints?.activities) {
      const personalized: CuratedQuery = { q: `${city} ${groupHints.activities}`, tag: "insider", editorialCue: "trip interest" };
      if (selected.length >= 4) selected[3] = personalized;
      else selected.push(personalized);
    }
    const personalSearches = new Map<CuratedQuery, GroupPlaceSearch>();
    const extraSearches = new Set<CuratedQuery>();
    for (const search of selectGroupSearches(groupHints)) {
      const q = city + " " + search.query;
      let query = selected.find((existing) => existing && existing.q.toLowerCase() === q.toLowerCase());
      if (!query) {
        query = {
          q,
          tag: "insider",
          editorialCue: search.category === "food" ? "dining shortlist" : "trip interest",
        };
        selected.push(query);
        extraSearches.add(query);
      }
      personalSearches.set(query, search);
    }
    const batches = await Promise.all(
      selected.map(async (query) => {
        const personal = personalSearches.get(query);
        const request = searchPlaces({ q: query.q });
        // One extra personalized search failing should not erase the rest of the trip.
        const places = extraSearches.has(query) ? await request.catch(() => []) : await request;
        return (personal ? places.slice(0, 4) : places).map((p) => ({ place: p, query }));
      }),
    );
    const personalizedById = new Map<string, GroupPlaceSearch>();
    for (const batch of batches) {
      for (const row of batch) {
        const personal = personalSearches.get(row.query);
        const id = row.place.placeId || row.place.name;
        if (personal && id && !personalizedById.has(id)) personalizedById.set(id, personal);
      }
    }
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
      const personal = personalizedById.get(p.placeId || p.name);
      const cue = query.editorialCue || "dining shortlist";
      const links = getDiningBookingLinks(p.name, cityLabel, countryCode);
      const primaryLink = links[0];
      const handoff = buildCuratedPickHandoff({
        name: p.name,
        city: cityLabel,
        country: countryCode,
        bookableInEngine: false,
        source: "engine",
        discoveryTier: tag === "iconic" ? "iconic" : "insider",
        preferChannel: primaryLink?.channel,
      });
      const discoveryTier: "iconic" | "insider" =
        tag === "iconic" ? "iconic" : "insider";
      return {
        ...p,
        ...(personal ? {
          matchedInterest: personal.interest,
          exploreCategory: personal.category === "food" ? "food" as const : "activity" as const,
        } : {}),
        discoveryTag: tag,
        editorialCue: cue,
        curatedFromBrowse: false,
        source: "engine" as const,
        discoveryTier,
        bookingChannel: handoff.bookingChannel,
        bookingUrl: handoff.bookingUrl,
        bookableInEngine: false,
        handoff,
      };
    }) as CuratedPlacePin[];
  });

  const friendUnit = settledUnit("friend_recommendations", undefined, async () => {
    if (options.skipActivities) throw new Error("Activities skipped by the traveler");
    return resolveFriendRecommendations({
      recommendations: friendRecNames,
      destination: cityLabel,
      country: countryCode,
      interests: plan.activities?.interests || [],
    });
  });

  const interestUnit = settledUnit("interest_places", undefined, async () => {
    if (options.skipActivities || currentPrefetchContext()?.mode === "prefetch") return [];
    return searchTripInterests({
      plan,
      destination: cityLabel,
      country: countryCode,
      extra: friendRecNames.filter((n) => isGenericInterest(n, { destination: cityLabel, interests: plan.activities?.interests || [] })),
      latitude: plan.destination.nuitee?.latitude,
      longitude: plan.destination.nuitee?.longitude,
    });
  });

  const [pinResult, placesResult, friendResult, browseResult, interestResult] = await Promise.all([
    pinUnit,
    placesUnit,
    friendUnit,
    browsePromise,
    interestUnit,
  ]);

  for (const unit of flightResults) {
    providerStatus.push(unit);
    if (unit.datePairId && unit.status === "ok") {
      const offers = unit.results as NormalizedFlightOffer[];
      const prior = flightsByDate[unit.datePairId] || [];
      const seenIds = new Set(prior.map((o) => o.id));
      flightsByDate[unit.datePairId] = [...prior, ...offers.filter((o) => !seenIds.has(o.id))];
      const prices = flightsByDate[unit.datePairId]!.map((o) => Number(o.totalAmount)).filter(Number.isFinite);
      flightTotals[unit.datePairId] = prices.length ? Math.min(...prices) : null;
    } else if (unit.datePairId && !flightsByDate[unit.datePairId]) {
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

  // Vibe or style stays: one extra Nuitee aiSearch scoped by city or country, merged and deduped.
  const vibeQuery = options.skipStays ? null : stayVibeQuery(plan, groupHints?.stays);
  const vibeAnchor = plan.dates.matrix.find((p) => p.isAnchor) ?? plan.dates.matrix[0];
  const vibeCity = plan.destination.label || plan.destination.raw;
  if (vibeQuery && vibeAnchor && isNuiteeConfigured() && (vibeCity || plan.destination.countryCode)) {
    const vibeUnit = await settledUnit("nuitee:ai-search", vibeAnchor.id, async () =>
      searchStays({
        checkin: vibeAnchor.depart,
        checkout: vibeAnchor.return,
        currency: plan.currency,
        guestNationality: currentPrefetchContext()?.stayGuestNationality ?? inferGuestNationality({
          origin: plan.origin.raw,
          currency: plan.currency,
        }),
        occupancies: plan.party.rooms.map((r) => ({
          adults: r.adults,
          children: r.children,
        })),
        aiSearch: vibeQuery,
        ...(vibeCity ? { cityName: vibeCity } : {}),
        ...(plan.destination.countryCode ? { countryCode: plan.destination.countryCode } : {}),
        limit: 50,
        ...(plan.stays.refundablePreference === "required" ? { refundableRatesOnly: true } : {}),
      }),
    );
    providerStatus.push(vibeUnit);
    if (vibeUnit.status === "ok") {
      let vibeStays = (vibeUnit.results as NormalizedStayOption[]).map(nuiteeToStayOption);
      if (plan.stays.refundablePreference === "required") {
        vibeStays = vibeStays.filter((st) => st.rates.some((r) => r.cancellationPolicies.refundableTag === "RFN"));
      }
      if (typeof plan.stays.minStars === "number") {
        vibeStays = vibeStays.filter((st) => (st.starRating ?? 0) >= (plan.stays.minStars ?? 0));
      }
      const existingOptions = stayOptionsByDate[vibeAnchor.id] || [];
      const seenHotels = new Set(existingOptions.map((st) => st.hotelId));
      const added = vibeStays.filter((st) => st.hotelId && !seenHotels.has(st.hotelId));
      if (added.length) {
        stayOptionsByDate[vibeAnchor.id] = [...existingOptions, ...added];
        const existingStays = staysByDate[vibeAnchor.id] || [];
        const seenNorm = new Set(existingStays.map((st) => st.hotelId));
        staysByDate[vibeAnchor.id] = [...existingStays, ...added.map(stayOptionToNormalized).filter((st) => !seenNorm.has(st.hotelId))];
      }
    }
  }

  // Never ship page text via providerStatus; sanitize browse payload.
  const browsePayloadRaw =
    browseResult.status === "ok"
      ? (browseResult.results as CurationBrowseResult)
      : null;
  const browsePayload = browsePayloadRaw
    ? sanitizeBrowseResult(browsePayloadRaw)
    : null;
  const browseStatusUnit: ProviderUnitResult<unknown> = {
    ...browseResult,
    results: browsePayload
      ? {
          destination: browsePayload.destination,
          placesFound: browsePayload.places.length,
          latencyMs: browsePayload.latencyMs,
          costMicrocents: browsePayload.costMicrocents,
          cached: browsePayload.cached,
          notes: browsePayload.notes,
          attempts: browsePayload.attempts.map((a) => ({
            sourceId: a.sourceId,
            sourceName: a.sourceName,
            slot: a.slot,
            attemptedUrls: a.attemptedUrls,
            placesFound: a.placesFound,
            note: a.note,
            pages: a.pages.map((p) => ({
              url: p.url,
              finalUrl: p.finalUrl,
              status: p.status,
              httpStatus: p.httpStatus,
              via: p.via,
              error: p.error,
              latencyMs: p.latencyMs,
            })),
          })),
        }
      : browseResult.results,
  };
  providerStatus.push(pinResult, placesResult, friendResult, browseStatusUnit);

  const stayCitations = curatedStayCitations(browsePayload?.places || []);
  const browsedStayNames = stayCitations.map((s) => s.name);

  // Map curated stay names onto Nuitee hotelIds and pull priced inventory.
  let curatedStayMatches: CuratedStayHotelMatch[] = [];
  if (enableBrowse && !options.skipStays && !options.dateOnly && browsedStayNames.length && isNuiteeConfigured()) {
    curatedStayMatches = await matchCuratedStayHotelIds({
      stayNames: browsedStayNames,
      stayCitations,
      placeId,
      cityName: plan.destination.raw,
      countryCode: plan.destination.countryCode,
      latitude: stayCoords.latitude,
      longitude: stayCoords.longitude,
    });
    const curatedHotelIds = curatedStayMatches.map((m) => m.hotelId);
    if (curatedHotelIds.length && plan.dates.matrix[0]) {
      const curatedStayUnit = await settledUnit(
        "nuitee:curated-hotels",
        plan.dates.matrix.find((p) => p.isAnchor)?.id ?? plan.dates.matrix[0]?.id,
        async () => {
          const byDate: Record<string, NormalizedStayOption[]> = {};
          await mapPool(stayDatePairs.slice(0, 1), 2, async (pair) => {
            const stays = await searchStays({
              checkin: pair.depart,
              checkout: pair.return,
              currency: plan.currency,
              occupancies: plan.party.rooms.map((r) => ({
                adults: r.adults,
                children: r.children,
              })),
              hotelIds: curatedHotelIds,
              limit: curatedHotelIds.length,
            });
            byDate[pair.id] = stays;
          });
          return byDate;
        },
      );
      providerStatus.push(curatedStayUnit);
      if (curatedStayUnit.status === "ok") {
        const byDate = curatedStayUnit.results as Record<
          string,
          NormalizedStayOption[]
        >;
        for (const [dateId, curatedStays] of Object.entries(byDate)) {
          const existing = staysByDate[dateId] || [];
          const seen = new Set(existing.map((s) => s.hotelId));
          const merged = [...existing];
          for (const stay of curatedStays) {
            if (!stay.hotelId || seen.has(stay.hotelId)) continue;
            seen.add(stay.hotelId);
            merged.push(stay);
          }
          staysByDate[dateId] = merged;
          const prices = merged
            .flatMap((s) => s.rates.map((r) => r.totalAmount))
            .filter((n): n is number => typeof n === "number");
          stayTotals[dateId] = prices.length ? Math.min(...prices) : stayTotals[dateId] ?? null;
        }
      }
    }
  }

  const anchorId = plan.dates.matrix.find((p) => p.isAnchor)?.id ?? plan.dates.matrix[0]?.id;
  const anchorFlights = (anchorId && flightsByDate[anchorId]) || [];
  const anchorStays = (anchorId && staysByDate[anchorId]) || [];

  const flightBuckets = rankFlightOffers(anchorFlights, {
    hideTestInventory: options.hideTestInventory,
    maxConnections: plan.flights.maxConnections,
  });
  const stayRankContext = currentPrefetchContext()?.mode === "prefetch"
    ? buildStayRankContext(plan)
    : await enrichStayRankContext(
    {
      ...buildStayRankContext(plan),
      curatedStayNames: browsedStayNames,
      curatedStays: stayCitations.map((s) => ({
        name: s.name,
        sourceName: s.sourceName,
        sourceUrl: s.sourceUrl,
      })),
    },
    plan,
    anchorStays,
  );
  if (groupHints && !stayRankContext.stayStrategy) {
    if (groupHints.occasion === "honeymoon" || groupHints.occasion === "anniversary") stayRankContext.stayStrategy = "quiet boutique suite";
    else if (groupHints.stays?.startsWith("family")) stayRankContext.stayStrategy = "family connecting rooms";
  }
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

  const enginePlaces: CuratedPlacePin[] =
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

  let browsedPlaces: CuratedPlacePin[] = [];
  if (browsePayload?.places.length) {
    try {
      browsedPlaces = await resolveBrowsedPlaces({
        places: browsePayload.places,
        destination: cityLabel,
        country: countryCode,
        profile: browseProfile,
      });
    } catch {
      browsedPlaces = [];
    }
  }

  // Prefer friend picks, then picks for these travelers, then browsed citations and engine Places.
  const seenPlaceKeys = new Set<string>();
  const places: CuratedPlacePin[] = [];
  const interestPlaces: CuratedPlacePin[] = (interestResult.status === "ok" ? interestResult.results : [])
    .filter((p): p is Awaited<ReturnType<typeof searchTripInterests>>[number] => Boolean(p))
    .map((p) => ({
      placeId: p.placeId,
      name: p.name,
      address: p.address,
      lat: p.lat,
      lng: p.lng,
      rating: p.rating,
      types: p.types,
      ...(p.photo ? { photo: p.photo } : {}),
      source: p.source,
      matchedInterest: p.matchedInterest,
      exploreCategory: p.exploreCategory,
      editorialCue: "",
      curatedFromBrowse: false,
      bookableInEngine: false,
      ...(p.handoff?.mapsUrl ? {
        handoff: {
          name: p.name,
          city: cityLabel,
          country: countryCode,
          bookableInEngine: false,
          bookingChannel: "walk_in" as BookingChannel,
          bookingUrl: "",
          mapsUrl: p.handoff.mapsUrl,
          source: "engine" as const,
        },
      } : {}),
    }));
  const interestByName = new Set(interestPlaces.map((p) => p.name.toLowerCase()));

  // Rotate between interests so one traveler's interest does not fill the top of the list.
  const lanes = new Map<string, CuratedPlacePin[]>();
  for (const pin of [...interestPlaces, ...enginePlaces]) {
    if (!pin.matchedInterest) continue;
    const lane = lanes.get(pin.matchedInterest) || [];
    lane.push(pin);
    lanes.set(pin.matchedInterest, lane);
  }
  const mixedPersonalized: CuratedPlacePin[] = [];
  for (let i = 0; i < 4; i++) {
    for (const lane of lanes.values()) if (lane[i]) mixedPersonalized.push(lane[i]!);
  }
  // Keep a browsed citation when the same personalized place was found there too.
  const browsedByKey = new Map(browsedPlaces.map((p) => [(p.placeId || p.name || "").toLowerCase(), p] as const));
  const firstPersonalized = mixedPersonalized.map((p) => {
    const browsed = browsedByKey.get((p.placeId || p.name || "").toLowerCase());
    return browsed ? { ...browsed, exploreCategory: p.exploreCategory, matchedInterest: p.matchedInterest } : p;
  });
  for (const pin of [...friendPicks, ...firstPersonalized, ...interestPlaces, ...browsedPlaces, ...enginePlaces]) {
    const key = (pin.placeId || pin.name || "").toLowerCase();
    if (!key || seenPlaceKeys.has(key)) continue;
    const sameName = (pin.name || "").toLowerCase();
    if (!friendPicks.includes(pin) && interestByName.has(sameName) && places.some((p) => (p.name || "").toLowerCase() === sameName)) continue;
    seenPlaceKeys.add(key);
    if (!friendPicks.includes(pin) && groupHints && matchesDealbreaker(pin, groupHints.dealbreakers)) continue;
    places.push(pin);
  }

  // Matched curated stays: surface real source name/URL on lodging cards.
  const matchedStayKeys = new Set(
    curatedStayMatches.map((m) => m.stayName.toLowerCase()),
  );
  for (const match of curatedStayMatches) {
    if (!match.sourceUrl) continue;
    const key = `stay:${match.hotelId}`.toLowerCase();
    if (seenPlaceKeys.has(key)) continue;
    const priced = anchorStays.find((s) => s.hotelId === match.hotelId);
    if (!priced || typeof priced.latitude !== "number" || typeof priced.longitude !== "number") {
      continue;
    }
    seenPlaceKeys.add(key);
    places.push({
      placeId: `stay:${match.hotelId}`,
      name: priced.name ?? match.nuiteeName ?? match.stayName,
      address: priced.address,
      lat: priced.latitude,
      lng: priced.longitude,
      rating: priced.rating,
      types: ["lodging"],
      source: "editorial",
      discoveryTag: "insider",
      discoveryTier: "insider",
      editorialCue: match.sourceName,
      sourceUrl: match.sourceUrl,
      curatedFromBrowse: true,
      bookableInEngine: true,
      bookingChannel: "direct_travis",
      bookingUrl: "",
    });
  }

  // Unmatched curated hotels stay out of Explore food/activity cards.
  // Ranking still sees them via curatedStayNames; no coordinate-less lodging cards.

  const diningHandoffs = places
    .map((p) => p.handoff)
    .filter((h): h is CuratedPickHandoff => Boolean(h && h.bookingUrl)) ;

  const flightHubNote = flightHubFallbackNote(destIata, usedFlightDestination);
  for (const unit of flightResults) {
    if (unit.error && unit.error !== SAME_AIRPORT_ERROR) console.error("[travis/flights]", unit.datePairId, unit.status, unit.error);
  }
  const flightSearchStatus = summarizeFlightSearch(
    flightResults,
    Object.values(flightsByDate).reduce((n, offers) => n + offers.length, 0),
    { skipped: options.skipFlights, hiddenTestInventory: hiddenTestFlights },
  );

  const alternativeDateItems = options.dateOnly || currentPrefetchContext()?.mode === "prefetch"
    ? []
    : await Promise.all(plan.dates.matrix.filter((p) => !p.isAnchor).map(async (pair) => ({
        depart: pair.depart,
        ret: pair.return,
        items: (flightsByDate[pair.id]?.length || staysByDate[pair.id]?.length)
          ? await buildAlternativeDateItems({
              plan,
              pair,
              flights: flightsByDate[pair.id] || [],
              stays: staysByDate[pair.id] || [],
              hideTestInventory: options.hideTestInventory,
            })
          : [],
      })));

  return {
    plan,
    recommendations: {
      ...(alternativeDateItems.length ? {
        dateOptionFlights: alternativeDateItems.map((a) => ({
          depart: a.depart,
          ret: a.ret,
          items: a.items.filter((i) => i.category === "flight"),
        })),
        dateOptionStays: alternativeDateItems.flatMap((a) => a.items.filter((i) => i.category === "stay")),
      } : {}),
      flights: flightBuckets,
      stays: stayBuckets,
      places,
      friendPicks,
      diningHandoffs,
      flightHubNote,
      flightSearchStatus,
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
    browse: browseMetaFromResult(enableBrowse, browsePayload),
  };
}
