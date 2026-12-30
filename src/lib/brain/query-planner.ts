/**
 * Unified query planner and cache layer for intake and in-trip chat.
 * Sits behind query-gate.ts so provider calls only fire when normalized locked inputs change.
 * Aligns flight cache TTL with Duffel offer expiry and refreshes only when used.
 */
import {
  readPrefetch,
  withPrefetchContext,
  writePrefetch,
  PREFETCH_TTL_SECONDS,
} from "@/lib/cache/intake-prefetch-cache";
import { debounceLatest, logGate, normalizedHash } from "@/lib/ai/query-gate";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";
import { makeTripDatePair, buildTripDateState, nightsBetweenIso, tripDateOptions, type TripDateState } from "@/lib/brain/dates";
import { FALLBACK_RATES } from "@/lib/fx-currencies";
import type { TripQueryPlan } from "@/lib/ai/trip-planner";
import type { NormalizedStayOption } from "@/lib/providers/nuitee";
import type { ExploreItemInsert } from "@/lib/trips/explore-persist";

export const STAY_INVENTORY_TTL_SECONDS = 30 * 60;
const MIN_FLIGHT_TTL_SECONDS = 60;
const MAX_FLIGHT_TTL_SECONDS = 30 * 60;

export type InventoryEnvelope<T> = {
  lockedHash: string;
  items: T[];
  storedAt: number;
};

/**
 * Compute a sensible TTL in seconds from Duffel offer expiry timestamps.
 * Falls back to PREFETCH_TTL_SECONDS when offers do not carry expiresAt.
 */
export function flightInventoryTtlSeconds(
  offers: Array<{ expiresAt?: string | null }>,
  nowMs: number = Date.now(),
): number {
  let earliestMs = Number.POSITIVE_INFINITY;
  for (const o of offers) {
    if (!o?.expiresAt) continue;
    const t = Date.parse(o.expiresAt);
    if (Number.isFinite(t) && t > nowMs && t < earliestMs) {
      earliestMs = t;
    }
  }
  if (!Number.isFinite(earliestMs)) return PREFETCH_TTL_SECONDS;
  // Leave a 30s safety margin before provider expiry.
  const remainingSec = Math.floor((earliestMs - nowMs) / 1000) - 30;
  return Math.max(MIN_FLIGHT_TTL_SECONDS, Math.min(MAX_FLIGHT_TTL_SECONDS, remainingSec));
}

/** Drop expired Duffel offers on read; returns only live offers. */
export function liveFlightOffers<T extends { expiresAt?: string | null }>(
  offers: T[],
  nowMs: number = Date.now(),
): T[] {
  return offers.filter((o) => !o?.expiresAt || Date.parse(o.expiresAt) > nowMs);
}

/** Per-trip inventory cache key, never shared across trips. */
export function tripInventoryKey(tripId: string, category: "flights" | "stays"): string {
  return "trip-inventory:" + tripId + ":" + category;
}

/** Per-trip scoped prefetch context id for date-option flight searches. */
export function dateOptionsContextId(tripId: string | null | undefined, pairKey: string): string {
  const scope = tripId && tripId.trim() ? tripId.trim() : "ephemeral";
  return "trip-" + scope + ":date-options:" + normalizedHash(pairKey);
}

/**
 * Re-Fetch vs Re-Rank gate for in-trip inventory.
 * Reuses cached items when normalized search inputs are unchanged and offers are still live;
 * refreshes from the provider only when called and either inputs changed or offers expired.
 */
