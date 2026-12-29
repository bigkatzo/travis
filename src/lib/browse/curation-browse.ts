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
  mergeBrowsePlaces,
} from "@/lib/browse/extract-places";
import { fetchBrowsePage } from "@/lib/browse/fetch-page";
import {
  searchCurationPages,
  socialBrowseCapability,
} from "@/lib/browse/web-search";
import type {
  BrowseExtractedPlace,
  BrowseSourceAttempt,
  CurationBrowseResult,
} from "@/lib/browse/types";

/** Cache browsed curation for a city/source mix ~3 days. */
export const CURATION_BROWSE_TTL_SECONDS = 3 * 24 * 3600;

/** Hard caps so browse stays cheap and fast. */
export const BROWSE_LIMITS = {
  maxSources: 6,
  maxPagesPerSource: 2,
  maxConcurrent: 4,
  wallClockMs: 25_000,
} as const;

/**
 * Prefer sources that often return public HTML with real venue lists.
 * Eater / Infatuation first: structured map/list pages extract cleanly.
 */
const FETCHABLE_SOURCE_PRIORITY = [
  "eater",
  "infatuation",
  "conde_nast_traveler",
  "happycow",
  "tapas_magazine",
  "michelin",
  "guia_repsol",
  "macarfi",
  "monocle",
  "worlds_50_best",
] as const;
const FETCHABLE_SOURCE_IDS = new Set<string>(FETCHABLE_SOURCE_PRIORITY);

function browseCacheKey(input: {
  destination: string;
  country?: string;
  archetype?: string;
  dietary?: string[];
}): string {
  return normalizeCacheKey([
    "browse",
    "curation",
    "v1",
    input.destination,
    input.country,
    input.archetype,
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

async function browseOneSource(input: {
  source: RankedCurationSource;
  destination: string;
  deadlineAt: number;
}): Promise<{
  attempt: BrowseSourceAttempt;
  places: BrowseExtractedPlace[];
  costMicrocents: number;
}> {
  const { source, destination, deadlineAt } = input;
  const social = socialBrowseCapability();

  if (isSocialSource(source) && !social.capable) {
    return {
      attempt: {
        sourceId: source.id,
        sourceName: source.name,
        attemptedUrls: [source.url],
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
        attemptedUrls: [],
        pages: [],
        placesFound: 0,
        socialCapable: isSocialSource(source) ? social.capable : true,
        note: "skipped: browse wall-clock budget exhausted",
      },
      places: [],
      costMicrocents: 0,
    };
  }

  const search = await searchCurationPages({ source, destination, maxResults: 4 });
  const urls = search.hits
    .map((h) => h.url)
    .slice(0, BROWSE_LIMITS.maxPagesPerSource);

  const pages = await mapPool(urls, 2, async (url) => fetchBrowsePage(url));
  const okPages = pages.filter((p) => p.status === "ok");

  let costMicrocents = search.costMicrocents;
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
    });
    costMicrocents += extracted.costMicrocents;
    placeBatches.push(...extracted.places);
  }

  const places = mergeBrowsePlaces(placeBatches);
  return {
    attempt: {
      sourceId: source.id,
      sourceName: source.name,
      attemptedUrls: urls,
      pages,
      placesFound: places.length,
      socialCapable: isSocialSource(source) ? social.capable : true,
      note: search.error,
    },
    places,
    costMicrocents,
  };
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
  /** Skip Redis read (tests). */
  bypassCache?: boolean;
}): Promise<CurationBrowseResult> {
  const started = Date.now();
  const destination = input.destination.trim();
  const notes: string[] = [];
  const social = socialBrowseCapability();
  if (!social.capable) notes.push(social.note);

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

  const cacheKey = browseCacheKey({
    destination,
    country: input.country,
    archetype: input.archetype,
    dietary: input.dietary,
  });

  if (!input.bypassCache) {
    const cached = await cacheGet<CurationBrowseResult>(cacheKey);
    if (cached && Array.isArray(cached.places)) {
      return {
        ...cached,
        cached: true,
        latencyMs: Date.now() - started,
      };
    }
  }

  const lookup: CurationLookupInput = {
    destination,
    country: input.country,
    archetype: input.archetype,
    dietary: input.dietary,
    limit: BROWSE_LIMITS.maxSources + 2,
  };
  const ranked = getCurationSourcesForTrip(lookup)
    // Prefer editorial over social unless social is actually capable.
    .filter((s) => !isSocialSource(s) || social.capable);
  const preferred = FETCHABLE_SOURCE_PRIORITY
    .map((id) => ranked.find((s) => s.id === id))
    .filter((s): s is (typeof ranked)[number] => Boolean(s));
  const rest = ranked.filter((s) => !FETCHABLE_SOURCE_IDS.has(s.id));
  const sources = [...preferred, ...rest].slice(0, BROWSE_LIMITS.maxSources);

  const deadlineAt = started + BROWSE_LIMITS.wallClockMs;
  const settled = await mapPool(
    sources,
    BROWSE_LIMITS.maxConcurrent,
    (source) => browseOneSource({ source, destination, deadlineAt }),
  );

  const attempts: BrowseSourceAttempt[] = settled.map((s) => s.attempt);
  const places = mergeBrowsePlaces(settled.flatMap((s) => s.places));
  const costMicrocents = settled.reduce((sum, s) => sum + s.costMicrocents, 0);

  const blocked = attempts.flatMap((a) =>
    a.pages.filter((p) => p.status === "blocked" || p.status === "unsafe_url"),
  );
  if (blocked.length) {
    notes.push(
      `${blocked.length} page(s) blocked or unsafe; not treated as read.`,
    );
  }

  const result: CurationBrowseResult = {
    destination,
    places,
    attempts,
    latencyMs: Date.now() - started,
    costMicrocents,
    cached: false,
    notes,
  };

  // Cache even partial success so we do not re-hammer blocked hosts every trip.
  await cacheSet(cacheKey, result, CURATION_BROWSE_TTL_SECONDS);
  return result;
}

/** Names of curated stays for Nuitee matching / ranking boosts. */
export function curatedStayNames(places: BrowseExtractedPlace[]): string[] {
  return places
    .filter((p) => p.kind === "stay")
    .sort((a, b) => b.consensusScore - a.consensusScore)
    .map((p) => p.name)
    .slice(0, 20);
}

/** Food / activity names for Google Places resolution. */
export function curatedFoodAndActivityNames(
  places: BrowseExtractedPlace[],
): BrowseExtractedPlace[] {
  return places
    .filter((p) => p.kind === "food" || p.kind === "activity" || p.kind === "unknown")
    .sort((a, b) => b.consensusScore - a.consensusScore)
    .slice(0, 24);
}
