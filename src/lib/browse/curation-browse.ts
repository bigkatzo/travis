import { matchesDealbreaker, placeMatchesInterest, selectGroupSearches } from "@/lib/ai/trip-group";
/**
 * Browse ranked curation sources for a destination after login.
 * Bounded pages/time; Redis-cached; failures never block trip creation.
 */

import {
  getCurationSourcesForTrip,
  type CurationLookupInput,
  type RankedCurationSource,
} from "@/lib/ai/curation-sources";
import type { DietaryProfile, TripArchetype } from "@/lib/ai/taste-engine";
import { cacheGet, cacheSet, normalizeCacheKey } from "@/lib/cache/redis";
import {
  extractPlacesFromPage,
  extractPlacesFromSearch,
  mergeBrowsePlaces,
  rankBrowsePlacesForGroup,
} from "@/lib/browse/extract-places";
import { fetchPageWithFallback, searchWeb } from "@/lib/browse/research";
import {
  searchCurationPages,
  socialBrowseCapability,
} from "@/lib/browse/web-search";
import type {
  BrowseExtractedPlace,
  BrowsePageResult,
  BrowseSourceAttempt,
  CurationBrowseResult,
} from "@/lib/browse/types";

/** Cache successful browsed curation for a city/source mix ~3 days. */
export const CURATION_BROWSE_TTL_SECONDS = 3 * 24 * 3600;

/** Hard caps so browse stays cheap and fast. */
export const BROWSE_LIMITS = {
  /** Hotel + activity + two food (or profile fill). Keep small for latency. */
  maxSources: 4,
  maxPagesPerSource: 2,
  maxConcurrent: 4,
  /** Hard overall browse budget (search + fetch + extract). */
  wallClockMs: 12_000,
} as const;

const FOOD_PRIORITY = [
  "eater",
  "infatuation",
  "michelin",
  "guia_repsol",
  "tapas_magazine",
  "happycow",
] as const;

const HOTEL_PRIORITY = ["conde_nast_traveler", "monocle"] as const;

/** Condé Nast things-to-do prose extracts better than Lonely Planet nav shells. */
const ACTIVITY_PRIORITY = ["conde_nast_traveler", "lonely_planet", "timeout"] as const;

/** Synthetic hotel/activity guides when the ranked library omits them. */
function syntheticSource(
  id: "timeout" | "lonely_planet" | "conde_nast_traveler" | "monocle",
  destination: string,
): RankedCurationSource {
  const city = destination.split(",")[0]?.trim() || destination;
  if (id === "lonely_planet") {
    return {
      id: "lonely_planet",
      name: "Lonely Planet",
      url: "https://www.lonelyplanet.com",
      scope: "global",
      countries: [],
      cities: [city],
      categories: ["insider_gems"],
      archetypes: [],
      trustSignal: "Destination overview for sights and neighborhood context.",
      score: 8,
      matchReasons: ["activity guide slot"],
    };
  }
  if (id === "timeout") {
    return {
      id: "timeout",
      name: "Time Out",
      url: "https://www.timeout.com",
      scope: "global",
      countries: [],
      cities: [city],
      categories: ["insider_gems"],
      archetypes: [],
      trustSignal: "City things-to-do desk with local editors.",
      score: 8,
      matchReasons: ["activity guide slot"],
    };
  }
  if (id === "monocle") {
    return {
      id: "monocle",
      name: "Monocle",
      url: "https://monocle.com",
      scope: "global",
      countries: [],
      cities: [city],
      categories: ["design_hotels"],
      archetypes: [],
      trustSignal: "Design-forward city guides with hotel picks.",
      score: 8,
      matchReasons: ["hotel guide slot"],
    };
  }
  return {
    id: "conde_nast_traveler",
    name: "Condé Nast Traveler",
    url: "https://www.cntraveler.com",
    scope: "global",
    countries: [],
    cities: [city],
    categories: ["design_hotels"],
    archetypes: [],
    trustSignal: "Editor hotel and things-to-do galleries by city.",
    score: 9,
    matchReasons: ["hotel guide slot"],
  };
}

function browseCacheKey(input: {
  destination: string;
  country?: string;
  archetype?: string;
  dietary?: string[];
  profileKey?: string;
}): string {
  return normalizeCacheKey([
    "browse",
    "curation",
    "v7",
    input.destination,
    input.country,
    input.archetype,
    input.profileKey,
    ...(input.dietary || []).sort(),
  ]);
}

async function mapPool<T, R>(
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
  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, items.length)) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}

function isSocialSource(source: RankedCurationSource): boolean {
  return (
    source.id === "localized_social_tastemakers" ||
    source.categories.includes("social_tastemakers")
  );
}

