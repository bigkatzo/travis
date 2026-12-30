import { travelerSpecifiedTiming } from "@/lib/brain/dates";

import {
  dedupePrefetchJob,
  prefetchHash,
  readPrefetch,
  withPrefetchContext,
  writePrefetch,
  type PrefetchCategory,
  type PrefetchContext,
} from "@/lib/cache/intake-prefetch-cache";
import { analyzeOptions, prepareOptions, type AnalysisResult, type SearchData } from "@/lib/ai/option-analysis";
import { analysisPreferences, debounceLatest, logGate, normalizedHash } from "@/lib/ai/query-gate";
import { currentDate } from "@/lib/ai/current-date";
import type { IntakeReadiness } from "@/lib/ai/engagement";
import { buildTripBrief, createEmptyTripProfile, type TripProfile } from "@/lib/ai/trip-profile";
import { draftToPartialPlan, resolveFuzzyMonthRange } from "@/lib/ai/trip-planner";
import { TripQueryDraftSchema, TripQueryPlanSchema, type TripQueryPlan } from "@/lib/ai/schemas";
import { resolveLocation, runSearchOrchestrator, stayVibeQuery } from "@/lib/ai/search-orchestrator";
import { groupContext } from "@/lib/ai/trip-group";
import { isMultiCity } from "@/lib/ai/multi-city";
import { monthRangeFromText } from "@/lib/ai/multi-city-flights";
import { datesAreStrict } from "@/lib/ai/trip-chat-search";
import {
  isDuffelConfigured,
  isNuiteeConfigured,
} from "@/lib/providers/env";
import { searchFlights, type FlightSearchInput, type NormalizedFlightOffer } from "@/lib/providers/duffel";
import { searchStays, type NormalizedStayOption, type StaySearchInput } from "@/lib/providers/nuitee";
import { flightHubsFor } from "@/lib/providers/flight-hubs";