export async function loadOrFetchTripInventory<T>(input: {
  tripId: string;
  category: "flights" | "stays";
  locked: unknown;
  fetch: () => Promise<T[] | null>;
}): Promise<{ items: T[] | null; reused: boolean; lockedHash: string }> {
  const lockedHash = normalizedHash(input.locked);
  const key = tripInventoryKey(input.tripId, input.category);
  const cached = await readPrefetch<InventoryEnvelope<T>>(key);
  if (cached && cached.lockedHash === lockedHash && cached.items.length) {
    if (input.category === "flights") {
      const live = liveFlightOffers(cached.items as unknown as NormalizedFlightOffer[]) as unknown as T[];
      if (live.length) {
        logGate("trip-chat flights " + input.tripId, "cache-hit", "live cached offers reused");
        return { items: live, reused: true, lockedHash };
      }
      logGate("trip-chat flights " + input.tripId, "fired", "cached offers expired, refreshing on demand");
    } else {
      logGate("trip-chat stays " + input.tripId, "cache-hit", "search inputs unchanged, reusing saved results");
      return { items: cached.items, reused: true, lockedHash };
    }
  } else {
    logGate("trip-chat " + input.category + " " + input.tripId, "fired", cached ? "search inputs changed" : "no saved results");
  }

  const items = await withPrefetchContext("trip-" + input.tripId, "prefetch", () => input.fetch());
  if (items && items.length) {
    const ttl = input.category === "flights"
      ? flightInventoryTtlSeconds(items as unknown as Array<{ expiresAt?: string | null }>)
      : STAY_INVENTORY_TTL_SECONDS;
    await writePrefetch(key, { lockedHash, items, storedAt: Date.now() } satisfies InventoryEnvelope<T>, ttl);
  }
  return { items, reused: false, lockedHash };
}


// ---------- Date-pair search rounds ----------

export const MAX_DATE_FLIGHT_SEARCHES = 5;
/**
 * Anchor stay search plus stays for alternative candidates.
 * The two alternative searches go to the candidates with the cheapest flights.
 */
export const MAX_DATE_ALTERNATIVE_STAY_SEARCHES = 2;

export type DateSearchRound = {
  scope: string;
  flightCalls: number;
  stayCalls: number;
  cacheHits: number;
};

export function createDateSearchRound(scope: string): DateSearchRound {
  return { scope, flightCalls: 0, stayCalls: 0, cacheHits: 0 };
}

export function dateSearchSignature(plan: {
  dates: { anchorDepart: string; anchorReturn: string; system?: TripDateState };
  party: unknown;
  origin?: unknown;
  destination?: unknown;
}): string {
  const d = plan.dates;
  return normalizedHash({
    window: d.system?.window || { start: d.anchorDepart, end: d.anchorReturn },
    mode: d.system?.mode || null,
    nights: nightsBetweenIso(d.anchorDepart, d.anchorReturn),
    party: plan.party,
  });
}

export function needsDateSearch(previous: string | null | undefined, next: string, reason?: "anchor" | "custom" | "view"): boolean {
  if (reason === "view") return false;
  if (reason === "anchor" || reason === "custom") return true;
  return previous !== next;
}

export function datePairCacheKey(
  scope: string,
  category: "flights" | "stays",
  pair: { depart: string; return: string },
  input: unknown,
): string {
  return "date-pair:" + scope + ":" + category + ":" + pair.depart + ":" + pair.return + ":" + normalizedHash(input);
}

const dateCacheGlobal = globalThis as typeof globalThis & {
  __datePairPending?: Map<string, Promise<unknown>>;
};
const datePending = (dateCacheGlobal.__datePairPending ??= new Map());

/** Cached, deduplicated, budgeted provider search for one date pair of one trip. */
export async function searchDatePair<T>(
  round: DateSearchRound,
  category: "flights" | "stays",
  pair: { depart: string; return: string; isAnchor?: boolean },
  input: unknown,
  fetch: () => Promise<T>,
  limits: { flights?: number; stays?: number } = {},
): Promise<T> {
  const key = datePairCacheKey(round.scope, category, pair, input);
  const cached = await readPrefetch<{ data: T; searches?: number }>(key);
  if (cached) {
    if (category === "flights" && Array.isArray(cached.data) && cached.data.length) {
      const live = liveFlightOffers(cached.data as NormalizedFlightOffer[]);
      if (live.length) {
        round.cacheHits++;
        logGate("dates " + category + " " + round.scope, "cache-hit", pair.depart);
        return live as T;
      }
    } else {
      round.cacheHits++;
      logGate("dates " + category + " " + round.scope, "cache-hit", pair.depart);
      return cached.data;
    }
  }
  const inflight = datePending.get(key) as Promise<T> | undefined;
  if (inflight) {
    round.cacheHits++;
    return inflight;
  }
  if (category === "flights") {
    if (round.flightCalls >= (limits.flights ?? MAX_DATE_FLIGHT_SEARCHES)) {
      logGate("dates flights " + round.scope, "budget", pair.depart);
      throw new Error("Date search limit reached for flights in this round.");
    }
    round.flightCalls++;
  } else {
    // One search for the anchor and up to two for alternative dates.
    if (round.stayCalls >= (limits.stays ?? (1 + MAX_DATE_ALTERNATIVE_STAY_SEARCHES))) {
      logGate("dates stays " + round.scope, "budget", pair.depart);
      throw new Error("Date search limit reached for stays in this round.");
    }
    round.stayCalls++;
  }
  const promise = (async () => {
    const data = await fetch();
    const ttl = category === "flights" && Array.isArray(data)
      ? flightInventoryTtlSeconds(data as NormalizedFlightOffer[])
      : STAY_INVENTORY_TTL_SECONDS;
    await writePrefetch(key, { data }, ttl);
    return data;
  })().finally(() => datePending.delete(key));
  datePending.set(key, promise);
  return promise;
}

