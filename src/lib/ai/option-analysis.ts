
import { z } from "zod";
import { generateStructured, type TokenUsage } from "@/lib/ai/gateway";
import { modelsForRole } from "@/lib/ai/model-router";
import { detectDietaryProfiles } from "@/lib/ai/taste-engine";
import { dedupePrefetchJob, prefetchHash, readPrefetch, writePrefetch } from "@/lib/cache/intake-prefetch-cache";
import { analysisPreferences, logGate, preferenceDelta } from "@/lib/ai/query-gate";
import { diversifyCuratedPicks } from "@/lib/brain/curator";
import type { FeedbackState } from "@/lib/brain/feedback";
import type { TripProfile, DecisionInsight } from "@/lib/ai/trip-profile";
import type { TripQueryPlan } from "@/lib/ai/schemas";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";
import type { NormalizedStayOption } from "@/lib/providers/nuitee";

export const ANALYSIS_BATCH_SIZE = 250;
/** At most this many analysis chunks per category; rows beyond are pre-screened deterministically. */
export const ANALYSIS_MAX_CHUNKS_PER_CATEGORY = 2;
export const ANALYSIS_PRESCREEN_LIMIT = ANALYSIS_BATCH_SIZE * ANALYSIS_MAX_CHUNKS_PER_CATEGORY;

export type SearchData = {
  flights: NormalizedFlightOffer[];
  stays: Array<{ stay: NormalizedStayOption; checkin?: string; checkout?: string }>;
};

type FactValue = string | number | boolean | null;
type PriceStats = {
  currency: string;
  count: number;
  cheapest: number;
  median: number;
  highest: number;
};
type Row = {
  key: string;
  id: string;
  category: "flights" | "stays";
  price: number;
  currency: string;
  line: string;
  fields: Record<string, FactValue>;
};

export type SelectedOption = {
  id: string;
  category: "flights" | "stays";
  fit: number;
  reason: string;
  details: Record<string, FactValue>;
};

export type AnalysisUsage = {
  stage: "analysis" | "curation";
  model: string;
  usage: TokenUsage;
  costMicrocents: number;
};

export type AnalysisResult = {
  lockedHash: string;
  profileHash: string;
  counts: {
    flights: { found: number; eligible: number; analyzed: number };
    stays: { found: number; eligible: number; analyzed: number };
  };
  market: { flights: PriceStats[]; stays: PriceStats[] };
  selected: SelectedOption[];
  curated: Array<{ id: string; category: "flights" | "stays"; reason: string }>;
  insights: DecisionInsight[];
  usage: AnalysisUsage[];
  /** Normalized preferences this analysis was made for (no raw chat wording). */
  preferences?: Record<string, unknown>;
  /** True when this call made no LLM request (reused, unchanged, trivial reorder, or budget). */
  reused?: boolean;
};

export type AnalysisSpend = { spentMicrocents: number; firstRunMicrocents: number; runs: number };