type Collected = PrefetchContext["collected"][number];
export type CategoryStore = {
  hash: string;
  plan: TripQueryPlan;
  entries: Array<Pick<Collected, "category" | "input" | "key">>;
};
export type PrefetchSnapshot = {
  dateMatrix?: import("@/lib/ai/trip-planner").DateMatrixRow[];
  lockedHash: string;
  stores: Partial<Record<PrefetchCategory, CategoryStore>>;
  analysis: AnalysisResult | null;
  userText?: string;
  profile?: TripProfile;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const storeKey = (id: string, category: PrefetchCategory) => "intake-prefetch:" + id + ":set:" + category;
const snapshotKey = (id: string) => "intake-prefetch:" + id + ":latest";

function tripDates(p: TripProfile): { start: string; end: string } | null {
  const d = p.dates || {};
  let start = d.start && ISO.test(d.start) ? d.start : undefined;
  let end = d.end && ISO.test(d.end) ? d.end : undefined;
  if (!start && d.label) {
    const fuzzy = resolveFuzzyMonthRange(d.label, { today: currentDate(), nights: d.nights });
    if (fuzzy) {
      if (!d.nights) return null;
      start = fuzzy.start;
      end = fuzzy.end;
    }
  }
  if (!start) return null;
  if (!end && d.nights && d.nights > 0) end = addDays(start, d.nights);
  if (!end && p.flightType === "one_way") end = addDays(start, 1);
  if (!end || end <= start) return null;
  return { start, end };
}

function rooms(p: TripProfile, people: number) {
  const source = p.travelerMix?.travelerCount ? p.travelerMix : p.attendees || { childrenAges: [] };
  let couples = source.couples || 0;
  let solos = source.solos || 0;
  let shared = source.shared || 0;
  const childrenAges = p.attendees?.childrenAges || [];
  const adults = Math.max(1, people - childrenAges.length);
  if (couples * 2 + solos + shared !== adults) {
    couples = 0;
    solos = 0;
    shared = 0;
  }
  return { couples, solos, shared, childrenAges, adults };
}

/** Only fields that determine the provider searches. Preferences are excluded. */
export function lockedSearchInputs(p: TripProfile, readiness: IntakeReadiness): {
  flights: Record<string, unknown> | null;
  stays: Record<string, unknown> | null;
} {
  const dates = tripDates(p);
  const people = readiness.partySize || 0;
  const destination = p.destination || p.destinations?.[0] || "";
  if (!dates || !people || people > 30 || !destination) return { flights: null, stays: null };
  let currency = "USD";
  try {
    currency = buildTripBrief(p).currency;
  } catch {
    currency = p.budget?.currency || "USD";
  }
  const room = rooms(p, people);
  const common = {
    destination,
    ...dates,
    flexibility: p.dates?.flexibility || null,
    people,
    childrenAges: room.childrenAges,
    flightType: p.flightType || "round_trip",
    ...(isMultiCity(p.flightType) ? { cityStops: (p.cityStops || []).map((c) => ({ city: c.city, nights: c.nights })) } : {}),
  };
  const origin = p.origin || p.origins?.[0] || "";
  return {
    flights: readiness.prefetch.flights && origin
      ? {
          ...common,
          origin,
          origins: (p.origins || []).length > 1 ? p.origins : [],
          ...(isMultiCity(p.flightType) ? { flightLegs: p.flightLegs || [] } : {}),
        }
      : null,
    stays: readiness.prefetch.stays
      ? { ...common, currency, couples: room.couples, solos: room.solos, shared: room.shared }
      : null,
  };
}

async function buildPlan(p: TripProfile, readiness: IntakeReadiness): Promise<TripQueryPlan | null> {
  const dates = tripDates(p);
  if (!dates || !readiness.partySize) return null;
  const people = readiness.partySize;
  const room = rooms(p, people);
  const brief = buildTripBrief(p);
  const multi = isMultiCity(p.flightType) && (p.cityStops?.length || 0) >= 2;
  const destinationName = multi ? p.cityStops![0]!.city : p.destination || p.destinations?.[0] || "";
  const originName = p.origin || p.origins?.[0] || "";
  if (!destinationName) return null;
  const flexibilityDays =
    p.dates.flexibility === "plus_minus_1" ? 1 :
    p.dates.flexibility === "plus_minus_2" ? 2 :
    p.dates.flexibility === "plus_minus_3" ? 3 : 0;
  const draft = TripQueryDraftSchema.parse({
    originRaw: originName || "Flexible departure",
    destinationRaw: destinationName,
    anchorDepart: dates.start,
    anchorReturn: dates.end,
    flexibilityDays,
    travelers: people,
    adults: room.adults,
    childrenAges: room.childrenAges,
    couples: room.couples,
    solos: room.solos,
    shared: room.shared,
    currency: brief.currency,
    neighborhoods: p.preferredArea ? [p.preferredArea] : [],
    vibe: [p.vibe, p.occasion, p.stayStyle].filter((v): v is string => Boolean(v) && !/tbd/i.test(String(v))).map((v) => v.replace(/_/g, " ")),
  });
  const partial = draftToPartialPlan(draft, "intake_prefetch");
  const [origin, destination] = await Promise.all([
    originName
      ? resolveLocation(originName, "flight_origin")
      : Promise.resolve({
          raw: "Flexible departure", label: "Flexible departure", countryCode: null,
          duffel: null, nuitee: null, confidence: 0, alternatives: [],
        }),
    resolveLocation(destinationName, "flight_destination"),
  ]);
  const plan = TripQueryPlanSchema.parse({ ...partial, origin, destination });
  Object.assign(plan, {
    ...(p.flightType ? { flightType: p.flightType } : {}),
    ...(p.flightLegs?.length ? { flightLegs: p.flightLegs } : {}),
    ...(multi ? {
      cityStops: p.cityStops!.map((c) => {
        const area = p.cityAreas?.find((a) => a.city.trim().toLowerCase() === c.city.trim().toLowerCase())?.area;
        return { ...c, ...(area ? { area } : {}) };
      }),
    } : {}),
  });
  return plan;
}

export function collectSearchData(entries: Array<{ category: PrefetchCategory; input: unknown; data: unknown }>, profile?: TripProfile): SearchData {
  const data: SearchData = { flights: [], stays: [] };
  const hideTest = process.env.NODE_ENV === "production";
  for (const entry of entries) {
    if (entry.category === "flights") {
      let offers: NormalizedFlightOffer[] = [];
      if (Array.isArray(entry.data)) offers = entry.data as NormalizedFlightOffer[];
      else if (entry.data && typeof entry.data === "object") {
        const d = entry.data as { singleTickets?: NormalizedFlightOffer[]; splitBySlice?: NormalizedFlightOffer[][] };
        offers = [...(d.singleTickets || []), ...(d.splitBySlice || []).flat()];
      }
      for (const o of offers) if (!hideTest || !o.isTestInventory) data.flights.push(o);
    } else if (Array.isArray(entry.data)) {
      const input = entry.input as StaySearchInput;
      if (input?.minRatesOnly) continue;
      for (const stay of entry.data as NormalizedStayOption[]) {
        data.stays.push({ stay, checkin: input.checkin, checkout: input.checkout });
      }
    }
  }
  if (profile?.skippedCategories?.includes("flights")) data.flights = [];
  if (profile?.skippedCategories?.includes("stays")) data.stays = [];
  return data;
}

/** Additional provider queries derived from the traveler's context. */
export async function runContextualQueries(
  base: Array<Pick<Collected, "category" | "input">>,
  plan: TripQueryPlan,
  profile: TripProfile,
  userText: string,
): Promise<void> {
  const tasks: Array<() => Promise<unknown>> = [];
  const text = [
    profile.vibe, profile.stayStyle, profile.occasion, profile.purpose,
    ...(profile.mustHaves || []), ...(profile.nonNegotiables || []),
    ...(profile.dietary?.profiles || []), userText,
  ].filter(Boolean).join(" ").replace(/_/g, " ").toLowerCase();

  if (!profile.skippedCategories?.includes("flights") && isDuffelConfigured()) {
    const flights = base
      .filter((e) => e.category === "flights")
      .map((e) => e.input as FlightSearchInput)
      .filter((f) => Array.isArray(f?.slices) && f.slices.length);
    const primary = flights.find((f) => f.slices[0]!.departureDate === plan.dates.anchorDepart) || flights[0];
    if (primary) {
      if (primary.maxConnections !== 0) {
        tasks.push(() => searchFlights({ ...primary, maxConnections: 0 }));
      }
      const cabin =
        /\bfirst[- ]class\b/.test(text) ? "first" :
        /\bbusiness[- ]class\b/.test(text) ? "business" :
        /\bpremium[- ]economy\b/.test(text) ? "premium_economy" : null;
      if (cabin && cabin !== primary.cabinClass) {
        tasks.push(() => searchFlights({ ...primary, cabinClass: cabin }));
      }
      const destination = primary.slices[0]!.destination;
      const hub = flightHubsFor(destination)[0];
      if (hub) {
        tasks.push(() => searchFlights({
          ...primary,
          slices: primary.slices.map((s, i) => ({
            ...s,
            destination: i === 0 ? hub : s.destination,
            origin: i === primary.slices.length - 1 && i > 0 && s.origin === destination ? hub : s.origin,
          })),
        }));
      }
    }
  }

  if (!profile.skippedCategories?.includes("stays") && isNuiteeConfigured()) {
    const stays = base
      .filter((e) => e.category === "stays")
      .map((e) => e.input as StaySearchInput)
      .filter((s) => s && !s.minRatesOnly && !s.aiSearch && !s.hotelIds?.length);
    // One set of contextual queries per city, using each city's first search.
    const used = new Set<string>();
    for (const s of stays) {
      const located = s as StaySearchInput & { location?: string };
      const city = located.location || s.cityName || plan.destination.label || plan.destination.raw;
      if (used.has(city)) continue;
      used.add(city);
      const subPlan: TripQueryPlan = {
        ...plan,
        destination: { ...plan.destination, label: city, raw: city },
      };
      const queries: string[] = [];
      const cityArea = (profile.cityAreas || []).find((a) => city.toLowerCase().includes(a.city.toLowerCase()))?.area ||
        (plan.destination.label === city || used.size === 1 ? profile.preferredArea : undefined);
      if (cityArea) queries.push(cityArea + " hotel in " + city);
      const vibe = stayVibeQuery(subPlan, [profile.stayStyle, profile.vibe].filter(Boolean).join(" ").replace(/_/g, " "));
      if (vibe) queries.push(vibe);
      else if (profile.vibe && !/tbd/i.test(profile.vibe)) queries.push(String(profile.vibe).replace(/_/g, " ") + " hotel in " + city);
      if (profile.attendees?.childrenAges?.length || /\bfamily|kids|children\b/.test(text)) queries.push("family friendly hotel in " + city);
      else if (/\bbusiness trip|work trip|conference\b|\bbusiness\b/.test(text)) queries.push("business hotel in " + city);
      else if (/\bnightlife|party|clubbing\b/.test(text)) queries.push("nightlife hotel in " + city);

      const common = {
        checkin: s.checkin,
        checkout: s.checkout,
        currency: s.currency,
        guestNationality: s.guestNationality,
        occupancies: s.occupancies,
      };
      for (const query of [...new Set(queries)].slice(0, 3)) {
        tasks.push(() => searchStays({
          ...common,
          aiSearch: query.slice(0, 160),
          cityName: city,
          ...(s.countryCode ? { countryCode: s.countryCode } : {}),
          limit: 200,
        }));
      }
      if (/\bbreakfast\b|\bdesayuno\b/.test(text) && !/\bno breakfast\b/.test(text)) {
        tasks.push(() => searchStays({
          ...common,
          ...(s.placeId ? { placeId: s.placeId } : { cityName: s.cityName, ...(s.countryCode ? { countryCode: s.countryCode } : {}) }),
          boardType: "BI",
          limit: 200,
        }));
      }
      if (used.size >= 5) break;
    }
  }

  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, tasks.length) }, async () => {
    while (next < tasks.length) {
      const task = tasks[next++]!;
      try {
        await task();
      } catch (error) {
        console.warn("[travis/intake-prefetch] contextual query failed", error instanceof Error ? error.message : "unknown");
      }
    }
  }));
}