export function reserveDateFlightSearch(round: DateSearchRound): boolean {
  if (round.flightCalls >= MAX_DATE_FLIGHT_SEARCHES) return false;
  round.flightCalls++;
  return true;
}

/** Anchor plus the two candidates with the lowest real flight prices. */
export function selectStayDatePairs<P extends { id: string; isAnchor: boolean }>(
  pairs: P[],
  flightPrices: Record<string, number | null | undefined>,
): P[] {
  const anchor = pairs.find((p) => p.isAnchor) || pairs[0];
  const others = pairs.filter((p) => p !== anchor);
  const priced = others
    .map((p, index) => ({ p, index, price: flightPrices[p.id] }))
    .filter((x): x is { p: P; index: number; price: number } => typeof x.price === "number" && Number.isFinite(x.price) && x.price > 0)
    .sort((a, b) => a.price - b.price || a.index - b.index);
  // If flights were skipped or returned nothing, still compare the first nearby candidates.
  const chosen = priced.length
    ? priced.slice(0, MAX_DATE_ALTERNATIVE_STAY_SEARCHES).map((x) => x.p)
    : others.slice(0, MAX_DATE_ALTERNATIVE_STAY_SEARCHES);
  return [...(anchor ? [anchor] : []), ...chosen];
}

export function cheapestOfferPrice(offers: Array<{ totalAmount?: unknown; totalCurrency?: string }> | null | undefined): number | null {
  const prices = (offers || [])
    .map((o) => ({ n: Number(o.totalAmount), c: o.totalCurrency || "USD" }))
    .filter((o) => Number.isFinite(o.n) && o.n > 0)
    .map((o) => o.n / (FALLBACK_RATES[o.c] || 1));
  return prices.length ? Math.min(...prices) : null;
}


/** Build persisted flight and stay cards for alternative dates from an existing search round. */
export async function buildAlternativeDateItems(input: {
  plan: TripQueryPlan;
  pair: { id: string; depart: string; return: string; nights: number; offsetDays: number };
  flights?: NormalizedFlightOffer[];
  stays?: NormalizedStayOption[];
  hideTestInventory?: boolean;
}): Promise<ExploreItemInsert[]> {
  const [{ recommendationsToExploreItems }, planner] = await Promise.all([
    import("@/lib/trips/explore-persist"),
    import("@/lib/ai/trip-planner"),
  ]);
  const { plan, pair } = input;
  const pairPlan = {
    ...plan,
    dates: {
      ...plan.dates,
      anchorDepart: pair.depart,
      anchorReturn: pair.return,
      flexibilityDays: 0,
      matrix: [{ id: pair.id, depart: pair.depart, return: pair.return, nights: pair.nights, offsetDays: pair.offsetDays, isAnchor: true }],
      system: undefined,
    },
  } as TripQueryPlan;
  const flights = planner.rankFlightOffers(input.flights || [], {
    hideTestInventory: input.hideTestInventory,
    maxConnections: plan.flights.maxConnections,
  });
  const stays = planner.rankStayOptions(input.stays || []);
  const items = recommendationsToExploreItems({
    plan: pairPlan,
    recommendations: {
      flights,
      stays,
      places: [],
      friendPicks: [],
      diningHandoffs: [],
      perPerson: { cheapestFlight: null, cheapestStay: null, tripEstimate: null },
    },
    dateMatrix: [],
    advocacyHighlights: [],
  } as never);
  return items
    .filter((item) => item.category === "flight" || item.category === "stay")
    .map((item) => {
      if (item.category !== "stay") return item;
      const ui = (item.metadata.ui || {}) as Record<string, unknown>;
      return {
        ...item,
        externalId: String(item.externalId || "") + ":" + pair.depart + ":" + pair.return,
        metadata: {
          ...item.metadata,
          ui: {
            ...ui,
            id: String(ui.id || item.externalId) + "-" + pair.depart,
            dateKey: pair.id,
            checkIn: pair.depart,
            checkOut: pair.return,
          },
        },
      };
    });
}


