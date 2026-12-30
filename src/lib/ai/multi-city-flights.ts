import { addDaysIso, currentDate, proposedDateFloor } from "@/lib/brain/dates";
/**
 * Multi-city flights: combined Duffel offer_requests (view=itineraries, include_split_ticket=true)
 * returning both whole-route single_ticket offers and per-leg split_ticket one-way offers,
 * across flexible sample dates spread across the traveler's range.
 */
import { resolveLocation } from "@/lib/ai/search-orchestrator";
import { createDateSearchRound, searchDatePair, type DateSearchRound } from "@/lib/brain/query-planner";
import { currentPrefetchContext } from "@/lib/cache/intake-prefetch-cache";
import { buildCityItinerary, cityName, isMultiCity, legsForStops, normalizeCityStops, returnsHome } from "@/lib/ai/multi-city";
import { rankFlightOffers } from "@/lib/ai/trip-planner";
import type { TripQueryPlan } from "@/lib/ai/trip-planner";
import type { TripProfile } from "@/lib/ai/trip-profile";
import { isFreeCancel, searchMultiCityFlights, type NormalizedFlightOffer } from "@/lib/providers/duffel";
import { recommendationsToExploreItems, type ExploreItemInsert } from "@/lib/trips/explore-persist";

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const addDays = addDaysIso;

export type RouteLeg = { index: number; origin: string; destination: string; date: string };
export type FlightLegTag = { index: number; count: number; origin: string; destination: string; date: string; shiftDays: number };

type PlanLike = TripQueryPlan & {
  flightType?: string;
  flightLegs?: Array<{ origin?: string; destination?: string; date?: string }>;
  cityStops?: Array<{ city?: string; nights?: number; area?: string }>;
  cityItinerary?: Array<{ city: string; checkIn: string; checkOut: string; nights: number }>;
};