async function loadCategory(id: string, category: PrefetchCategory): Promise<{ store: CategoryStore; data: Collected[] } | null> {
  const store = await readPrefetch<CategoryStore>(storeKey(id, category));
  if (!store) return null;
  const values = await Promise.all(store.entries.map(async (entry) => {
    const cached = await readPrefetch<{ data: unknown }>(entry.key);
    return cached ? { ...entry, data: cached.data } as Collected : null;
  }));
  return { store, data: values.filter((v): v is Collected => v !== null) };
}

function uniqueEntries(entries: Collected[]): CategoryStore["entries"] {
  const seen = new Set<string>();
  return entries.flatMap((e) => {
    if (seen.has(e.key)) return [];
    seen.add(e.key);
    return [{ category: e.category, input: e.input, key: e.key }];
  });
}

const g = globalThis as typeof globalThis & {
  __intakePrefetchChains?: Map<string, Promise<unknown>>;
  __intakePrefetchLatest?: Map<string, string>;
};
const chains = (g.__intakePrefetchChains ??= new Map());
const latest = (g.__intakePrefetchLatest ??= new Map());

export type PrefetchTurn = {
  id: string;
  profile: TripProfile;
  readiness: IntakeReadiness;
  messages: Array<{ role: string; content: string }>;
};