const fold = (v: unknown) => String(v ?? "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/_/g, " ").replace(/’/g, "'").toLowerCase();
const money = (n: number) => Math.round(n * 100) / 100;

function hasTerm(hay: string, term: string): boolean {
  if (!term) return false;
  let at = hay.indexOf(term);
  while (at !== -1) {
    const before = at === 0 ? "" : hay[at - 1]!;
    const after = hay[at + term.length] || "";
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
    at = hay.indexOf(term, at + 1);
  }
  return false;
}

function flightPrice(f: NormalizedFlightOffer): number | null {
  const n = Number(f.totalAmount);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function cheapestStayRate(s: NormalizedStayOption) {
  let best: NormalizedStayOption["rates"][number] | undefined;
  for (const r of s.rates || []) {
    if (typeof r.totalAmount !== "number" || !Number.isFinite(r.totalAmount) || r.totalAmount <= 0) continue;
    if (!best || r.totalAmount < best.totalAmount!) best = r;
  }
  return best;
}

export function flightKey(f: NormalizedFlightOffer): string {
  const slices = f.slices || [];
  const keys = slices.map((s) => s.comparisonKey).filter(Boolean);
  return slices.length && keys.length === slices.length ? keys.join("|") : f.id;
}

function stats(values: Array<{ price: number; currency: string }>): Map<string, PriceStats> {
  const groups = new Map<string, number[]>();
  for (const v of values) {
    const list = groups.get(v.currency);
    if (list) list.push(v.price);
    else groups.set(v.currency, [v.price]);
  }
  const out = new Map<string, PriceStats>();
  for (const [currency, valuesForCurrency] of groups) {
    const a = valuesForCurrency.sort((x, y) => x - y);
    const mid = Math.floor(a.length / 2);
    out.set(currency, {
      currency,
      count: a.length,
      cheapest: a[0]!,
      median: money(a.length % 2 ? a[mid]! : (a[mid - 1]! + a[mid]!) / 2),
      highest: a[a.length - 1]!,
    });
  }
  return out;
}

function minutes(d: string | null | undefined): number | null {
  if (!d) return null;
  let total = 0;
  for (const part of d.split("+")) {
    const m = part.match(/P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?)?/i);
    if (!m) return null;
    total += Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  }
  return total;
}

function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const x = Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export function profilePreferences(p: TripProfile, userText = ""): Record<string, unknown> {
  const g = p.groupProfile;
  return {
    purpose: p.purpose || null,
    occasion: p.occasion || null,
    vibe: p.vibe || null,
    activities: p.activities || [],
    area: p.preferredArea || null,
    stayStyle: p.stayStyle || null,
    stayDynamic: p.stayDynamic || null,
    rhythm: p.dailyRhythm || null,
    dietary: p.dietary || null,
    budget: p.budget || null,
    mustHaves: p.mustHaves || [],
    nonNegotiables: p.nonNegotiables || [],
    mustNots: p.mustNots || [],
    exclusions: p.searchExclusions || null,
    travelers: p.travelerMix?.travelerCount || p.attendees?.travelerCount || null,
    childrenAges: p.attendees?.childrenAges || [],
    group: g ? {
      relationship: g.relationship || null,
      shared: g.shared || null,
      people: (g.people || []).map((person) => ({
        relation: person.relation || null,
        interests: person.interests || [],
        notes: person.notes || null,
        preferences: person.preferences || null,
      })),
    } : null,
    travelerWords: userText.slice(-6000),
    decisions: (p.decisionInsights || [])
      .filter((i) => i.status === "answered" && i.answer)
      .map((i) => ({ topic: i.topic, answer: i.answer })),
  };
}

function exclusions(p: TripProfile, userText: string): string[] {
  const out = [
    ...(p.mustNots || []),
    ...(p.searchExclusions?.names || []),
    ...(p.searchExclusions?.kinds || []),
    ...(p.groupProfile?.shared?.dealbreakers || []),
    ...(p.groupProfile?.people || []).flatMap((person) => person.preferences?.dealbreakers || []),
  ].map(fold);
  for (const clause of fold(userText).split(/[.!?;,\n]|\bbut\b/)) {
    const m = clause.match(/\b(?:i hate|we hate|hate|dislike|avoid|don't want|do not want|never fly|never use|no|without|odio|evita|sin)\s+(.+)/);
    if (m) for (const part of m[1]!.split(/\s+(?:or|and|nor)\s+/)) out.push(part.trim());
  }
  return [...new Set(out.map((s) => s.replace(/^(?:no|avoid|hate|flying|fly|staying at|stay at)\s+/, "").trim()).filter(Boolean))];
}

function excludedBy(list: string[], names: Array<string | null | undefined>): boolean {
  const normalized = names.filter((n): n is string => Boolean(n)).map(fold);
  return list.some((e) => {
    const clean = e.replace(/\b(?:airlines?|hotels?|brands?|chains?)\b/g, "").trim();
    const term = clean || e;
    return normalized.some((n) =>
      (n.length > 2 && hasTerm(term, n)) ||
      (term.length >= 2 && n === term) ||
      (term.length >= 4 && hasTerm(n, term.endsWith("s") && !hasTerm(n, term) ? term.slice(0, -1) : term)),
    );
  });
}

/** Hygiene only: no ranking and no top-N cut before the AI sees the options. */
export function prepareOptions(
  data: SearchData,
  profile: TripProfile,
  userText = "",
  plan?: TripQueryPlan | null,
) {
  const now = Date.now();
  const ex = exclusions(profile, userText);
  const hard = fold([
    ...(profile.mustHaves || []), ...(profile.nonNegotiables || []),
    ...userText.split(/[.!?\n]/).filter((s) => /\b(?:must|need|needs|require|requires|required|only|nothing over|no more than|maximum|max)\b/i.test(s)),
  ].join(". "));
  const people = profile.travelerMix?.travelerCount || profile.attendees?.travelerCount || plan?.party.travelers || 1;
  const b = profile.budget;
  const strictBudget = /\b(?:max(?:imum)?|no more than|nothing over|not more than|can't spend|cannot spend|limit|strict|at most|budget max)\b|maximo|como mucho/.test(
    fold(userText + " " + hard),
  );
  const noLayovers = Boolean(profile.searchExclusions?.noLayovers) ||
    ex.some((e) => /^(?:layovers?|stops?|connections?|escalas?)$/.test(e)) ||
    /\b(?:only nonstop|only non-stop|nonstop only|must be nonstop|only direct)\b/.test(hard);
  const requiresRefund = /\b(?:must be refundable|only refundable|refundable only|require(?:d)? refundable|need refundable)\b/.test(hard);

  const dietSource = [...(profile.dietary?.profiles || []).map(fold), ...detectDietaryProfiles(hard).diets.map(fold)];
  const hardDiets = [...new Set(dietSource.filter((d) =>
    d && d !== "mixed group" && d !== "omnivore" &&
    (hard.includes(d) || ((profile.mustHaves || []).concat(profile.nonNegotiables || [])).some((v) => fold(v).includes(d))),
  ))];
  const hardAccess = /wheelchair|accessib|step.free|step free|mobility|silla de ruedas/.test(hard);

  const overBudget = (price: number, currency: string, category: "flights" | "stays", nights: number | null) => {
    if (profile.searchExclusions?.maxPrice) {
      const value = category === "flights" ? price / Math.max(1, people) : price;
      if (value > profile.searchExclusions.maxPrice) return true;
    }
    if (!b || !strictBudget) return false;
    if (b.currency && b.currency.toUpperCase() !== currency.toUpperCase()) return false;
    let limit: number | null = null;
    if (b.unit === "per_night" || b.unit === "per_room_night") {
      if (category === "stays" && nights) {
        const rooms = b.unit === "per_room_night" ? Math.max(1, plan?.party.rooms.length || 1) : 1;
        limit = (b.perPerson || b.total || 0) * nights * rooms || null;
      }
    } else if (b.unit === "per_room") {
      if (category === "stays") limit = (b.perPerson || b.total || 0) * Math.max(1, plan?.party.rooms.length || 1) || null;
    } else {
      limit = b.perPerson ? b.perPerson * people : b.total || null;
    }
    return limit != null && price > limit;
  };

  const flightMap = new Map<string, NormalizedFlightOffer>();
  for (const f of data.flights) {
    const price = flightPrice(f);
    if (!f.id || price == null || !f.slices?.length) continue;
    if (f.expiresAt && Date.parse(f.expiresAt) <= now) continue;
    const airlines = [f.airline?.name, f.airline?.iataCode,
      ...f.slices.flatMap((s) => (s.segments || []).flatMap((seg) => [seg.marketingCarrier, seg.operatingCarrier]))];
    if (excludedBy(ex, airlines)) continue;
    const stops = f.slices.reduce((n, s) => n + (s.stops || 0), 0);
    if (noLayovers && stops > 0) continue;
    if (requiresRefund && f.conditions?.refundBeforeDeparture?.allowed !== true) continue;
    if (overBudget(price, f.totalCurrency, "flights", null)) continue;
    const key = flightKey(f);
    const prev = flightMap.get(key);
    if (!prev || (prev.totalCurrency === f.totalCurrency && price < Number(prev.totalAmount))) flightMap.set(key, f);
  }

  const stayMap = new Map<string, SearchData["stays"][number]>();
  for (const entry of data.stays) {
    const s = entry.stay;
    if (!s?.hotelId) continue;
    const detail = fold([s.name, s.address, s.city, s.chain, s.description, ...(s.facilities || []),
      ...(s.rates || []).flatMap((r) => [r.name, r.boardName])].filter(Boolean).join(" "));
    if (excludedBy(ex, [s.name, s.chain])) continue;
    if (ex.some((e) => /^(?:hostels?|resorts?|adults only)$/.test(e) && hasTerm(detail, e.endsWith("s") ? e.slice(0, -1) : e))) continue;
    if (profile.attendees?.childrenAges?.length && /adults.only|adults only/.test(detail)) continue;
    if (hardDiets.some((d) => !hasTerm(detail, d))) continue;
    if (hardAccess && !/wheelchair|accessible|accessibility|disabled|step.free|step free/.test(detail)) continue;
    const nights = entry.checkin && entry.checkout
      ? Math.round((Date.parse(entry.checkout) - Date.parse(entry.checkin)) / 86_400_000)
      : profile.dates?.nights || null;
    const rates = (s.rates || []).filter((r) => {
      if (typeof r.totalAmount !== "number" || !Number.isFinite(r.totalAmount) || r.totalAmount <= 0) return false;
      if ((requiresRefund || plan?.stays.refundablePreference === "required") && r.cancellationPolicies?.refundableTag !== "RFN") return false;
      return !overBudget(r.totalAmount, r.currency || s.currency || "USD", "stays", nights);
    });
    if (!rates.length) continue;
    const stay = rates.length === s.rates.length ? s : { ...s, rates };
    const prev = stayMap.get(s.hotelId);
    if (prev) {
      const anchor = plan?.dates.anchorDepart;
      const prevAnchor = Boolean(anchor && prev.checkin === anchor);
      const thisAnchor = Boolean(anchor && entry.checkin === anchor);
      if (prevAnchor && !thisAnchor) continue;
      if (!(thisAnchor && !prevAnchor)) {
        const a = cheapestStayRate(prev.stay);
        const c = cheapestStayRate(stay);
        if (a && c && a.currency === c.currency && a.totalAmount! <= c.totalAmount!) continue;
      }
    }
    stayMap.set(s.hotelId, { ...entry, stay });
  }

  const flights = [...flightMap.values()];
  const stays = [...stayMap.values()];
  // Compare prices within the same route so one-way multi-city legs are not mixed with whole trips.
  const routeOf = (f: NormalizedFlightOffer) => f.slices.map((s) => (s.origin || "") + ">" + (s.destination || "")).join("/");
  const flightGroups = new Map<string, Array<{ price: number; currency: string }>>();
  for (const f of flights) {
    const k = routeOf(f);
    const arr = flightGroups.get(k) || [];
    arr.push({ price: Number(f.totalAmount), currency: f.totalCurrency });
    flightGroups.set(k, arr);
  }
  const flightStats = new Map([...flightGroups].map(([k, v]) => [k, stats(v)]));
  const stayMarket = stats(stays.map(({ stay }) => {
    const r = cheapestStayRate(stay)!;
    return { price: r.totalAmount!, currency: r.currency || stay.currency || "USD" };
  }));
  const flightMarket = stats(flights.map((f) => ({ price: Number(f.totalAmount), currency: f.totalCurrency })));

  const verdict = (price: number, st: PriceStats | undefined) =>
    st ? Math.round(((price - st.median) / st.median) * 100) : null;

  const serialize = (fields: Record<string, FactValue>) =>
    Object.entries(fields)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => k + "=" + String(v).replace(/[\r\n|]+/g, " ").slice(0, 140))
      .join("|");

  const flightRows: Row[] = flights.map((f, i) => {
    const price = Number(f.totalAmount);
    const durations = f.slices.map((s) => minutes(s.duration));
    const first = f.slices[0]!;
    const last = f.slices[0]!.segments?.[f.slices[0]!.segments.length - 1];
    const fields: Record<string, FactValue> = {
      id: "f" + (i + 1),
      p: price,
      cur: f.totalCurrency,
      vm: verdict(price, flightStats.get(routeOf(f))?.get(f.totalCurrency)),
      st: f.slices.reduce((n, s) => n + (s.stops || 0), 0),
      dur: durations.every((d) => d != null) ? durations.reduce<number>((n, d) => n + (d || 0), 0) : null,
      r: routeOf(f),
      dep: first.segments?.[0]?.departingAt?.slice(0, 16) || null,
      arr: last?.arrivingAt?.slice(0, 16) || null,
      ...(f.slices.length > 1 ? { ret: f.slices[f.slices.length - 1]!.segments?.[0]?.departingAt?.slice(0, 16) || null } : {}),
      air: f.airline?.name || f.airline?.iataCode || null,
      cab: f.cabinClass,
      rf: f.conditions?.refundBeforeDeparture ? f.conditions.refundBeforeDeparture.allowed : null,
      ...(typeof f.seatsLeft === "number" ? { seats: f.seatsLeft } : {}),
    };
    return { key: fields.id as string, id: f.id, category: "flights", price, currency: f.totalCurrency, fields, line: serialize(fields) };
  });

  const anchors = [
    ...(plan?.stays.anchors || []).map((a) => ({ latitude: a.latitude, longitude: a.longitude })),
  ];
  if (!anchors.length && profile.preferredArea) {
    for (const pin of profile.areaPins || []) {
      if (fold(pin.name) === fold(profile.preferredArea)) anchors.push({ latitude: pin.lat, longitude: pin.lng });
    }
  }
  if (!anchors.length && typeof plan?.destination.nuitee?.latitude === "number" && typeof plan.destination.nuitee.longitude === "number") {
    anchors.push({ latitude: plan.destination.nuitee.latitude, longitude: plan.destination.nuitee.longitude });
  }

  const stayRows: Row[] = stays.map(({ stay: s, checkin, checkout }, i) => {
    const r = cheapestStayRate(s)!;
    const price = r.totalAmount!;
    const currency = r.currency || s.currency || "USD";
    const nights = checkin && checkout ? Math.round((Date.parse(checkout) - Date.parse(checkin)) / 86_400_000) : profile.dates?.nights || null;
    let distance: number | null = null;
    if (anchors.length && typeof s.latitude === "number" && typeof s.longitude === "number") {
      distance = Math.round(Math.min(...anchors.map((a) => km(s.latitude!, s.longitude!, a.latitude, a.longitude))) * 10) / 10;
    }
    const detail = fold([s.name, s.description, ...(s.facilities || [])].filter(Boolean).join(" "));
    const tags = [
      ["vegan", /vegan/], ["vegetarian", /vegetarian/], ["kosher", /kosher/], ["halal", /halal/],
      ["gluten free", /gluten.free/], ["accessible", /wheelchair|accessible/], ["kitchen", /kitchen/],
      ["family", /family|kids/], ["business", /business center|workspace|meeting room/],
      ["nightlife", /nightclub|rooftop bar|\bbar\b/], ["boutique", /boutique/],
      ["beach", /beach/], ["pool", /pool/], ["spa", /\bspa\b/],
    ].filter(([, re]) => (re as RegExp).test(detail)).map(([name]) => name as string);
    const fields: Record<string, FactValue> = {
      id: "s" + (i + 1),
      n: s.name,
      p: price,
      cur: currency,
      vm: verdict(price, stayMarket.get(currency)),
      pn: nights && nights > 0 ? money(price / nights) : null,
      in: checkin || null,
      area: s.address || s.city,
      star: s.starRating,
      rat: s.rating,
      bd: [...new Set(s.rates.map((rate) => rate.boardType || rate.boardName).filter(Boolean))].join(","),
      rf: s.rates.some((rate) => rate.cancellationPolicies?.refundableTag === "RFN"),
      km: distance,
      tags: tags.join(","),
    };
    return { key: fields.id as string, id: s.hotelId, category: "stays", price, currency, fields, line: serialize(fields) };
  });

  return {
    flights, stays, flightRows, stayRows,
    market: { flights: [...flightMarket.values()], stays: [...stayMarket.values()] },
  };
}


type Prepared = ReturnType<typeof prepareOptions>;

function cheapest(rows: Row[]): Row | null {
  let best: Row | null = null;
  for (const r of rows) if (!best || r.price < best.price) best = r;
  return best;
}

function mainCurrency(rows: Row[]): string | null {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.currency, (counts.get(r.currency) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

/** Candidate tradeoffs computed entirely from the eligible cached results. */
export function decisionCandidates(
  prepared: Prepared,
  profile: TripProfile,
  plan?: TripQueryPlan | null,
  userText = "",
): Omit<DecisionInsight, "status" | "priority">[] {
  const out: Omit<DecisionInsight, "status" | "priority">[] = [];
  const known = fold(userText);
  const add = (topic: DecisionInsight["topic"], facts: DecisionInsight["facts"], rows: Row[]) => {
    out.push({ id: topic, topic, facts, optionIds: rows.map((r) => r.id) });
  };

  const fc = mainCurrency(prepared.flightRows);
  let flights = prepared.flightRows.filter((r) => r.currency === fc);
  const routeCounts = new Map<string, number>();
  for (const f of flights) routeCounts.set(String(f.fields.r), (routeCounts.get(String(f.fields.r)) || 0) + 1);
  const mainRoute = [...routeCounts].sort((a, b) => b[1] - a[1])[0]?.[0];
  flights = flights.filter((r) => String(r.fields.r) === mainRoute);
  const anchor = plan?.dates.anchorDepart || profile.dates?.start;
  const anchorFlights = anchor ? flights.filter((f) => String(f.fields.dep || "").slice(0, 10) === anchor) : flights;
  const base = anchorFlights.length ? anchorFlights : flights;

  const nonstop = cheapest(base.filter((f) => f.fields.st === 0));
  const connecting = cheapest(base.filter((f) => f.fields.st === 1)) || cheapest(base.filter((f) => Number(f.fields.st) > 0));
  if (nonstop && connecting && nonstop.price > connecting.price && !profile.searchExclusions?.noLayovers && !/nonstop|non-stop|direct flight|no layovers/.test(known)) {
    add("nonstop", {
      currency: nonstop.currency,
      nonstopPrice: nonstop.price,
      connectingPrice: connecting.price,
      connectingStops: connecting.fields.st!,
      difference: money(nonstop.price - connecting.price),
      ...(typeof nonstop.fields.dur === "number" && typeof connecting.fields.dur === "number"
        ? { minutesSaved: connecting.fields.dur - nonstop.fields.dur } : {}),
    }, [nonstop, connecting]);
  }

  if (anchor && profile.dates?.flexibility !== "strict") {
    const current = cheapest(anchorFlights);
    const other = cheapest(flights.filter((f) => {
      const d = String(f.fields.dep || "").slice(0, 10);
      return d && d !== anchor;
    }));
    if (current && other && other.price < current.price) {
      const depart = String(other.fields.dep).slice(0, 10);
      add("dates", {
        currency: current.currency,
        currentDepart: anchor,
        alternativeDepart: depart,
        alternativeReturn: typeof other.fields.ret === "string" ? other.fields.ret.slice(0, 10) : null,
        shiftDays: Math.round((Date.parse(depart) - Date.parse(anchor)) / 86_400_000),
        currentPrice: current.price,
        alternativePrice: other.price,
        savings: money(current.price - other.price),
      }, [current, other]);
    }
  }

  const hour = (f: Row) => {
    const match = String(f.fields.dep || "").match(/T(\d{2})/);
    return match ? Number(match[1]) : -1;
  };
  const morning = cheapest(base.filter((f) => hour(f) >= 5 && hour(f) < 12));
  const later = cheapest(base.filter((f) => hour(f) >= 0 && (hour(f) < 5 || hour(f) >= 12)));
  if (morning && later && morning.price !== later.price && !/morning flight|afternoon flight|evening flight|red.?eye|overnight flight/.test(known)) {
    add("time", {
      currency: morning.currency,
      morningDeparture: String(morning.fields.dep),
      morningPrice: morning.price,
      otherDeparture: String(later.fields.dep),
      otherPrice: later.price,
      difference: money(Math.abs(morning.price - later.price)),
    }, [morning, later]);
  }

  const sc = mainCurrency(prepared.stayRows);
  const stays = prepared.stayRows.filter((s) => s.currency === sc);
  const area = profile.preferredArea || profile.cityAreas?.[0]?.area;
  if (area && stays.length) {
    const mentioned = new Set(prepared.stays.filter(({ stay }) => {
      const terms = [stay.name, stay.address].map(fold);
      if (terms.some((t) => hasTerm(t, fold(area)))) return true;
      // Descriptions can mention nearby neighborhoods; count only direct location statements.
      const description = fold((stay.description || "").replace(/<[^>]+>/g, " "));
      const target = fold(area);
      let at = description.indexOf(target);
      while (target && at !== -1) {
        const prefix = description.slice(Math.max(0, at - 35), at);
        if (/\b(?:in|within|heart of|located in|en|em|no bairro de)\s+(?:(?:the|historic|historical|famous|charming|old|central|neighbourhood|neighborhood|district|area|of)\s+)*$/.test(prefix)) return true;
        at = description.indexOf(target, at + target.length);
      }
      return false;
    }).map(({ stay }) => stay.hotelId));
    const inside = stays.filter((s) => mentioned.has(s.id));
    const outside = stays.filter((s) => !mentioned.has(s.id));
    const inCheap = cheapest(inside);
    const outCheap = cheapest(outside);
    // No textual match does not prove that the area has no hotels.
    if (outCheap && inCheap && inCheap.price > outCheap.price) {
      const facts: DecisionInsight["facts"] = {
        area,
        currency: sc,
        hotelsListingArea: inside.length,
        hotelsNotListingArea: outside.length,
        cheapestInArea: inCheap?.price ?? null,
        cheapestOutsideArea: outCheap.price,
        ...(inCheap ? { difference: money(inCheap.price - outCheap.price) } : {}),
      };
      const b = profile.budget;
      if (b && (!b.currency || b.currency.toUpperCase() === sc)) {
        const people = profile.travelerMix?.travelerCount || profile.attendees?.travelerCount || 1;
        const nights = profile.dates?.nights || plan?.dates.matrix.find((d) => d.isAnchor)?.nights || null;
        let limit: number | null = null;
        if (b.unit === "per_night" || b.unit === "per_room_night") {
          if (nights) limit = (b.perPerson || b.total || 0) * nights * (b.unit === "per_room_night" ? Math.max(1, plan?.party.rooms.length || 1) : 1);
        } else if (!b.unit) {
          limit = b.perPerson ? b.perPerson * people : b.total || null;
        }
        if (limit) {
          facts.budgetLimit = limit;
          facts.hotelsInAreaWithinBudget = inside.filter((s) => s.price <= limit!).length;
        }
      }
      add("area", facts, [inCheap, outCheap].filter((r): r is Row => Boolean(r)));
    }
  }

  if (!/refund|free cancel/.test(known)) {
    for (const [category, rows] of [["flights", base], ["stays", stays]] as const) {
      const source = category === "flights"
        ? { refundable: cheapest(rows.filter((r) => r.fields.rf === true)), fixed: cheapest(rows.filter((r) => r.fields.rf === false)) }
        : { refundable: null as Row | null, fixed: cheapest(rows) };
      let refundablePrice = source.refundable?.price ?? null;
      let refundableRow = source.refundable;
      // Hotel rows mix rates, so read the actual refundable rate of each hotel.
      if (category === "stays") {
        const byId = new Map(stays.map((s) => [s.id, s]));
        for (const entry of prepared.stays) {
          const row = byId.get(entry.stay.hotelId);
          if (!row) continue;
          for (const rate of entry.stay.rates) {
            if (rate.cancellationPolicies?.refundableTag !== "RFN" || typeof rate.totalAmount !== "number") continue;
            if ((rate.currency || entry.stay.currency || "USD") !== sc) continue;
            if (refundablePrice == null || rate.totalAmount < refundablePrice) {
              refundablePrice = rate.totalAmount;
              refundableRow = row;
            }
          }
        }
        let fixedPrice: number | null = null;
        let fixedRow: Row | null = null;
        for (const entry of prepared.stays) {
          const row = byId.get(entry.stay.hotelId);
          if (!row) continue;
          for (const rate of entry.stay.rates) {
            if (rate.cancellationPolicies?.refundableTag !== "NRFN" || typeof rate.totalAmount !== "number") continue;
            if ((rate.currency || entry.stay.currency || "USD") !== sc) continue;
            if (fixedPrice == null || rate.totalAmount < fixedPrice) {
              fixedPrice = rate.totalAmount;
              fixedRow = row;
            }
          }
        }
        if (fixedRow && refundableRow && fixedPrice != null && refundablePrice != null && refundablePrice > fixedPrice) {
          add("refundable_stays", {
            currency: sc,
            cheapestNonRefundable: fixedPrice,
            cheapestRefundable: refundablePrice,
            difference: money(refundablePrice - fixedPrice),
          }, [fixedRow, refundableRow]);
        }
      } else if (refundableRow && source.fixed && refundablePrice != null && refundablePrice > source.fixed.price) {
        add("refundable_flights", {
          currency: source.fixed.currency,
          cheapestNonRefundable: source.fixed.price,
          cheapestRefundable: refundablePrice,
          difference: money(refundablePrice - source.fixed.price),
        }, [source.fixed, refundableRow]);
      }
    }
  }

  const settled = new Set((profile.decisionInsights || [])
    .filter((i) => i.status === "asked" || i.status === "answered")
    .map((i) => i.topic));
  return out.filter((i) => !settled.has(i.topic));
}

const AnalysisSchema = z.object({
  selected: z.array(z.object({
    id: z.string(),
    fit: z.number().min(0).max(100),
    reason: z.string(),
  })),
  insights: z.array(z.object({
    id: z.string(),
    priority: z.number().min(1).max(3),
  })),
});

const REASON_STYLE =
  "Write each reason like Travis talking to a friend: one casual, concrete line of about 8 to 12 words, using actual numbers from the data (prices, savings, times, stops). " +
  "Avoid statistical or analytical jargon such as median, percentile, or percentage deviation; say it the way a person would, for example by comparing with the typical fare. ";

const CurationSchema = z.object({
  picks: z.array(z.object({
    id: z.string(),
    reason: z.string(),
  })),
});

const LEGEND =
  "One option per line. f=flight, s=stay. p=total price for the party, cur=currency, vm=percent difference from the median price of comparable results (negative is cheaper), " +
  "st=stops, dur=duration in minutes, r=route, dep/arr=local departure and arrival, ret=return departure, air=airline, cab=cabin, rf=refundable, seats=seats left, " +
  "n=hotel name, pn=price per night, in=check-in, area=address or city, star=stars, rat=guest rating out of 10, bd=board types, km=distance to preferred area or destination center, tags=listed features. " +
  "Missing fields mean the provider did not supply that information.";

/**
 * Deterministic pre-screen to at most ANALYSIS_PRESCREEN_LIMIT rows per category.
 * Keeps a price-spread sample (every k-th row by price), the cheapest rows, nonstops,
 * and refundable options, so the AI still sees the whole market without extra chunks.
 */
export function prescreenRows(rows: Row[], limit = ANALYSIS_PRESCREEN_LIMIT): Row[] {
  if (rows.length <= limit) return rows;
  const byPrice = [...rows].sort((a, b) => a.price - b.price || a.key.localeCompare(b.key));
  const keep = new Set<string>();
  const add = (r: Row | undefined) => { if (r && keep.size < limit) keep.add(r.key); };
  for (const r of byPrice.slice(0, Math.floor(limit * 0.2))) add(r);
  for (const r of rows) if (r.fields.st === 0 || r.fields.rf === true) add(r);
  const remaining = limit - keep.size;
  if (remaining > 0) {
    const step = byPrice.length / remaining;
    for (let i = 0; i < remaining; i++) add(byPrice[Math.min(byPrice.length - 1, Math.floor(i * step))]);
  }
  for (const r of byPrice) add(r);
  return rows.filter((r) => keep.has(r.key));
}

const spendKey = (id: string) => "intake-prefetch:" + id + ":analysis-spend";
const latestKey = (id: string) => "intake-prefetch:" + id + ":analysis-latest";

export async function readAnalysisSpend(id: string): Promise<AnalysisSpend> {
  return (await readPrefetch<AnalysisSpend>(spendKey(id))) || { spentMicrocents: 0, firstRunMicrocents: 0, runs: 0 };
}

/**
 * Per-trip analysis budget in microcents. TRAVIS_TRIP_ANALYSIS_BUDGET_MICROCENTS overrides it.
 * Without an override the budget is three times the real metered cost of this trip's first analysis run,
 * so later re-analyses are bounded by what this trip actually costs.
 */
function budgetFor(spend: AnalysisSpend): number | null {
  const env = Number(process.env.TRAVIS_TRIP_ANALYSIS_BUDGET_MICROCENTS);
  if (Number.isFinite(env) && env > 0) return env;
  return spend.firstRunMicrocents > 0 ? spend.firstRunMicrocents * 3 : null;
}

/** Soft preference change: reorder the cached picks toward the new preference words, no LLM. */
function reorderForSoftPreferences(previous: AnalysisResult, prefs: Record<string, unknown>): AnalysisResult {
  const words = ["vibe", "stayStyle", "occasion", "purpose", "rhythm", "stayDynamic", "activities"]
    .flatMap((k) => Array.isArray(prefs[k]) ? (prefs[k] as unknown[]) : [prefs[k]])
    .flatMap((v) => fold(v).split(/[^a-z0-9]+/))
    .filter((w) => w.length >= 4);
  if (!words.length) return previous;
  const hits = (s: SelectedOption) => {
    const hay = fold(JSON.stringify(s.details) + " " + s.reason);
    return words.filter((w) => hasTerm(hay, w)).length;
  };
  const selected = previous.selected
    .map((s, i) => ({ s, i, h: hits(s) }))
    .sort((a, b) => b.h - a.h || a.i - b.i)
    .map((x) => x.s);
  const order = new Map(selected.map((s, i) => [s.category + ":" + s.id, i]));
  const curated = [...previous.curated].sort((a, b) =>
    (order.get(a.category + ":" + a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.category + ":" + b.id) ?? Number.MAX_SAFE_INTEGER));
  return { ...previous, selected, curated };
}

/** Analyze large compact batches, then curate only the AI-selected options. */
export async function analyzeOptions(input: {
  id: string;
  lockedHash: string;
  data: SearchData;
  profile: TripProfile;
  userText?: string;
  plan?: TripQueryPlan | null;
  /** Last analysis for this trip, used to skip work when nothing relevant changed. */
  previous?: AnalysisResult | null;
  scope?: string;
  feedback?: FeedbackState | null;
}): Promise<AnalysisResult> {
  const preferences = profilePreferences(input.profile, input.userText || "");
  const baseGatePrefs = analysisPreferences(input.profile, input.userText || "");
  const gatePrefs = input.feedback ? { ...baseGatePrefs, learnedFeedback: input.feedback.learned, consensusIds: input.feedback.consensusPicks.map((c) => c.externalId || c.exploreItemId) } : baseGatePrefs;
  const profileHash = prefetchHash(gatePrefs);
  const scope = (input.scope || "intake") + "-analysis " + input.id;
  const prepared = prepareOptions(input.data, input.profile, input.userText || "", input.plan);
  const contentHash = prefetchHash({
    flights: prepared.flightRows.map((r) => [r.id, r.price]),
    stays: prepared.stayRows.map((r) => [r.id, r.price]),
  });
  void contentHash;
  const key = "intake-prefetch:" + input.id + ":analysis:" + input.lockedHash + ":" + profileHash;
  return dedupePrefetchJob(key, async () => {
    const previous = input.previous ?? await readPrefetch<AnalysisResult>(latestKey(input.id));
    if (previous && previous.lockedHash === input.lockedHash) {
      const delta = previous.profileHash === profileHash
        ? "same"
        : preferenceDelta(previous.preferences, gatePrefs);
      if (delta === "same") {
        logGate(scope, "unchanged", "locked and preferences unchanged");
        return { ...previous, reused: true };
      }
      if (delta === "trivial") {
        logGate(scope, "trivial", "soft preference only, reordered cached picks");
        const reordered = { ...reorderForSoftPreferences(previous, gatePrefs), profileHash, preferences: gatePrefs, reused: true };
        await writePrefetch(latestKey(input.id), reordered);
        return reordered;
      }
    }
    const cached = await readPrefetch<AnalysisResult>(key);
    if (cached && cached.lockedHash === input.lockedHash) {
      logGate(scope, "cache-hit", "analysis reused by hash");
      return { ...cached, reused: true };
    }
    const spend = await readAnalysisSpend(input.id);
    const budget = budgetFor(spend);
    if (budget != null && spend.spentMicrocents >= budget) {
      logGate(scope, "budget", "spent " + spend.spentMicrocents + " of " + budget + " microcents");
      if (previous) return { ...previous, reused: true };
      return {
        reused: true,
        lockedHash: input.lockedHash, profileHash, preferences: gatePrefs,
        counts: {
          flights: { found: input.data.flights.length, eligible: prepared.flights.length, analyzed: 0 },
          stays: { found: input.data.stays.length, eligible: prepared.stays.length, analyzed: 0 },
        },
        market: prepared.market, selected: [], curated: [], insights: [], usage: [],
      };
    }
    logGate(scope, "fired", previous ? "inputs changed" : "first analysis");

    const candidates = decisionCandidates(prepared, input.profile, input.plan, input.userText || "");
    const chunks: Array<{ flights: Row[]; stays: Row[] }> = [];
    const flightRows = prescreenRows(prepared.flightRows);
    const stayRows = prescreenRows(prepared.stayRows);
    const chunkCount = Math.min(
      ANALYSIS_MAX_CHUNKS_PER_CATEGORY,
      Math.ceil(Math.max(flightRows.length, stayRows.length) / ANALYSIS_BATCH_SIZE),
    );
    for (let i = 0; i < chunkCount; i++) {
      chunks.push({
        flights: flightRows.slice(i * ANALYSIS_BATCH_SIZE, (i + 1) * ANALYSIS_BATCH_SIZE),
        stays: stayRows.slice(i * ANALYSIS_BATCH_SIZE, (i + 1) * ANALYSIS_BATCH_SIZE),
      });
    }

    const usage: AnalysisUsage[] = [];
    const selectedByChunk: SelectedOption[][] = [];
    const insightPriority = new Map<string, number>();
    let nextChunk = 0;
    const analyzeChunk = async (index: number) => {
      const chunk = chunks[index]!;
      const out = await generateStructured({
        schema: AnalysisSchema,
        system:
          "You analyze real travel search results for a traveler. Review every row. Select 20 to 30 options in total that this traveler may like (or all available options if fewer than 20), balancing both categories when both are present. " +
          "Base selections on price deals, times and relevance to the traveler's preferences and needs. Return only ids present in the input, a fit score from 0 to 100, and one short factual reason. " + REASON_STYLE +
          "Also return up to 2-3 decision insights: choose from decisionCandidates the tradeoffs that genuinely need this traveler's preference and have not already been settled. " +
          "Use the candidate ids; priority 3 is most important, 1 least. Do not invent insights. No long em dashes. " + LEGEND,
        prompt:
          JSON.stringify({
            preferences,
            market: prepared.market,
            decisionCandidates: index === 0 ? candidates.map((c) => ({ id: c.id, topic: c.topic, facts: c.facts })) : [],
          }) +
          "\nFLIGHTS\n" + chunk.flights.map((r) => r.line).join("\n") +
          "\nSTAYS\n" + chunk.stays.map((r) => r.line).join("\n"),
        tier: "fast",
        models: modelsForRole("extract"),
        timeoutMs: 20_000,
        maxOutputTokens: 3000,
      });
      usage.push({ stage: "analysis", model: out.model, usage: out.usage, costMicrocents: out.costMicrocents });
      const rows = new Map([...chunk.flights, ...chunk.stays].map((r) => [r.key, r]));
      const seen = new Set<string>();
      selectedByChunk[index] = out.object.selected.flatMap((s) => {
        const row = rows.get(s.id);
        if (!row || seen.has(s.id)) return [];
        seen.add(s.id);
        return [{
          id: row.id,
          category: row.category,
          fit: s.fit,
          reason: s.reason.replace(/\u2014/g, ",").slice(0, 240),
          details: row.fields,
        }];
      });
      if (index === 0) {
        for (const insight of out.object.insights) {
          if (candidates.some((c) => c.id === insight.id)) insightPriority.set(insight.id, insight.priority);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(2, chunks.length) }, async () => {
      while (nextChunk < chunks.length) {
        const index = nextChunk++;
        await analyzeChunk(index);
      }
    }));

    const merged = selectedByChunk.flat().sort((a, b) => b.fit - a.fit);
    let selected = merged;
    if (merged.length > 30) {
      const f = merged.filter((s) => s.category === "flights");
      const h = merged.filter((s) => s.category === "stays");
      const flightCount = Math.min(f.length, Math.max(15, 30 - h.length));
      const stayCount = Math.min(h.length, 30 - flightCount);
      selected = [...f.slice(0, flightCount), ...h.slice(0, stayCount)].sort((a, b) => b.fit - a.fit);
    }

    let curated: AnalysisResult["curated"] = [];
    if (selected.length) {
      const byId = new Map(selected.map((s, i) => [String(i + 1), s]));
      const out = await generateStructured({
        schema: CurationSchema,
        system:
          "You are Travis, curating the final travel choices. From the selected options only, choose the best picks, up to 3 per category for each distinct route or city, " +
          "and respect the traveler's preferences. Return the id of each pick and one specific reason grounded in its details. " + REASON_STYLE + "Do not invent prices or features. No long em dashes.",
        prompt: JSON.stringify({
          preferences,
          market: prepared.market,
          legend: LEGEND,
          options: [...byId].map(([id, s]) => ({
            id,
            category: s.category,
            details: { ...s.details, id },
            analysis: s.reason,
          })),
        }),
        tier: "structured",
        models: modelsForRole("planner"),
        timeoutMs: 20_000,
        maxOutputTokens: 1600,
      });
      usage.push({ stage: "curation", model: out.model, usage: out.usage, costMicrocents: out.costMicrocents });
      const seen = new Set<string>();
      const rawPicks = out.object.picks.flatMap((p) => {
        const s = byId.get(p.id);
        if (!s || seen.has(s.category + ":" + s.id)) return [];
        seen.add(s.category + ":" + s.id);
        return [{ id: s.id, category: s.category, reason: p.reason.replace(/\u2014/g, ",").slice(0, 300) }];
      });
      curated = diversifyCuratedPicks({
        candidates: selected,
        llmPicks: rawPicks,
        consensusByExternalId: input.feedback?.byExternalId,
      }).map(({ id, category, reason }) => ({ id, category, reason }));
    }

    const insights: DecisionInsight[] = candidates
      .filter((c) => insightPriority.has(c.id))
      .map((c) => ({ ...c, priority: insightPriority.get(c.id)!, status: "unasked" as const }))
      .sort((a, b) => b.priority - a.priority)
      .slice(0, 3);

    const result: AnalysisResult = {
      lockedHash: input.lockedHash,
      profileHash,
      counts: {
        flights: { found: input.data.flights.length, eligible: prepared.flights.length, analyzed: flightRows.length },
        stays: { found: input.data.stays.length, eligible: prepared.stays.length, analyzed: stayRows.length },
      },
      market: prepared.market,
      selected,
      curated,
      insights,
      usage,
      preferences: gatePrefs,
      reused: false,
    };
    await writePrefetch(key, result);
    await writePrefetch(latestKey(input.id), result);
    const runCost = usage.reduce((sum, u) => sum + (Number.isFinite(u.costMicrocents) ? u.costMicrocents : 0), 0);
    await writePrefetch(spendKey(input.id), {
      spentMicrocents: spend.spentMicrocents + runCost,
      firstRunMicrocents: spend.runs === 0 ? runCost : spend.firstRunMicrocents,
      runs: spend.runs + 1,
    } satisfies AnalysisSpend);
    return result;
  });
}