/** Legs of a multi-city plan: home to each city, then home again if the trip returns. */
export function routeLegsOfPlan(plan: TripQueryPlan): RouteLeg[] {
  const p = plan as PlanLike;
  if (!isMultiCity(p.flightType)) return [];
  const home = cityName(p.origin.raw || p.origin.label);
  if (!home || /^flexible/i.test(p.origin.raw)) return [];
  const stops = normalizeCityStops(p.cityStops, p.flightLegs, home);
  if (stops.length < 2) return [];
  const itinerary = Array.isArray(p.cityItinerary) && p.cityItinerary.length >= 2
    ? p.cityItinerary
    : buildCityItinerary({ stops, legs: p.flightLegs, start: p.dates.anchorDepart, end: p.dates.anchorReturn });
  const legs = legsForStops(itinerary, home, returnsHome(p.flightLegs, home));
  return legs
    .filter((l) => l.origin && l.destination && l.date && ISO.test(l.date))
    .map((l, index) => ({ index, origin: l.origin!, destination: l.destination!, date: l.date! }));
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Month named in the traveler's date label ("October 2027"), as an inclusive ISO range. */
export function monthRangeFromText(text: string, yearHint: string): { start: string; end: string } | null {
  const t = String(text || "").toLowerCase();
  for (const [i, m] of MONTHS.entries()) {
    const re = new RegExp(`\\b${m}\\b(?:\\s+(\\d{4}))?`);
    const hit = re.exec(t);
    if (!hit) continue;
    // "may" as a verb is not a month.
    if (m === "may" && !hit[1] && !/\b(in|for|early|mid|late)\s+may\b/.test(t)) continue;
    const year = hit[1] || yearHint.slice(0, 4);
    const mm = String(i + 1).padStart(2, "0");
    const last = new Date(Date.UTC(Number(year), i + 1, 0)).getUTCDate();
    return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(last).padStart(2, "0")}` };
  }
  return null;
}

/**
 * Day shifts for flexible dates: spreads ~3 sample dates across the feasible range
 * (e.g. a full month like "October 2027"), kept after today and covering locked events.
 * Strict dates return [0] only.
 */
export function flexibleShifts(input: {
  start: string;
  end: string;
  strict: boolean;
  range?: { start: string; end: string } | null;
  pinned?: string[];
  count?: number;
}): number[] {
  if (input.strict) return [0];
  const count = Math.max(1, input.count ?? 3);
  const today = currentDate();
  const floor = proposedDateFloor(input.start, today);
  const pinned = (input.pinned || []).filter((d) => ISO.test(d) && d >= input.start && d <= input.end);

  const isValid = (s: number) => {
    const ns = addDays(input.start, s);
    const ne = addDays(input.end, s);
    if (ns <= today || (ns < floor && s !== 0)) return false;
    if (input.range && (ns < input.range.start || ns > input.range.end || ne > input.range.end)) return false;
    if (!pinned.every((d) => d >= ns && d <= ne)) return false;
    return true;
  };

  if (input.range) {
    const startMs = Date.parse(`${input.start}T00:00:00Z`);
    const rangeStartMs = Date.parse(`${input.range.start}T00:00:00Z`);
    const rangeEndMs = Date.parse(`${input.range.end}T00:00:00Z`);
    const minShift = Math.max(-45, Math.floor((rangeStartMs - startMs) / DAY));
    const maxShift = Math.min(45, Math.ceil((rangeEndMs - startMs) / DAY));
    const feasible: number[] = [];
    for (let s = minShift; s <= maxShift; s++) {
      if (isValid(s)) feasible.push(s);
    }
    if (feasible.length) {
      if (feasible.length <= count) return feasible;
      // Spread sample shifts evenly across the feasible window, keeping 0 when valid.
      const picked = new Set<number>();
      if (feasible.includes(0)) picked.add(0);
      for (let i = 0; i < count; i++) {
        const idx = count === 1 ? 0 : Math.round((i * (feasible.length - 1)) / (count - 1));
        picked.add(feasible[idx]!);
      }
      // If adding 0 gave count + 1, drop the non-zero shift closest to 0.
      if (picked.size > count) {
        const nonZero = [...picked].filter((s) => s !== 0).sort((a, b) => Math.abs(a) - Math.abs(b));
        if (nonZero.length) picked.delete(nonZero[0]!);
      }
      return [...picked].sort((a, b) => a - b);
    }
  }

  // No explicit range: prefer a wider spread (-3, +3) before falling back to tighter shifts.
  const candidates = [0, -3, 3, -2, 2, -5, 5, -1, 1, -4, 4, -6, 6, -7, 7];
  const out: number[] = [];
  for (const s of candidates) {
    if (out.length >= count) break;
    if (isValid(s)) out.push(s);
  }
  return out.length ? out.sort((a, b) => a - b) : [0];
}

function durationMinutes(offer: NormalizedFlightOffer): number {
  const iso = offer.slices[0]?.duration || offer.duration || "";
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(iso);
  if (!m) return Number.MAX_SAFE_INTEGER;
  return Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

function dayLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

async function iataOf(name: string, cache: Map<string, Promise<string | null>>): Promise<string | null> {
  const key = name.trim().toLowerCase();
  if (!cache.has(key)) {
    cache.set(key, resolveLocation(name, "flight_destination").then((r) => r.duffel?.iataCode ?? null).catch(() => null));
  }
  return cache.get(key)!;
}

/** Pick up to `limit` diverse offers, guaranteeing best_overall, cheapest, and fastest_nonstop are represented. */
function selectDiverseOffers(
  ranked: ReturnType<typeof rankFlightOffers>,
  limit: number,
): NormalizedFlightOffer[] {
  const buckets = [
    ranked.best_overall,
    ranked.cheapest,
    ranked.fastest_nonstop,
    ranked.best_refundable_value,
  ];
  const seen = new Set<string>();
  const chosen: NormalizedFlightOffer[] = [];
  // Round-robin across buckets so cheapest and fastest are never starved by best_overall.
  const maxDepth = Math.max(0, ...buckets.map((b) => b.length));
  for (let depth = 0; depth < maxDepth && chosen.length < limit; depth++) {
    for (const bucket of buckets) {
      if (chosen.length >= limit) break;
      const o = bucket[depth];
      if (!o || seen.has(o.id)) continue;
      seen.add(o.id);
      chosen.push(o);
    }
  }
  return chosen;
}

export type LegFlightSearch = {
  items: ExploreItemInsert[];
  legs: RouteLeg[];
  shifts: number[];
  calls: number;
  status: Array<{ leg: number; shift: number; offers: number; error?: string }>;
};

/**
 * Search a multi-city route using Duffel's combined offer request
 * (all slices, include_split_ticket=true, view=itineraries) for each date shift in parallel.
 * Returns per-leg split-ticket cards plus whole-route single-ticket cards when available.
 */
export async function searchMultiCityLegFlights(input: {
  plan: TripQueryPlan;
  legs: RouteLeg[];
  shifts: number[];
  hideTestInventory?: boolean;
  perSearch?: number;
  maxConnections?: number | null;
  round?: DateSearchRound;
}): Promise<LegFlightSearch> {
  const { plan, legs } = input;
  const perSearch = input.perSearch ?? 3;
  const maxConnections =
    typeof input.maxConnections === "number"
      ? input.maxConnections
      : plan.flights.maxConnections ?? undefined;

  const cache = new Map<string, Promise<string | null>>();
  const codes = await Promise.all(legs.map(async (l) => {
    const [o, d] = await Promise.all([iataOf(l.origin, cache), iataOf(l.destination, cache)]);
    return { o, d };
  }));

  const passengers = [
    ...Array.from({ length: Math.max(1, plan.party.adults) }, () => ({ type: "adult" as const })),
    ...(plan.party.childrenAges || []).map((age) => ({ age })),
  ];

  const validSlices = codes.every((c) => c.o && c.d && c.o !== c.d);
  const status: LegFlightSearch["status"] = [];

  if (!validSlices) {
    for (const shift of input.shifts) {
      for (const leg of legs) {
        status.push({ leg: leg.index, shift, offers: 0, error: "airport unresolved" });
      }
    }
    return { items: [], legs, shifts: input.shifts, calls: 0, status };
  }

  const round = input.round || createDateSearchRound(currentPrefetchContext()?.id || "trip-" + plan.tripId);
  // One combined Duffel offer_request per date shift (covers all legs + single-ticket + split-ticket).
  const shiftResults = await Promise.all(
    input.shifts.map(async (shift) => {
      const slices = legs.map((leg, li) => ({
        origin: codes[li]!.o!,
        destination: codes[li]!.d!,
        departureDate: addDays(leg.date, shift),
      }));
      try {
        const multiInput = {
          slices,
          passengers,
          cabinClass: plan.flights.cabinClass,
          maxConnections,
        };
        const res = await searchDatePair(
          round,
          "flights",
          { depart: slices[0]!.departureDate, return: slices[slices.length - 1]!.departureDate },
          multiInput,
          () => searchMultiCityFlights(multiInput),
        );
        const singleTickets = input.hideTestInventory
          ? res.singleTickets.filter((o) => !o.isTestInventory)
          : res.singleTickets;
        const splitBySlice = res.splitBySlice.map((list) =>
          input.hideTestInventory ? list.filter((o) => !o.isTestInventory) : list,
        );
        for (const [li, leg] of legs.entries()) {
          const count = (splitBySlice[li]?.length ?? 0) + singleTickets.length;
          status.push({ leg: leg.index, shift, offers: count });
        }
        return { shift, slices, singleTickets, splitBySlice, error: null as string | null };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        for (const leg of legs) {
          status.push({ leg: leg.index, shift, offers: 0, error: msg });
        }
        return {
          shift,
          slices,
          singleTickets: [] as NormalizedFlightOffer[],
          splitBySlice: legs.map(() => [] as NormalizedFlightOffer[]),
          error: msg,
        };
      }
    }),
  );

  type PickedLeg = { leg: RouteLeg; shift: number; date: string; offer: NormalizedFlightOffer };
  const pickedLegs: PickedLeg[] = [];
  type PickedSingle = { shift: number; startDate: string; endDate: string; offer: NormalizedFlightOffer };
  const pickedSingles: PickedSingle[] = [];

  for (const sr of shiftResults) {
    // Per-leg split tickets
    for (const [li, leg] of legs.entries()) {
      const date = addDays(leg.date, sr.shift);
      const ranked = rankFlightOffers(sr.splitBySlice[li] ?? [], {
        hideTestInventory: input.hideTestInventory,
        maxConnections: maxConnections ?? null,
      });
      const chosen = selectDiverseOffers(ranked, perSearch);
      for (const offer of chosen) {
        pickedLegs.push({ leg, shift: sr.shift, date, offer });
      }
    }
    // Whole-route single tickets
    if (sr.singleTickets.length) {
      const rankedSingles = rankFlightOffers(sr.singleTickets, {
        hideTestInventory: input.hideTestInventory,
        maxConnections: maxConnections ?? null,
      });
      const chosenSingles = selectDiverseOffers(rankedSingles, 2);
      const startDate = addDays(legs[0]!.date, sr.shift);
      const endDate = addDays(legs[legs.length - 1]!.date, sr.shift);
      for (const offer of chosenSingles) {
        pickedSingles.push({ shift: sr.shift, startDate, endDate, offer });
      }
    }
  }

  // Badges compare split offers within one leg, across its date options.
  const badges = new Map<PickedLeg, string[]>();
  for (const leg of legs) {
    const group = pickedLegs.filter((p) => p.leg.index === leg.index);
    if (!group.length) continue;
    const price = (p: PickedLeg) => Number(p.offer.totalAmount);
    const cheapest = [...group].sort((a, b) => price(a) - price(b))[0]!;
    const fastest = [...group].sort((a, b) => durationMinutes(a.offer) - durationMinutes(b.offer) || price(a) - price(b))[0]!;
    const best = [...group].sort((a, b) => {
      const score = (p: PickedLeg) => price(p) + durationMinutes(p.offer) * 0.5 + (p.offer.slices[0]?.stops ?? 0) * 60;
      return score(a) - score(b);
    })[0]!;
    for (const p of group) badges.set(p, []);
    if (group.length > 1) {
      badges.get(best)!.push("Best");
      if (cheapest !== best) badges.get(cheapest)!.push("Cheapest");
      else badges.get(best)!.push("Cheapest");
      if (fastest !== best && fastest !== cheapest) badges.get(fastest)!.push("Fastest");
      else if (fastest === best && !badges.get(best)!.includes("Fastest") && group.every((p) => durationMinutes(p.offer) >= durationMinutes(fastest.offer))) badges.get(best)!.push("Fastest");
    }
    for (const p of group) {
      if (isFreeCancel(p.offer.conditions.refundBeforeDeparture)) badges.get(p)!.push("Free Cancel");
    }
  }

  const items: ExploreItemInsert[] = [];
  const seenKeys = new Set<string>();

  // 1. Whole-route single-ticket items (labeled as One Ticket)
  for (const s of pickedSingles) {
    const key = `single:${s.startDate}:${s.offer.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const singlePlan = {
      ...plan,
      dates: {
        ...plan.dates,
        anchorDepart: s.startDate,
        anchorReturn: s.endDate,
        matrix: [{ id: s.shift === 0 ? "d0" : `alt-${s.startDate}`, depart: s.startDate, nights: Math.max(1, Math.round((Date.parse(`${s.endDate}T00:00:00Z`) - Date.parse(`${s.startDate}T00:00:00Z`)) / DAY)), return: s.endDate, isAnchor: true, offsetDays: s.shift }],
      },
    } as TripQueryPlan;
    const built = recommendationsToExploreItems({
      plan: singlePlan,
      recommendations: {
        flights: { best_overall: [s.offer], cheapest: [], fastest_nonstop: [], best_refundable_value: [] },
        stays: { best_overall: [], cheapest: [], best_refundable_value: [] },
        places: [],
        friendPicks: [],
        diningHandoffs: [],
        perPerson: { cheapestFlight: null, cheapestStay: null, tripEstimate: null },
      },
      dateMatrix: [],
      advocacyHighlights: [],
    } as never).filter((i) => i.category === "flight");
    const item = built[0];
    if (!item) continue;
    const ui = (item.metadata.ui || {}) as Record<string, unknown>;
    const rankBadges = ["One Ticket", ...(isFreeCancel(s.offer.conditions.refundBeforeDeparture) ? ["Free Cancel"] : [])];
    const routeLabel = legs.map((l) => l.origin).concat(legs[legs.length - 1]!.destination).join(" -> ");
    item.metadata = {
      ...item.metadata,
      ticketType: "single_ticket",
      oneTicket: true,
      shiftDays: s.shift,
      buckets: ["best_overall"],
      ui: {
        ...ui,
        id: `${s.offer.id}-single-${s.startDate}`,
        flightType: "multi_city",
        oneWay: false,
        oneTicket: true,
        ticketType: "single_ticket",
        fareNote: `One ticket (${legs.length} legs: ${routeLabel})`,
        dates: `${dayLabel(s.startDate)} - ${dayLabel(s.endDate)}`,
        dateKey: s.shift === 0 ? "d0" : `alt-${s.startDate}`,
        rankBadges,
        buckets: ["best_overall"],
      },
    };
    items.push(item);
  }

  // 2. Per-leg split-ticket items (preserving existing flightLeg grouping)
  for (const p of pickedLegs) {
    const key = `${p.leg.index}:${p.date}:${p.offer.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const legPlan = {
      ...plan,
      dates: { ...plan.dates, anchorDepart: p.date, anchorReturn: p.date, matrix: [{ id: p.shift === 0 ? "d0" : `alt-${p.date}`, depart: p.date, nights: 1, return: p.date, isAnchor: true, offsetDays: p.shift }] },
    } as TripQueryPlan;
    const built = recommendationsToExploreItems({
      plan: legPlan,
      recommendations: {
        flights: { best_overall: [p.offer], cheapest: [], fastest_nonstop: [], best_refundable_value: [] },
        stays: { best_overall: [], cheapest: [], best_refundable_value: [] },
        places: [],
        friendPicks: [],
        diningHandoffs: [],
        perPerson: { cheapestFlight: null, cheapestStay: null, tripEstimate: null },
      },
      dateMatrix: [],
      advocacyHighlights: [],
    } as never).filter((i) => i.category === "flight");
    const item = built[0];
    if (!item) continue;
    const ui = (item.metadata.ui || {}) as Record<string, unknown>;
    const tag: FlightLegTag = { index: p.leg.index, count: legs.length, origin: p.leg.origin, destination: p.leg.destination, date: p.date, shiftDays: p.shift };
    const rankBadges = badges.get(p) || [];
    const buckets = rankBadges.filter((b) => b !== "Free Cancel").map((b) => (b === "Best" ? "best_overall" : b === "Cheapest" ? "cheapest" : "fastest_nonstop"));
    item.metadata = {
      ...item.metadata,
      ticketType: "split_ticket",
      buckets,
      flightLeg: tag,
      ui: {
        ...ui,
        id: `${p.offer.id}-leg${p.leg.index}-${p.date}`,
        flightType: "one_way",
        oneWay: true,
        ticketType: "split_ticket",
        dates: dayLabel(p.date),
        dateKey: p.shift === 0 ? "d0" : `alt-${p.date}`,
        flightLeg: tag,
        rankBadges,
        buckets,
      },
    };
    items.push(item);
  }

  items.sort((a, b) => {
    const aSingle = a.metadata.oneTicket ? -1 : 0;
    const bSingle = b.metadata.oneTicket ? -1 : 0;
    if (aSingle !== bSingle) return aSingle - bSingle;
    const la = a.metadata.flightLeg as FlightLegTag | undefined;
    const lb = b.metadata.flightLeg as FlightLegTag | undefined;
    if (la && lb) return la.index - lb.index || la.date.localeCompare(lb.date) || (a.priceMinor ?? 0) - (b.priceMinor ?? 0);
    return (a.priceMinor ?? 0) - (b.priceMinor ?? 0);
  });

  return { items, legs, shifts: input.shifts, calls: input.shifts.length, status };
}

/** Multi-city route for an existing trip, from its stored plan and profile. */
export function routeLegsOfTrip(meta: Record<string, unknown>, profile: TripProfile): { plan: PlanLike; legs: RouteLeg[] } | null {
  const plan = meta.plan as PlanLike | undefined;
  if (!plan?.dates?.anchorDepart) return null;
  const flightType = plan.flightType || profile.flightType;
  if (!isMultiCity(flightType)) return null;
  const merged = {
    ...plan,
    flightType,
    flightLegs: plan.flightLegs?.length ? plan.flightLegs : profile.flightLegs,
    cityStops: plan.cityStops?.length ? plan.cityStops : profile.cityStops,
    origin: { ...plan.origin, raw: plan.origin?.raw || profile.origin || "" },
  } as PlanLike;
  const legs = routeLegsOfPlan(merged as TripQueryPlan);
  return legs.length >= 2 ? { plan: merged, legs } : null;
}