/** Background job: reuse locked searches, fetch changed ones, and analyze the full results. */
export function runIntakePrefetch(turn: PrefetchTurn): Promise<void> {
  const userMessages = turn.messages.filter((m) => m.role === "user");
  // A bare approval to build does not change preferences, so keep the existing analysis.
  const pureApproval = /^(?:(?:yes|yeah|yep|yup|sure|ok(?:ay)?|perfect|please|sí|si|dale)[,!. ]*)?(?:(?:just |please )?(?:build(?: it| this| the trip| my trip)?|go ahead|do it|proceed|dive in|let'?s go|let'?s dive in)[.! ]*)?$/i;
  if (turn.readiness.nextAction === "build") {
    while (userMessages.length && pureApproval.test(userMessages[userMessages.length - 1]!.content.trim())) {
      userMessages.pop();
    }
  }
  const userText = userMessages.map((m) => m.content).join("\n");
  const locked = lockedSearchInputs(turn.profile, turn.readiness);
  if (!locked.flights && !locked.stays) {
    // If the traveler invalidated previously confirmed inputs, stop showing old results.
    return Promise.all((["flights", "stays"] as const).map(async (category) => {
      const previous = await readPrefetch<CategoryStore>(storeKey(turn.id, category));
      if (previous) await writePrefetch(storeKey(turn.id, category), { ...previous, hash: "", entries: [] });
    })).then(async () => {
      await writePrefetch(snapshotKey(turn.id), { lockedHash: "", stores: {}, analysis: null } satisfies PrefetchSnapshot);
    });
  }
  const jobSignature = normalizedHash({ locked, preferences: analysisPreferences(turn.profile, userText) });
  const jobKey = "job:" + turn.id + ":" + jobSignature;
  // A burst of messages runs once, with the latest turn.
  return debounceLatest("intake-prefetch " + turn.id, () => dedupePrefetchJob(jobKey, () => {
    latest.set(turn.id, jobKey);
    const previous = chains.get(turn.id) || Promise.resolve();
    const job = previous.catch(() => undefined).then(async () => {
      if (latest.get(turn.id) !== jobKey) return;
      await executePrefetch(turn, locked, userText);
    }).catch((error: unknown) => {
      console.warn("[travis/intake-prefetch] background search failed", error instanceof Error ? error.message : "unknown");
    }).finally(() => {
      if (chains.get(turn.id) === job) chains.delete(turn.id);
    });
    chains.set(turn.id, job);
    return job;
  }));
}