/** Strip page text before cache / client / providerStatus. */
export function sanitizeBrowsePage(page: BrowsePageResult): BrowsePageResult {
  const { text: _text, ...rest } = page;
  return rest;
}

export function sanitizeBrowseResult(
  result: CurationBrowseResult,
): CurationBrowseResult {
  return {
    ...result,
    attempts: result.attempts.map((a) => ({
      ...a,
      pages: a.pages.map(sanitizeBrowsePage),
    })),
  };
}

function focusForSource(
  source: RankedCurationSource,
  slot: "hotel" | "activity" | "food" | "mixed",
): "hotels" | "food" | "activities" | "mixed" {
  if (slot === "hotel") return "hotels";
  if (slot === "activity") return "activities";
  if (slot === "food") return "food";
  if (source.categories.includes("design_hotels") && source.id !== "monocle") {
    return "hotels";
  }
  if (source.id === "timeout") return "activities";
  if (
    source.categories.some((c) =>
      /fine_dining|street_food|bars|coffee|vegan/.test(c),
    )
  ) {
    return "food";
  }
  return "mixed";
}

async function browseOneSource(input: {
  source: RankedCurationSource;
  destination: string;
  country?: string;
  deadlineAt: number;
  slot: "hotel" | "activity" | "food" | "mixed";
  profileHints: string[];
}): Promise<{
  attempt: BrowseSourceAttempt;
  places: BrowseExtractedPlace[];
  costMicrocents: number;
}> {
  const { source, destination, country, deadlineAt, slot, profileHints } = input;

  if (isSocialSource(source)) {
    const social = socialBrowseCapability();
    return {
      attempt: {
        sourceId: source.id,
        sourceName: source.name,
        slot,
        attemptedUrls: [],
        pages: [],
        placesFound: 0,
        socialCapable: false,
        note: social.note,
      },
      places: [],
      costMicrocents: 0,
    };
  }

  if (Date.now() > deadlineAt) {
    return {
      attempt: {
        sourceId: source.id,
        sourceName: source.name,
        slot,
        attemptedUrls: [],
        pages: [],
        placesFound: 0,
        socialCapable: true,
        note: "skipped: browse wall-clock budget exhausted",
      },
      places: [],
      costMicrocents: 0,
    };
  }

  const focus = focusForSource(source, slot);
  const search = await searchCurationPages({
    source,
    destination,
    maxResults: 3,
    focus,
    profileHints,
    country,
    deadlineAt,
  });
  const urls = search.hits
    .map((h) => h.url)
    .slice(0, BROWSE_LIMITS.maxPagesPerSource);

  let fetchCost = 0;
  const pages = await mapPool(urls, 2, async (url) => {
    if (Date.now() > deadlineAt) {
      return {
        url,
        status: "timeout" as const,
        via: "none" as const,
        latencyMs: 0,
        error: "browse budget exhausted",
      };
    }
    const fetched = await fetchPageWithFallback(url, { deadlineAt });
    fetchCost += fetched.costMicrocents;
    return fetched.page;
  });
  const okPages = pages.filter((p) => p.status === "ok");

  let costMicrocents = search.costMicrocents + fetchCost;
  const placeBatches: BrowseExtractedPlace[] = [];

  for (const page of okPages) {
    if (Date.now() > deadlineAt) break;
    const extracted = await extractPlacesFromPage({
      page,
      sourceId: source.id,
      sourceName: source.name,
      sourceCategories: source.categories,
      destination,
      useLlm: true,
      pageFocus: focus,
    });
    costMicrocents += extracted.costMicrocents;
    placeBatches.push(...extracted.places);
  }

  const places = mergeBrowsePlaces(placeBatches);
  return {
    attempt: {
      sourceId: source.id,
      sourceName: source.name,
      slot,
      attemptedUrls: urls,
      // Never keep page text on the attempt object that gets cached/returned.
      pages: pages.map(sanitizeBrowsePage),
      placesFound: places.length,
      socialCapable: true,
      note: search.error,
    },
    places,
    costMicrocents,
  };
}

export type BrowseProfileHints = {
  /** Generic terms derived from the private group profile; no names or backstory. */
  groupHints?: import("@/lib/ai/trip-group").GroupSearchHints;
  vibe?: string[];
  interests?: string[];
  neighborhoods?: string[];
  /** luxury_only | smart_saver | budget_af | mid */
  spendingStyle?: string;
  occasion?: string;
  /** e.g. couples / shared rooms summary */
  rooming?: string;
};