/** Debounced date action. The same trip, action and date pair share one run. */
const dateActionGlobal = globalThis as typeof globalThis & {
  __dateActions?: Map<string, Promise<unknown>>;
};
const dateActions = (dateActionGlobal.__dateActions ??= new Map());

export function debouncedDateAction<T>(key: string, fn: () => Promise<T>, ms = 300): Promise<T> {
  const existing = dateActions.get(key) as Promise<T> | undefined;
  if (existing) {
    logGate("dates " + key, "debounced", "same date action already running");
    return existing;
  }
  let value: T;
  let failure: unknown;
  let failed = false;
  const promise = debounceLatest("dates " + key, async () => {
    try {
      value = await fn();
    } catch (error) {
      failed = true;
      failure = error;
    }
  }, ms).then(() => {
    if (failed) throw failure;
    return value;
  }).finally(() => dateActions.delete(key));
  dateActions.set(key, promise);
  return promise;
}

/** Rebase saved state when the captain or the group chooses another anchor. */
export function changeTripDateAnchor(
  state: TripDateState,
  depart: string,
  ret: string,
): TripDateState {
  if (!state.anchor) throw new Error("This trip has no dates yet.");
  const options = tripDateOptions(state);
  const target = options.find((p) => p.depart === depart && p.return === ret);
  if (!target) throw new Error("Choose one of the trip's date options.");
  const anchor = makeTripDatePair(depart, ret, depart, "d0");
  const nights = nightsBetweenIso(depart, ret);
  const others = options.filter((p) => p !== target);
  const previousCustom = new Set(state.customPicks.map((p) => p.depart + "|" + p.return));

  const customPicks = state.customPicks
    .filter((p) => !(p.depart === depart && p.return === ret))
    .map((p) => ({
      ...p,
      ...makeTripDatePair(p.depart, p.return, depart, "alt-" + p.depart),
    }));

  // Keep the same candidates when the window and length are unchanged.
  const keep = state.anchor.nights === nights;
  let candidates = keep
    ? others
        .filter((p) => !previousCustom.has(p.depart + "|" + p.return) && p.nights === nights)
        .slice(0, 4)
        .map((p) => makeTripDatePair(p.depart, p.return, depart))
    : [];
  let window = state.window;
  if (window && (depart < window.start || depart > window.end)) {
    window = {
      start: depart < window.start ? depart : window.start,
      end: depart > window.end ? depart : window.end,
    };
  }

  let mode = state.mode;
  if (mode === "unset") mode = "flexible";
  if (!keep && mode !== "strict") {
    const rebuilt = buildTripDateState({
      anchorDepart: depart,
      anchorReturn: ret,
      mode,
      window,
      explicit: true,
    });
    candidates = rebuilt.candidates;
    window = rebuilt.window;
  }
  // The previous trip dates always remain available to switch back to.
  const previous = state.anchor;
  const retained = (p: { depart: string; return: string }) => p.depart === previous.depart && p.return === previous.return;
  if (!candidates.some(retained) && !customPicks.some(retained)) {
    candidates = [
      makeTripDatePair(previous.depart, previous.return, depart),
      ...candidates.filter((p) => p.nights === nights || retained(p)),
    ].slice(0, 4);
  }
  return {
    ...state,
    mode,
    anchor,
    window,
    candidates: candidates.sort((a, b) => a.depart.localeCompare(b.depart)),
    customPicks,
    explicit: true,
    searchSignature: undefined,
  };
}