async function executePrefetch(
  turn: PrefetchTurn,
  locked: ReturnType<typeof lockedSearchInputs>,
  userText: string,
): Promise<void> {
  const { id, profile } = turn;
  await withPrefetchContext(id, "prefetch", async (context) => {
    let plan: TripQueryPlan | null = null;
    const existing = {
      flights: await loadCategory(id, "flights"),
      stays: await loadCategory(id, "stays"),
    };
    const stores: PrefetchSnapshot["stores"] = {};
    const all: Collected[] = [];
    const dateRows = new Map<string, import("@/lib/ai/trip-planner").DateMatrixRow>();

    for (const category of ["flights", "stays"] as const) {
      const input = locked[category];
      if (!input) continue;
      const hash = prefetchHash(input);
      const old = existing[category];
      if (old && old.store.hash === hash && old.data.length === old.store.entries.length && old.store.entries.length > 0) {
        plan ??= old.store.plan;
        const start = context.collected.length;
        const base = old.data.filter((e) => {
          if (e.category === "flights") return true;
          const s = e.input as StaySearchInput;
          return !s.minRatesOnly && !s.aiSearch && !s.boardType && !s.hotelIds?.length;
        });
        // Only a genuinely new query is fetched; existing variants are read from the cache.
        await runContextualQueries(base, old.store.plan, profile, userText);
        const combined = [...old.data, ...context.collected.slice(start).filter((e) => e.category === category)];
        const store = { ...old.store, entries: uniqueEntries(combined) };
        if (store.entries.length !== old.store.entries.length) {
          await writePrefetch(storeKey(id, category), store);
        }
        stores[category] = store;
        all.push(...combined);
        continue;
      }

      plan ??= await buildPlan(profile, turn.readiness);
      if (!plan) continue;
      const activePlan = plan;
      const start = context.collected.length;
      const groupProfile = groupContext({ groupProfile: profile.groupProfile }) || undefined;
      const prefetched = await runSearchOrchestrator(activePlan, {
        skipFlights: category !== "flights" && !(category === "stays" && locked.flights),
        skipStays: category !== "stays",
        skipActivities: true,
        enableCurationBrowse: false,
        hideTestInventory: process.env.NODE_ENV === "production",
        ...(groupProfile ? { groupProfile } : {}),
        ...((profile.origins || []).length > 1 ? { origins: profile.origins } : {}),
        flightDatesStrict: datesAreStrict(profile, userText),
        flightDateText: profile.dates?.label || userText,
        dateExplicit: travelerSpecifiedTiming(userText) || datesAreStrict(profile, userText),
      });
      // Keep the guarded dates for the other category and for the final build.
      activePlan.dates = prefetched.plan.dates;
      for (const row of prefetched.dateMatrix || []) {
        const key = row.depart + "|" + row.return;
        const old = dateRows.get(key);
        const flightTotal = row.flightTotal ?? old?.flightTotal ?? null;
        const stayTotal = row.stayTotal ?? old?.stayTotal ?? null;
        const complete = flightTotal != null && stayTotal != null;
        dateRows.set(key, { ...row, flightTotal, stayTotal, complete, tripTotal: complete ? flightTotal + stayTotal : null });
      }

      const base = context.collected.slice(start).filter((e) => e.category === category);
      await runContextualQueries(
        base.filter((e) => {
          if (e.category !== "stays") return true;
          const s = e.input as StaySearchInput;
          return !s.minRatesOnly && !s.aiSearch && !s.hotelIds?.length;
        }),
        activePlan,
        profile,
        userText,
      );
      const collected = context.collected.slice(start).filter((e) => e.category === category);
      const store: CategoryStore = { hash, plan: activePlan, entries: uniqueEntries(collected) };
      if (store.entries.length) {
        await writePrefetch(storeKey(id, category), store);
        stores[category] = store;
        all.push(...collected);
      }
    }

    if (!plan) return;
    const lockedHash = prefetchHash(locked);
    const previous = await readPrefetch<PrefetchSnapshot>(snapshotKey(id));
    if (!dateRows.size && previous?.lockedHash === lockedHash) {
      for (const row of previous.dateMatrix || []) dateRows.set(row.depart + "|" + row.return, row);
    }
    const dateMatrix = [...dateRows.values()];
    // Save search state first so a failed AI call does not lose the provider results.
    await writePrefetch(snapshotKey(id), {
      dateMatrix,
      lockedHash,
      stores,
      userText,
      profile,
      analysis: previous?.lockedHash === lockedHash ? previous.analysis : null,
    } satisfies PrefetchSnapshot);

    const data = collectSearchData(all, profile);
    if (!data.flights.length && !data.stays.length) {
      await writePrefetch(snapshotKey(id), { dateMatrix, lockedHash, stores, userText, profile, analysis: null } satisfies PrefetchSnapshot);
      return;
    }
    const analysis = await analyzeOptions({ id, lockedHash, data, profile, userText, plan, previous: previous?.analysis || null });
    await writePrefetch(snapshotKey(id), { dateMatrix, lockedHash, stores, userText, profile, analysis } satisfies PrefetchSnapshot);
  });
}

export async function loadPrefetchSnapshot(id: string): Promise<PrefetchSnapshot | null> {
  return readPrefetch<PrefetchSnapshot>(snapshotKey(id));
}

export async function loadCategoryStores(id: string): Promise<Partial<Record<PrefetchCategory, CategoryStore>>> {
  const [flights, stays] = await Promise.all([
    readPrefetch<CategoryStore>(storeKey(id, "flights")),
    readPrefetch<CategoryStore>(storeKey(id, "stays")),
  ]);
  return {
    ...(flights?.entries.length ? { flights } : {}),
    ...(stays?.entries.length ? { stays } : {}),
  };
}

/** Compact model input: counts, real price spread, and only the AI-selected options. */
export function marketSummaryFor(snapshot: PrefetchSnapshot | null): Record<string, unknown> | null {
  const a = snapshot?.analysis;
  if (!a) return null;
  const curated = new Map(a.curated.map((c) => [c.category + ":" + c.id, c.reason]));
  const picks = a.curated.length
    ? a.selected.filter((s) => curated.has(s.category + ":" + s.id))
    : a.selected;
  return {
    counts: a.counts,
    market: a.market,
    picks: picks.map((s) => {
      const { id: _id, ...details } = s.details;
      void _id;
      return {
        category: s.category,
        ...details,
        reason: curated.get(s.category + ":" + s.id) || s.reason,
      };
    }),
  };
}