function profileHintsFrom(input: BrowseProfileHints | undefined): string[] {
  if (!input) return [];
  const out: string[] = [];
  if (input.spendingStyle === "luxury_only") out.push("luxury");
  if (input.spendingStyle === "budget_af" || input.spendingStyle === "smart_saver") {
    out.push("value");
  }
  if (input.occasion) out.push(input.occasion);
  if (input.rooming) out.push(input.rooming);
  for (const n of input.neighborhoods || []) out.push(n);
  for (const v of input.vibe || []) out.push(v);
  for (const i of input.interests || []) out.push(i);
  return out.filter(Boolean).slice(0, 6);
}

function pickSourcesForTrip(input: {
  ranked: RankedCurationSource[];
  destination: string;
  dietary?: DietaryProfile[];
  profile?: BrowseProfileHints;
}): Array<{ source: RankedCurationSource; slot: "hotel" | "activity" | "food" | "mixed" }> {
  const ranked = input.ranked.filter((s) => !isSocialSource(s));
  const byId = (id: string) => ranked.find((s) => s.id === id);
  const max = BROWSE_LIMITS.maxSources;

  const picks: Array<{
    source: RankedCurationSource;
    slot: "hotel" | "activity" | "food" | "mixed";
  }> = [];
  const used = new Set<string>();

  const push = (
    source: RankedCurationSource | undefined,
    slot: "hotel" | "activity" | "food" | "mixed",
  ): boolean => {
    // Allow the same source once per slot (e.g. Conde Nast hotels + things to do).
    const key = `${source?.id || ""}:${slot}`;
    if (!source || used.has(key) || picks.length >= max) return false;
    used.add(key);
    picks.push({ source, slot });
    return true;
  };

  // Reserve one hotel, one activity, one food so no category is crowded out.
  // Hotel/activity sources are injected even when the ranked library omits them
  // (e.g. friends_weekend ranks food guides first and drops Condé Nast).
  let hotelOk = false;
  for (const id of HOTEL_PRIORITY) {
    const source =
      byId(id) ||
      (id === "conde_nast_traveler" || id === "monocle"
        ? syntheticSource(id, input.destination)
        : undefined);
    if (push(source, "hotel")) {
      hotelOk = true;
      break;
    }
  }
  if (!hotelOk) {
    push(
      ranked.find((s) => s.categories.includes("design_hotels")) ||
        syntheticSource("conde_nast_traveler", input.destination),
      "hotel",
    );
  }

  let activityOk = false;
  for (const id of ACTIVITY_PRIORITY) {
    const source =
      id === "timeout" || id === "lonely_planet"
        ? byId(id) || syntheticSource(id, input.destination)
        : byId(id) ||
          (id === "conde_nast_traveler"
            ? syntheticSource(id, input.destination)
            : undefined);
    if (push(source, "activity")) {
      activityOk = true;
      break;
    }
  }
  if (!activityOk) {
    push(
      ranked.find((s) => s.categories.includes("insider_gems")) ||
        syntheticSource("lonely_planet", input.destination),
      "activity",
    );
  }

  // Food slot: dietary bump, then food priority, then any remaining ranked foodish.
  let foodOk = false;
  if (input.dietary?.some((d) => /vegan|vegetarian|plant/i.test(d))) {
    foodOk = push(byId("happycow"), "food");
  }
  if (!foodOk) {
    for (const id of FOOD_PRIORITY) {
      if (push(byId(id), "food")) {
        foodOk = true;
        break;
      }
    }
  }

  // Profile-aware fill for remaining slots (luxury → more hotels; budget → more food).
  const luxury =
    input.profile?.spendingStyle === "luxury_only" ||
    input.profile?.occasion === "honeymoon";
  const budget =
    input.profile?.spendingStyle === "budget_af" ||
    input.profile?.spendingStyle === "smart_saver";

  const fillHotel = () => {
    for (const id of HOTEL_PRIORITY) {
      const source =
        byId(id) ||
        (id === "conde_nast_traveler" || id === "monocle"
          ? syntheticSource(id, input.destination)
          : undefined);
      if (push(source, "hotel")) return;
    }
  };
  const fillActivity = () => {
    for (const id of ACTIVITY_PRIORITY) {
      const source =
        id === "timeout" || id === "lonely_planet"
          ? byId(id) || syntheticSource(id, input.destination)
          : byId(id) ||
            (id === "conde_nast_traveler"
              ? syntheticSource(id, input.destination)
              : undefined);
      if (push(source, "activity")) return;
    }
  };
  const fillFood = () => {
    for (const id of FOOD_PRIORITY) {
      if (push(byId(id), "food")) return;
    }
  };

  if (luxury) {
    fillHotel();
    fillActivity();
    fillFood();
  } else if (budget) {
    fillFood();
    fillFood();
    fillActivity();
  } else {
    fillFood();
    fillActivity();
    fillHotel();
  }

  // Any leftover ranked sources.
  for (const source of ranked) {
    if (!push(source, "mixed")) break;
  }

  return picks;
}