/** Bind a guest prefetch session to the first signed-in traveler who carries its draft. */
export async function claimPrefetch(id: string, userId: string | null | undefined): Promise<boolean> {
  const key = "intake-prefetch:" + id + ":owner";
  const owner = await readPrefetch<{ userId: string }>(key);
  if (owner && owner.userId !== userId) return false;
  if (!owner && userId) await writePrefetch(key, { userId });
  return true;
}

function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (s: string | null | undefined) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(",")[0]!.trim();
  return Boolean(norm(a)) && norm(a) === norm(b);
}

function samePlace(a: TripQueryPlan["origin"], b: TripQueryPlan["origin"]): boolean {
  if (a.duffel?.iataCode && b.duffel?.iataCode) return a.duffel.iataCode === b.duffel.iataCode;
  if (a.nuitee?.placeId && b.nuitee?.placeId) return a.nuitee.placeId === b.nuitee.placeId;
  return sameText(a.raw, b.raw);
}

/**
 * The final parser can phrase the same trip differently. When the locked trip is unchanged,
 * align provider-search details with the prefetched plan so the build reads that cache.
 */
export function alignPlanWithPrefetch(
  plan: TripQueryPlan,
  stores: Partial<Record<PrefetchCategory, CategoryStore>>,
): TripQueryPlan {
  const flights = stores.flights?.plan;
  const stays = stores.stays?.plan;
  const matchesTrip = (p: TripQueryPlan | undefined): p is TripQueryPlan =>
    Boolean(
      p &&
      samePlace(p.destination, plan.destination) &&
      p.dates.anchorDepart === plan.dates.anchorDepart &&
      p.dates.anchorReturn === plan.dates.anchorReturn &&
      p.party.travelers === plan.party.travelers &&
      JSON.stringify(p.party.childrenAges) === JSON.stringify(plan.party.childrenAges),
    );
  const next = structuredClone(plan);
  if (matchesTrip(stays)) {
    next.destination = structuredClone(stays.destination);
    next.currency = stays.currency;
    next.party = structuredClone(stays.party);
    next.origin = samePlace(stays.origin, plan.origin) || !plan.origin.duffel
      ? structuredClone(stays.origin)
      : next.origin;
    if (!samePlace(stays.origin, plan.origin) && plan.origin.duffel && sameText(stays.origin.raw, "Flexible departure")) {
      // Stays searched before an origin was known used a nationality fallback; keep it below.
    }
  }
  if (matchesTrip(flights) && samePlace(flights.origin, plan.origin)) {
    next.origin = structuredClone(flights.origin);
    next.destination = structuredClone(flights.destination);
    if (!matchesTrip(stays)) {
      if (flights.party.adults === plan.party.adults) {
        next.party.adults = flights.party.adults;
      }
    }
  }
  const dated = matchesTrip(flights) ? flights : matchesTrip(stays) ? stays : null;
  if (!next.dates.system && dated?.dates.system) {
    next.dates.system = structuredClone(dated.dates.system);
  }
  return next;
}