/**
 * Browse curation sources for a destination / group profile.
 * Safe to call only after login (caller must gate).
 */
export async function browseCurationForTrip(input: {
  destination: string;
  country?: string;
  archetype?: TripArchetype;
  dietary?: DietaryProfile[];
  profile?: BrowseProfileHints;
  /** Skip Redis read (tests). */
  bypassCache?: boolean;
}): Promise<CurationBrowseResult> {
  const started = Date.now();
  const destination = input.destination.trim();
  const notes: string[] = [];
  const social = socialBrowseCapability();
  notes.push(social.note);

  if (!destination) {
    return {
      destination: "",
      places: [],
      attempts: [],
      latencyMs: 0,
      costMicrocents: 0,
      cached: false,
      notes: ["No destination; browse skipped."],
    };
  }

  const hints = profileHintsFrom(input.profile);
  const groupHints = input.profile?.groupHints;
  const profileKey = [
    ...hints,
    ...(groupHints ? [groupHints.stays || "", groupHints.food || "", groupHints.activities || "", ...groupHints.interests, JSON.stringify(groupHints.searches || []), ...(groupHints.dealbreakers || [])] : []),
  ].join("|");
  const cacheKey = browseCacheKey({
    destination,
    country: input.country,
    archetype: input.archetype,
    dietary: input.dietary,
    profileKey,
  });

  if (!input.bypassCache) {
    const cached = await cacheGet<CurationBrowseResult>(cacheKey);
    if (cached && Array.isArray(cached.places) && cached.places.length > 0) {
      return sanitizeBrowseResult({
        ...cached,
        cached: true,
        costMicrocents: 0,
        latencyMs: Date.now() - started,
      });
    }
  }

  const lookup: CurationLookupInput = {
    destination,
    country: input.country,
    archetype: input.archetype,
    dietary: input.dietary,
    limit: BROWSE_LIMITS.maxSources + 4,
  };
  const ranked = getCurationSourcesForTrip(lookup);
  const selected = pickSourcesForTrip({
    ranked,
    destination,
    dietary: input.dietary,
    profile: input.profile,
  });

  const deadlineAt = started + BROWSE_LIMITS.wallClockMs;
  const hint = hints.slice(0, 3).join(" ");
  const diet = (input.dietary || []).join(" ");
  const webLane = (async () => {
    const found = await searchWeb(
      [
        groupHints?.stays ? `best ${groupHints.stays} in ${destination}` : `best hotels to stay in ${destination} ${hint}`,
        groupHints?.food ? `best ${groupHints.food} in ${destination} ${diet}` : `best restaurants in ${destination} ${diet} ${hint}`,
        groupHints?.activities
          ? "best things to do in " + destination + " " + groupHints.activities
          : `best things to do in ${destination} ${(input.profile?.interests || []).slice(0, 3).join(" ")}`,
        ...(groupHints ? selectGroupSearches(groupHints) : [])
          .filter((x) =>
            !(x.category === "food" && x.query === groupHints?.food) &&
            x.query !== groupHints?.activities)
          .slice(0, 2)
          .map((x) => "best " + x.query + " in " + destination),
      ],
      { maxResults: 10, timeoutMs: 6000 },
    );
    const extracted = await extractPlacesFromSearch({ hits: found.hits, destination, timeoutMs: 6000 });
    return { places: extracted.places, costMicrocents: found.costMicrocents + extracted.costMicrocents };
  })();
  const settled = await mapPool(
    selected,
    BROWSE_LIMITS.maxConcurrent,
    ({ source, slot }) =>
      browseOneSource({
        source,
        destination,
        country: input.country,
        deadlineAt,
        slot,
        profileHints: hints,
      }),
  );

  const web = await webLane;
  const attempts: BrowseSourceAttempt[] = settled.map((s) => s.attempt);
  const mergedPlaces = mergeBrowsePlaces([...settled.flatMap((s) => s.places), ...web.places]);
  const places = prioritizeGroupPlaces(rankBrowsePlacesForGroup(
    groupHints ? mergedPlaces.filter((p) => !matchesDealbreaker(p, groupHints.dealbreakers)) : mergedPlaces,
    {
      preferLuxury: input.profile?.spendingStyle === "luxury_only",
      preferBudget:
        input.profile?.spendingStyle === "budget_af" ||
        input.profile?.spendingStyle === "smart_saver",
      preferActivities: Boolean(
        input.profile?.interests?.length ||
          input.profile?.occasion?.match(/bachelor|wedding|birthday/i),
      ),
      interests: groupHints
        ? [...new Set([...groupHints.interests, ...(input.profile?.interests || [])])]
        : input.profile?.interests,
    },
  ), groupHints);
  const costMicrocents = settled.reduce((sum, s) => sum + s.costMicrocents, web.costMicrocents);

  const blocked = attempts.flatMap((a) =>
    a.pages.filter((p) => p.status === "blocked" || p.status === "unsafe_url"),
  );
  if (blocked.length) {
    notes.push(
      `${blocked.length} page(s) blocked or unsafe; not treated as read.`,
    );
  }

  const hotelRead = attempts.some(
    (a) => a.slot === "hotel" && a.pages.some((p) => p.status === "ok"),
  );
  const activityRead = attempts.some(
    (a) => a.slot === "activity" && a.pages.some((p) => p.status === "ok"),
  );
  if (!hotelRead) notes.push("No hotel-focused guide page was readable.");
  if (!activityRead) notes.push("No activity-focused guide page was readable.");

  const result: CurationBrowseResult = sanitizeBrowseResult({
    destination,
    places,
    attempts,
    latencyMs: Date.now() - started,
    costMicrocents,
    cached: false,
    notes,
  });

  // Only cache successful extractions places; never cache empty/failed for 3 days.
  if (places.length > 0) {
    await cacheSet(cacheKey, result, CURATION_BROWSE_TTL_SECONDS);
  }
  return result;
}

function prioritizeGroupPlaces(
  places: BrowseExtractedPlace[],
  hints?: import("@/lib/ai/trip-group").GroupSearchHints,
): BrowseExtractedPlace[] {
  if (!hints) return places;
  const terms = [...new Set([...hints.interests, ...(hints.searches || []).map((x) => x.interest)])];
  if (!terms.length) return places;
  const matched: BrowseExtractedPlace[] = [];
  const other: BrowseExtractedPlace[] = [];
  for (const p of places) {
    if (p.kind !== "stay" && terms.some((i) => placeMatchesInterest(p, i))) matched.push(p);
    else other.push(p);
  }
  return [...matched, ...other];
}

/** Curated stays with real source attribution for ranking / Explore. */
export type CuratedStayCitation = {
  name: string;
  sourceName: string;
  sourceUrl: string;
  consensusScore: number;
};

export function curatedStayCitations(
  places: BrowseExtractedPlace[],
): CuratedStayCitation[] {
  return places
    .filter((p) => p.kind === "stay")
    .sort((a, b) => b.consensusScore - a.consensusScore)
    .slice(0, 20)
    .map((p) => ({
      name: p.name,
      sourceName: p.citations[0]?.sourceName || "guide",
      sourceUrl: p.citations[0]?.sourceUrl || "",
      consensusScore: p.consensusScore,
    }));
}

/** Names of curated stays for Nuitee matching / ranking boosts. */
export function curatedStayNames(places: BrowseExtractedPlace[]): string[] {
  return curatedStayCitations(places).map((p) => p.name);
}

/**
 * Food / activity names for Google Places resolution.
 * Stays are excluded so unmatched hotels never become activities.
 */
export function curatedFoodAndActivityNames(
  places: BrowseExtractedPlace[],
  profile?: BrowseProfileHints,
): BrowseExtractedPlace[] {
  const ranked = rankBrowsePlacesForGroup(
    places.filter((p) => p.kind === "food" || p.kind === "activity"),
    {
      preferLuxury: profile?.spendingStyle === "luxury_only",
      preferBudget:
        profile?.spendingStyle === "budget_af" ||
        profile?.spendingStyle === "smart_saver",
      preferActivities: Boolean(profile?.interests?.length),
      interests: profile?.interests,
    },
  );
  // Mix: up to 8 food + 4 activities (or whatever is available).
  ranked.splice(0, ranked.length, ...prioritizeGroupPlaces(ranked, profile?.groupHints)
    .filter((p) => !matchesDealbreaker(p, profile?.groupHints?.dealbreakers)));
  const food = ranked.filter((p) => p.kind === "food").slice(0, 8);
  const activities = ranked.filter((p) => p.kind === "activity").slice(0, 4);
  const rest = ranked
    .filter((p) => !food.includes(p) && !activities.includes(p))
    .slice(0, Math.max(0, 12 - food.length - activities.length));
  return [...food, ...activities, ...rest].slice(0, 12);
}