/** Finish a build using cached searches and the same analysis pipeline. */
export async function finalizePrefetchedBuild(input: {
  context: PrefetchContext;
  result: import("@/lib/ai/search-orchestrator").OrchestratorResult;
  profile: TripProfile;
  stores: Partial<Record<PrefetchCategory, CategoryStore>>;
  reuseSnapshot: PrefetchSnapshot | null;
}) {
  const { context, result, profile, stores } = input;
  const plan = result.plan;
  const cachedSnapshot = input.reuseSnapshot;
  const userText = cachedSnapshot?.userText || "";

  const isSame = (store: CategoryStore | undefined) => {
    if (!store) return false;
    const p = store.plan;
    return samePlace(p.destination, plan.destination) &&
      p.dates.anchorDepart === plan.dates.anchorDepart &&
      p.dates.anchorReturn === plan.dates.anchorReturn &&
      p.party.travelers === plan.party.travelers;
  };

  const entries: Array<Pick<Collected, "category" | "input" | "data">> = [];
  // Prefer the stored order so unchanged data produces the same analysis input.
  for (const category of ["flights", "stays"] as const) {
    const store = stores[category];
    if (!isSame(store)) continue;
    if (category === "flights" && !samePlace(store!.plan.origin, plan.origin)) continue;
    const values = await Promise.all(store!.entries.map(async (entry) => {
      const cached = await readPrefetch<{ data: unknown }>(entry.key);
      return cached ? { category: entry.category, input: entry.input, data: cached.data, key: entry.key } : null;
    }));
    for (const v of values) if (v) entries.push(v);
  }
  const seen = new Set(entries.map((e) => (e as Collected).key));
  for (const e of context.collected) {
    if (!seen.has(e.key)) {
      seen.add(e.key);
      entries.push(e);
    }
  }

  const data = collectSearchData(entries, profile);
  if (!data.flights.length && !data.stays.length) return { analysis: null, reusedAnalysis: false };

  const mergedProfile: TripProfile = { ...profile, prefetchId: context.id };
  const preferences = analysisPreferences(mergedProfile, userText);
  const previous = cachedSnapshot?.analysis;
  let analysis: AnalysisResult;
  let reusedAnalysis = false;
  try {
    const matchingStores = Object.values(stores).filter((s): s is CategoryStore => Boolean(s));
    if (previous && matchingStores.length > 0 && matchingStores.every((s) => isSame(s))) {
      const clean = prepareOptions(data, mergedProfile, userText, plan);
      const availableFlights = new Set(data.flights.filter((f) => !f.expiresAt || Date.parse(f.expiresAt) > Date.now()).map((f) => f.id));
      const availableStays = new Set(clean.stays.map((s) => s.stay.hotelId));
      const eligibleFlights = new Set(clean.flights.map((f) => f.id));
      const valid = (x: { id: string; category: "flights" | "stays" }) =>
        x.category === "flights"
          ? availableFlights.has(x.id) && eligibleFlights.has(x.id)
          : availableStays.has(x.id);
      const selected = previous.selected.filter(valid);
      const curated = previous.curated.filter(valid);
      if (selected.length) {
        // analyzeOptions decides: unchanged or trivial delta reuses, a material change re-analyzes within budget.
        analysis = await analyzeOptions({
          id: context.id, lockedHash: previous.lockedHash, data, profile: mergedProfile, userText, plan,
          previous: { ...previous, selected, curated }, scope: "build",
        });
        reusedAnalysis = Boolean(analysis.reused);
      } else {
        analysis = await analyzeOptions({
          id: context.id, lockedHash: prefetchHash({ stores: Object.values(stores).map((s) => s?.hash), dates: plan.dates }),
          data, profile: mergedProfile, userText, plan,
        });
      }
    } else {
      const lockedHash = cachedSnapshot && Object.keys(stores).length
        ? cachedSnapshot.lockedHash
        : prefetchHash({ origin: plan.origin.raw, destination: plan.destination.raw, dates: plan.dates, party: plan.party });
      analysis = await analyzeOptions({ id: context.id, lockedHash, data, profile: mergedProfile, userText, plan, previous: previous || null, scope: "build" });
    }
  } catch (error) {
    console.warn("[travis/intake-prefetch] final analysis failed", error instanceof Error ? error.message : "unknown");
    return { analysis: null, reusedAnalysis: false };
  }

  const picks = analysis.curated.length ? analysis.curated : analysis.selected.map((s) => ({
    id: s.id, category: s.category, reason: s.reason,
  }));
  const anchor = plan.dates.matrix.find((d) => d.isAnchor) || plan.dates.matrix[0];
  const flightById = new Map(data.flights.map((f) => [f.id, f]));
  const stayById = new Map<string, NormalizedStayOption>();
  for (const s of data.stays) if (!stayById.has(s.stay.hotelId) || s.checkin === anchor?.depart) stayById.set(s.stay.hotelId, s.stay);

  const anchorFlights = new Set((anchor && result.flightsByDate[anchor.id] || []).map((f) => f.id));
  const flightPicks = picks.filter((p) => p.category === "flights").flatMap((p) => {
    const f = flightById.get(p.id);
    if (!f) return [];
    const departure = f.slices[0]?.segments?.[0]?.departingAt?.slice(0, 10);
    return anchorFlights.has(f.id) || (anchor && departure === anchor.depart) ? [f] : [];
  });
  if (flightPicks.length && !profile.skippedCategories?.includes("flights")) {
    result.recommendations.flights.best_overall = flightPicks.slice(0, 3);
  }

  const style = (picksForCity: typeof picks) => picksForCity.flatMap((p) => {
    if (p.category !== "stays") return [];
    const s = stayById.get(p.id);
    return s ? [{ ...s, whyThisPick: p.reason }] : [];
  });
  const stayPicks = style(picks);
  if (stayPicks.length && !profile.skippedCategories?.includes("stays")) {
    const firstCityStays = result.recommendations.cities?.length
      ? stayPicks.filter((s) => {
          const firstIds = new Set((anchor && result.staysByDate[anchor.id] || []).map((x) => x.hotelId));
          return firstIds.has(s.hotelId) || data.stays.some((d) => d.stay.hotelId === s.hotelId && d.checkin === result.recommendations.cities![0]!.plan.dates.anchorDepart);
        })
      : stayPicks;
    if (firstCityStays.length) result.recommendations.stays.best_overall = firstCityStays.slice(0, 3);

    for (const city of result.recommendations.cities || []) {
      const name = (city.plan.destination.raw || city.plan.destination.label).toLowerCase();
      const cityPicks = picks.filter((p) => p.category === "stays").flatMap((p) => {
        const match = data.stays.find((d) =>
          d.stay.hotelId === p.id &&
          d.checkin === city.plan.dates.anchorDepart &&
          d.checkout === city.plan.dates.anchorReturn,
        );
        if (!match) return [];
        const actualCity = (match.stay.city || "").toLowerCase();
        if (actualCity && name && !actualCity.includes(name) && !name.includes(actualCity) &&
            !foldCity(city.plan.destination.label).includes(foldCity(actualCity))) return [];
        return [{ ...match.stay, whyThisPick: p.reason }];
      });
      if (cityPicks.length) city.stays.best_overall = cityPicks.slice(0, 3);
    }
  }

  // Tag every recommended flight and stay with its AI fit rank and grounded reason,
  // so Explore and the trip chat can order by AI fit. Legacy order stays when there is no analysis.
  const shortReason = (reason: string) => reason.replace(/\u2014/g, ",").replace(/\s+/g, " ").trim().slice(0, 140);
  const rankOf = new Map<string, { rank: number; reason: string }>();
  const curatedKeys = new Set(picks.map((p) => p.category + ":" + p.id));
  picks.forEach((p, i) => rankOf.set(p.category + ":" + p.id, { rank: i, reason: shortReason(p.reason) }));
  [...analysis.selected].sort((a, b) => b.fit - a.fit).forEach((s) => {
    const k = s.category + ":" + s.id;
    if (!curatedKeys.has(k)) rankOf.set(k, { rank: picks.length + rankOf.size, reason: shortReason(s.reason) });
  });
  const tagFlight = <T extends { id: string }>(f: T): T => {
    const hit = rankOf.get("flights:" + f.id);
    return hit ? { ...f, aiRank: hit.rank, aiReason: hit.reason } : f;
  };
  const tagStay = <T extends { hotelId: string }>(s: T): T => {
    const hit = rankOf.get("stays:" + s.hotelId);
    return hit ? { ...s, aiRank: hit.rank, aiReason: hit.reason, whyThisPick: hit.reason } : s;
  };
  if (rankOf.size) {
    const fb = result.recommendations.flights as unknown as Record<string, Array<{ id: string }>>;
    for (const k of Object.keys(fb)) if (Array.isArray(fb[k])) fb[k] = fb[k]!.map(tagFlight);
    const sb = result.recommendations.stays as unknown as Record<string, Array<{ hotelId: string }>>;
    for (const k of Object.keys(sb)) if (Array.isArray(sb[k])) sb[k] = sb[k]!.map(tagStay);
    for (const city of result.recommendations.cities || []) {
      const cb = city.stays as unknown as Record<string, Array<{ hotelId: string }>>;
      for (const k of Object.keys(cb)) if (Array.isArray(cb[k])) cb[k] = cb[k]!.map(tagStay);
    }
    if (result.recommendations.legFlights?.length) {
      result.recommendations.legFlights = result.recommendations.legFlights.map((item) => {
        const hit = rankOf.get("flights:" + String(item.externalId || ""));
        if (!hit) return item;
        const ui = (item.metadata.ui || {}) as Record<string, unknown>;
        return { ...item, metadata: { ...item.metadata, aiRank: hit.rank, aiReason: hit.reason, ui: { ...ui, aiRank: hit.rank, aiReason: hit.reason } } };
      });
    }
    if (result.recommendations.dateOptionFlights?.length) {
      result.recommendations.dateOptionFlights = result.recommendations.dateOptionFlights.map((alt) => ({
        ...alt,
        items: alt.items.map((item) => {
          const hit = rankOf.get("flights:" + String(item.externalId || ""));
          if (!hit) return item;
          const ui = (item.metadata.ui || {}) as Record<string, unknown>;
          return { ...item, metadata: { ...item.metadata, aiRank: hit.rank, aiReason: hit.reason, ui: { ...ui, aiRank: hit.rank, aiReason: hit.reason } } };
        }),
      }));
    }
  }

  if (result.recommendations.legFlights?.length) {
    const order = new Map(picks.filter((p) => p.category === "flights").map((p, i) => [p.id, i]));
    result.recommendations.legFlights = [...result.recommendations.legFlights].sort((a, b) =>
      (order.get(String(a.externalId || "")) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(String(b.externalId || "")) ?? Number.MAX_SAFE_INTEGER),
    );
  }

  return { analysis, reusedAnalysis };
}

function foldCity(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Profile used for the background analysis, retained with the prefetch session. */
export function prefetchSnapshotProfile(
  stores: Partial<Record<PrefetchCategory, CategoryStore>>,
  plan: TripQueryPlan,
  snapshot?: PrefetchSnapshot | null,
): TripProfile {
  void stores;
  if (snapshot?.profile) return snapshot.profile;
  return {
    ...createEmptyTripProfile(),
    origin: plan.origin.raw,
    destination: plan.destination.raw,
    dates: { start: plan.dates.anchorDepart, end: plan.dates.anchorReturn },
    attendees: {
      travelerCount: plan.party.travelers,
      adults: plan.party.adults,
      childrenAges: plan.party.childrenAges,
    },
    vibe: plan.vibe[0],
    preferredArea: plan.stays.neighborhoods[0],
  };
}
