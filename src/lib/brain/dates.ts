/**
 * Single timezone-correct date guard and proposal engine for Travis.
 * Consolidates current-date.ts, date-proposal.ts, and the date guards previously
 * duplicated across trip-planner.ts, trip-chat-search.ts, multi-city-flights.ts,
 * intake-chat.ts, and trip-chat.ts.
 */
import { currentDate, withCurrentDate, withUserTimeZone } from "@/lib/ai/current-date";
import {
  DATE_PROPOSAL_RULES,
  MIN_LEAD_DAYS,
  MONTH_END_DAYS,
  adjustProposedDates,
  clampProposedRange,
  daysLeftInMonth,
  earliestProposedStart,
  nextMonthOccurrence,
  userGaveTiming,
  yearlessMonthInText,
} from "@/lib/ai/date-proposal";

export {
  currentDate,
  withCurrentDate,
  withUserTimeZone,
  DATE_PROPOSAL_RULES,
  MIN_LEAD_DAYS,
  MONTH_END_DAYS,
  adjustProposedDates,
  clampProposedRange,
  daysLeftInMonth,
  earliestProposedStart,
  nextMonthOccurrence,
  userGaveTiming,
  yearlessMonthInText,
};

const DAY_MS = 86_400_000;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

const MONTH_INDEX: Record<string, number> = {
  january: 0, jan: 0, enero: 0,
  february: 1, feb: 1, febrero: 1,
  march: 2, mar: 2, marzo: 2,
  april: 3, apr: 3, abril: 3,
  may: 4, mayo: 4,
  june: 5, jun: 5, junio: 5,
  july: 6, jul: 6, julio: 6,
  august: 7, aug: 7, agosto: 7,
  september: 8, sep: 8, sept: 8, septiembre: 8,
  october: 9, oct: 9, octubre: 9,
  november: 10, nov: 10, noviembre: 10,
  december: 11, dec: 11, diciembre: 11,
};

const MONTH_NAME_RE =
  /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/i;

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && ISO_RE.test(value);
}

export function addDaysIso(iso: string, days: number): string {
  return new Date(Date.parse(iso + "T00:00:00Z") + days * DAY_MS).toISOString().slice(0, 10);
}

export function nightsBetweenIso(depart: string, ret: string): number {
  const ms = Date.parse(ret + "T00:00:00Z") - Date.parse(depart + "T00:00:00Z");
  return Math.max(1, Math.round(ms / DAY_MS));
}

/**
 * Earliest feasible start date for alternative/proposed date shifts:
 * at least earliestProposedStart(today), unless the trip's own anchor starts sooner.
 */
export function proposedDateFloor(anchorStart: string, today: string = currentDate()): string {
  const earliest = earliestProposedStart(today);
  return anchorStart < earliest ? today : earliest;
}

/**
 * Bump a date range into the next valid future year when a yearless month
 * resolved into the past relative to the traveler's local today.
 */
export function ensureFutureDateRange(
  start: string,
  end: string,
  today: string = currentDate(),
): { start: string; end: string; bumped: boolean } {
  if (!isIsoDate(start) || !isIsoDate(end)) {
    return { start, end, bumped: false };
  }
  let depart = start;
  let ret = end;
  let bumped = false;
  const maxYear = Number(today.slice(0, 4)) + 5;
  while (depart < today) {
    const s = new Date(depart + "T00:00:00Z");
    const e = new Date(ret + "T00:00:00Z");
    s.setUTCFullYear(s.getUTCFullYear() + 1);
    e.setUTCFullYear(e.getUTCFullYear() + 1);
    depart = s.toISOString().slice(0, 10);
    ret = e.toISOString().slice(0, 10);
    bumped = true;
    if (s.getUTCFullYear() > maxYear) break;
  }
  if (ret <= depart) {
    ret = addDaysIso(depart, Math.max(1, nightsBetweenIso(start, end)));
  }
  return { start: depart, end: ret, bumped };
}

/** Keep a human date label aligned with a resolved ISO start. */
export function syncDateLabelToRange(
  label: string | undefined,
  start: string,
): string | undefined {
  if (!label?.trim() || !isIsoDate(start)) return label;
  const year = start.slice(0, 4);
  const trimmed = label.trim();
  if (/\b20\d{2}\b/.test(trimmed)) {
    return trimmed.replace(/\b20\d{2}\b/, year);
  }
  if (MONTH_NAME_RE.test(trimmed)) {
    return trimmed + " " + year;
  }
  return trimmed;
}

/**
 * Resolve fuzzy month language ("mid February", "in May") into a future ISO range
 * in the traveler's local timezone.
 */
export function resolveFuzzyMonthRange(
  text: string,
  options: { today?: string; nights?: number } = {},
): { start: string; end: string; label: string } | null {
  const today = options.today ?? currentDate();
  const lower = text.toLowerCase();
  const monthMatch =
    lower.match(
      /\b(early|mid|late|end of)?\s*(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/,
    ) || null;
  if (!monthMatch) return null;

  const qualifier = (monthMatch[1] || "").trim();
  const monthKey = monthMatch[2]!.toLowerCase();
  const monthIndex = MONTH_INDEX[monthKey];
  if (monthIndex == null) return null;

  const explicitYear = lower.match(/\b(20\d{2})\b/)?.[1];
  const todayYear = Number(today.slice(0, 4));

  let day = 15;
  if (qualifier === "early") day = 5;
  else if (qualifier === "mid") day = 14;
  else if (qualifier === "late" || qualifier === "end of") day = 22;

  const nights = options.nights && options.nights > 0 ? options.nights : 4;
  const build = (y: number) => {
    const start = new Date(Date.UTC(y, monthIndex, day)).toISOString().slice(0, 10);
    return { start, end: addDaysIso(start, nights) };
  };

  let year: number;
  if (explicitYear) {
    year = Number(explicitYear);
  } else {
    const thisYear = build(todayYear);
    year = thisYear.start < today ? todayYear + 1 : todayYear;
  }

  const guarded = ensureFutureDateRange(build(year).start, build(year).end, today);
  const monthLabel = monthKey.charAt(0).toUpperCase() + monthKey.slice(1);
  const label = [qualifier, monthLabel, guarded.start.slice(0, 4)]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  return { start: guarded.start, end: guarded.end, label };
}

/** Ensure a bare month label includes the next upcoming year in the traveler's timezone. */
export function ensureYearOnMonthLabel(
  label: string | undefined,
  options: { today?: string; start?: string } = {},
): string | undefined {
  if (!label?.trim()) return label;
  const trimmed = label.trim().replace(/\u2014/g, "-");
  if (!MONTH_NAME_RE.test(trimmed)) return trimmed;
  if (options.start && isIsoDate(options.start)) {
    return syncDateLabelToRange(trimmed, options.start);
  }
  const fuzzy = resolveFuzzyMonthRange(trimmed, { today: options.today ?? currentDate() });
  return fuzzy?.label || trimmed;
}

/** Apply the single timezone-correct future-year and proposal guard to any draft date pair. */
export function guardDraftDates<
  T extends { anchorDepart: string; anchorReturn: string },
>(draft: T, today: string = currentDate(), message?: string): T {
  const future = ensureFutureDateRange(draft.anchorDepart, draft.anchorReturn, today);
  const adjusted =
    message === undefined
      ? { ...future, changed: false }
      : adjustProposedDates(future.start, future.end, message, today);
  if (!future.bumped && !adjusted.changed) return draft;
  return {
    ...draft,
    anchorDepart: adjusted.start,
    anchorReturn: adjusted.end,
  };
}

// ---------- One date state per trip ----------

export type TripDateMode = "strict" | "window" | "flexible" | "unset";
export type TripDatePair = { id: string; depart: string; return: string; nights: number; offsetDays: number };
export type CustomTripDate = TripDatePair & {
  addedBy: { memberId: string; name: string };
  addedAt: string;
};
export type TripDateState = {
  version: 1;
  mode: TripDateMode;
  anchor: TripDatePair | null;
  /** Allowed departure dates for generated candidates. */
  window: { start: string; end: string } | null;
  candidates: TripDatePair[];
  customPicks: CustomTripDate[];
  explicit: boolean;
  floor: string;
  lockedByBooking?: boolean;
  unlockedByCaptain?: boolean;
  searchSignature?: string;
};

export type DatePlanLike = {
  dates: {
    anchorDepart?: string;
    anchorReturn?: string;
    flexibilityDays?: number;
    allowShorterOrLongerStay?: boolean;
    matrix?: Array<TripDatePair & { isAnchor: boolean }>;
    system?: TripDateState;
  };
  activities?: { lockedAnchors?: Array<{ date?: string; title?: string }> };
  vibe?: string[];
  destination?: { label?: string; raw?: string; countryCode?: string | null };
};

export function makeTripDatePair(depart: string, ret: string, anchorDepart = depart, id?: string): TripDatePair {
  const offsetDays = Math.round((Date.parse(depart + "T00:00:00Z") - Date.parse(anchorDepart + "T00:00:00Z")) / DAY_MS);
  return {
    id: id || (depart === anchorDepart ? "d0" : "alt-" + depart + (id ? "" : "")),
    depart,
    return: ret,
    nights: nightsBetweenIso(depart, ret),
    offsetDays,
  };
}

/** Earliest date Travis may suggest. Only a traveler's own last-minute choice keeps an earlier anchor. */
export function tripDateFloor(anchor: string | null | undefined, explicit: boolean, today = currentDate()): string {
  const earliest = earliestProposedStart(today);
  if (explicit && anchor && anchor < earliest) return anchor > today ? anchor : today;
  return earliest;
}

/** Broad seasonal preference used only to spread suggestions, never to invent prices. */
export function seasonalDatePreference(
  depart: string,
  input: { vibe?: string[]; countryCode?: string | null; destination?: string },
): number {
  const month = Number(depart.slice(5, 7));
  const text = (input.vibe || []).join(" ").toLowerCase();
  const south = ["AU", "NZ", "AR", "CL", "ZA", "UY", "PE", "BO"].includes(String(input.countryCode || "").toUpperCase());
  const winter = south ? [6, 7, 8, 9].includes(month) : [12, 1, 2, 3].includes(month);
  if (/ski|snow|snowboard/.test(text)) return winter ? 2 : -2;
  if (/beach|sun|surf/.test(text)) {
    const summer = south ? [11, 12, 1, 2, 3].includes(month) : [5, 6, 7, 8, 9].includes(month);
    return summer ? 1 : 0;
  }
  return 0;
}

export type BuildTripDatesInput = {
  anchorDepart?: string | null;
  anchorReturn?: string | null;
  mode?: TripDateMode;
  window?: { start: string; end: string } | null;
  flexibilityDays?: number;
  events?: Array<string | { date?: string; title?: string }>;
  customPicks?: CustomTripDate[];
  explicit?: boolean;
  today?: string;
  vibe?: string[];
  countryCode?: string | null;
  destination?: string;
  unlockedByCaptain?: boolean;
  lockedByBooking?: boolean;
  /** Keep the existing anchor without moving it. Strict sub-searches still use strict mode. */
  preserveAnchor?: boolean;
};

export function buildTripDateState(input: BuildTripDatesInput): TripDateState {
  const today = input.today || currentDate();
  const explicit = Boolean(input.explicit);
  if (!isIsoDate(input.anchorDepart) || !isIsoDate(input.anchorReturn) || input.anchorReturn <= input.anchorDepart || input.mode === "unset") {
    return {
      version: 1, mode: "unset", anchor: null, window: null, candidates: [], customPicks: [],
      explicit, floor: earliestProposedStart(today),
    };
  }
  const mode: TripDateMode = input.mode || "flexible";
  const nights = nightsBetweenIso(input.anchorDepart, input.anchorReturn);
  let depart = input.anchorDepart;
  let ret = input.anchorReturn;

  // A proposed anchor moves forward; an explicit choice by the traveler stays.
  if (!explicit && !input.preserveAnchor && mode !== "strict") {
    const clamped = clampProposedRange(depart, ret, today);
    depart = clamped.start;
    ret = clamped.end;
  }
  const floor = tripDateFloor(depart, explicit || mode === "strict" || Boolean(input.preserveAnchor), today);
  const anchor = makeTripDatePair(depart, ret, depart, "d0");

  const spread = mode === "flexible" ? Math.max(7, (input.flexibilityDays || 0) * 3) : Math.max(1, input.flexibilityDays || 0);
  let start = input.window && isIsoDate(input.window.start) ? input.window.start : addDaysIso(depart, -spread);
  let end = input.window && isIsoDate(input.window.end) ? input.window.end : addDaysIso(depart, spread);
  if (start < floor) start = floor;
  if (end < start) end = addDaysIso(start, Math.max(1, spread));

  const events = (input.events || [])
    .map((e) => typeof e === "string" ? e : e.date || "")
    .filter((e) => isIsoDate(e) && e >= depart && e <= ret);

  const candidates: TripDatePair[] = [];
  const allowAlternatives = !input.lockedByBooking &&
    (mode === "window" || mode === "flexible" || (mode === "strict" && input.unlockedByCaptain));

  if (allowAlternatives) {
    if (mode === "strict" && end < start) end = start;
    const possible: string[] = [];
    const maxDays = Math.min(370, Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS)));
    for (let i = 0; i <= maxDays; i++) {
      const d = addDaysIso(start, i);
      const r = addDaysIso(d, nights);
      if (d === depart || d < floor || d <= today && !explicit) continue;
      if (d < today) continue;
      if (!events.every((e) => e >= d && e <= r)) continue;
      possible.push(d);
    }
    // Greedy farthest-first selection spreads candidates across the window,
    // with preference around events and for an in-season start.
    const selected = [depart];
    while (candidates.length < 4 && possible.length) {
      let best = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < possible.length; i++) {
        const d = possible[i]!;
        const distance = Math.min(...selected.map((s) => Math.abs(Date.parse(d) - Date.parse(s)) / DAY_MS));
        let score = distance;
        if (events.length) {
          const event = events[0]!;
          const lead = (Date.parse(event) - Date.parse(d)) / DAY_MS;
          // Prefer arriving a day or two before a dated event.
          score += lead >= 1 && lead <= 2 ? 2 : 0;
        }
        score += seasonalDatePreference(d, input);
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      const [d] = possible.splice(best, 1);
      selected.push(d!);
      candidates.push(makeTripDatePair(d!, addDaysIso(d!, nights), depart));
    }
    candidates.sort((a, b) => a.depart.localeCompare(b.depart));
  }

  const customPicks = (input.customPicks || [])
    .filter((p, i, all) =>
      isIsoDate(p.depart) && isIsoDate(p.return) &&
      (p.depart !== depart || p.return !== ret) &&
      all.findIndex((q) => q.depart === p.depart && q.return === p.return) === i)
    .map((p) => ({
      ...p,
      ...makeTripDatePair(p.depart, p.return, depart, "alt-" + p.depart),
      addedBy: p.addedBy,
      addedAt: p.addedAt,
    }));

  return {
    version: 1,
    mode,
    anchor,
    window: mode === "strict" && !input.unlockedByCaptain ? { start: depart, end: depart } : { start, end },
    candidates: candidates.filter((c) => !customPicks.some((p) => p.depart === c.depart && p.return === c.return)),
    customPicks,
    explicit,
    floor,
    ...(input.lockedByBooking ? { lockedByBooking: true } : {}),
    ...(input.unlockedByCaptain ? { unlockedByCaptain: true } : {}),
  };
}

/** All date pairs in display order: anchor, candidates, custom picks. */
export function tripDateOptions(state: TripDateState | null | undefined): TripDatePair[] {
  if (!state?.anchor) return [];
  if (state.lockedByBooking && !state.unlockedByCaptain) return [state.anchor];
  if (state.mode === "strict" && !state.unlockedByCaptain) return [state.anchor];
  const out: TripDatePair[] = [];
  for (const p of [state.anchor, ...state.candidates, ...state.customPicks]) {
    if (!out.some((q) => q.depart === p.depart && q.return === p.return)) out.push(p);
  }
  return out;
}

export function tripDateMatrix(state: TripDateState): Array<TripDatePair & { isAnchor: boolean }> {
  return tripDateOptions(state).slice(0, 5).map((p, i) => ({
    id: i === 0 ? "d0" : p.id,
    depart: p.depart,
    return: p.return,
    nights: p.nights,
    offsetDays: i === 0 ? 0 : p.offsetDays,
    isAnchor: i === 0,
  }));
}

/** Shift every city and flight leg together, preserving nights in each city. */
export function shiftTripRoute<
  C extends { checkIn: string; checkOut: string; nights?: number },
  L extends { date?: string },
>(route: { cityItinerary?: C[]; flightLegs?: L[] }, offsetDays: number): { cityItinerary: C[]; flightLegs: L[] } {
  return {
    cityItinerary: (route.cityItinerary || []).map((c) => ({
      ...c,
      checkIn: addDaysIso(c.checkIn, offsetDays),
      checkOut: addDaysIso(c.checkOut, offsetDays),
    })),
    flightLegs: (route.flightLegs || []).map((l) => ({
      ...l,
      ...(l.date ? { date: addDaysIso(l.date, offsetDays) } : {}),
    })),
  };
}

/** Validate a custom start while keeping the trip length fixed. */
export function customTripDate(
  state: TripDateState,
  depart: string,
  addedBy: { memberId: string; name: string },
  today = currentDate(),
): CustomTripDate {
  if (!state.anchor) throw new Error("This trip has no dates yet.");
  if (state.lockedByBooking && !state.unlockedByCaptain) throw new Error("Flights are booked. Only the captain can unlock these dates.");
  if (state.mode === "strict" && !state.unlockedByCaptain) throw new Error("These dates are fixed. The captain can unlock other dates.");
  if (!isIsoDate(depart) || new Date(depart + "T00:00:00Z").toISOString().slice(0, 10) !== depart) {
    throw new Error("Choose a valid date.");
  }
  const floor = tripDateFloor(state.anchor.depart, state.explicit, today);
  if (depart < today || depart < floor) throw new Error("Choose " + floor + " or a later date.");
  return {
    ...makeTripDatePair(depart, addDaysIso(depart, state.anchor.nights), state.anchor.depart, "alt-" + depart),
    addedBy,
    addedAt: new Date().toISOString(),
  };
}

/** Whether the traveler's own words specified timing. Assistant suggestions never count. */
export function travelerSpecifiedTiming(texts: string | string[]): boolean {
  const all = Array.isArray(texts) ? texts : [texts];
  return all.some((text) => userGaveTiming(text));
}

type MetaObj = Record<string, any>;

/** Derive the canonical date state for a saved trip, including trips created before this state existed. */
export function dateStateFromTrip(
  metaInput: Record<string, unknown> | null | undefined,
  trip: { startDate?: string | null; endDate?: string | null } = {},
  today = currentDate(),
): TripDateState {
  const meta = (metaInput || {}) as MetaObj;
  const plan = (meta.plan || {}) as MetaObj;
  const profile = (meta.intakeProfile || {}) as MetaObj;
  const start = trip.startDate ? String(trip.startDate).slice(0, 10) : plan.dates?.anchorDepart || profile.dates?.start;
  const end = trip.endDate ? String(trip.endDate).slice(0, 10) : plan.dates?.anchorReturn || profile.dates?.end;
  const saved = (plan.dates?.system || meta.tripDateState) as TripDateState | undefined;
  if (
    saved?.version === 1 &&
    ((saved.anchor && saved.anchor.depart === start && saved.anchor.return === end) || (!saved.anchor && !start))
  ) {
    return structuredClone(saved);
  }
  const chat = Array.isArray(meta.travisChat) ? meta.travisChat : Array.isArray(meta.travisChat?.messages) ? meta.travisChat.messages : [];
  const userTexts: string[] = chat
    .filter((m: MetaObj) => m && m.role === "user" && typeof m.content === "string")
    .map((m: MetaObj) => m.content as string);
  // Legacy trips with no intake transcript are treated as chosen dates, so viewing them never moves them.
  const explicit = userTexts.length ? travelerSpecifiedTiming(userTexts) : true;
  const strict = profile.dates?.flexibility === "strict";
  return buildTripDateState({
    anchorDepart: start,
    anchorReturn: end,
    mode: strict ? "strict" : "flexible",
    flexibilityDays: plan.dates?.flexibilityDays || 0,
    events: [
      ...(plan.activities?.lockedAnchors || []),
      ...(profile.anchorEvents || []).filter((e: MetaObj) => e.locked),
    ],
    explicit: explicit || strict,
    preserveAnchor: true,
    today,
    vibe: plan.vibe || [],
    countryCode: plan.destination?.countryCode,
    destination: plan.destination?.label,
  });
}

export type DatePriceRow = {
  depart: string;
  return: string;
  flightTotal?: number | null;
  stayTotal?: number | null;
  tripTotal?: number | null;
  complete?: boolean;
};

export type DateComparison = {
  depart: string;
  return: string;
  totalPerPerson: number;
  deltaPerPerson: number | null;
  basis: "trip" | "flight" | "stay";
};

/** Compare real totals on one consistent basis and divide by the actual party size. */
export function compareTripDatePrices(
  anchor: { depart: string; return: string } | null,
  rows: DatePriceRow[],
  travelers: number,
): DateComparison[] {
  const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  const people = Math.max(1, Math.round(travelers || 1));
  const value = (r: DatePriceRow, basis: DateComparison["basis"]): number | null => {
    if (basis === "trip") return valid(r.flightTotal) && valid(r.stayTotal) ? r.flightTotal + r.stayTotal : null;
    if (basis === "flight") return valid(r.flightTotal) ? r.flightTotal : null;
    return valid(r.stayTotal) ? r.stayTotal : null;
  };
  const base = anchor ? rows.find((r) => r.depart === anchor.depart && r.return === anchor.return) : undefined;
  if (!base) return [];
  const basis = (["trip", "flight", "stay"] as const).find(
    (b) => value(base, b) != null && rows.some((r) => r !== base && value(r, b) != null),
  ) || (["trip", "flight", "stay"] as const).find((b) => value(base, b) != null);
  if (!basis) return [];
  const baseline = value(base, basis)!;
  return rows.flatMap((r) => {
    const v = value(r, basis);
    if (v == null) return [];
    return [{
      depart: r.depart,
      return: r.return,
      totalPerPerson: Math.round((v / people) * 100) / 100,
      deltaPerPerson: Math.round(((v - baseline) / people) * 100) / 100,
      basis,
    }];
  });
}

export function tripDateShortLabel(depart: string, ret: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const a = months[Number(depart.slice(5, 7)) - 1] + " " + Number(depart.slice(8, 10));
  if (depart.slice(0, 7) === ret.slice(0, 7)) return a + " – " + Number(ret.slice(8, 10));
  return a + " – " + months[Number(ret.slice(5, 7)) - 1] + " " + Number(ret.slice(8, 10));
}

export function formatTripDateMoney(amount: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(Math.round(amount));
  } catch {
    return currency + " " + Math.round(amount);
  }
}

export type TripDateCard = {
  kind: "dates";
  ref: string;
  airline?: never;
  title: string;
  sub: string;
  options: Array<{
    id: string;
    depart: string;
    return: string;
    label: string;
    delta: string;
    cheapest: boolean;
  }>;
};

export function buildTripDateCard(
  state: TripDateState,
  rows: DatePriceRow[],
  travelers: number,
  currency = "USD",
): TripDateCard {
  const comparisons = compareTripDatePrices(state.anchor, rows, travelers);
  const cheapest = comparisons.length > 1
    ? comparisons.reduce((a, b) => b.totalPerPerson < a.totalPerPerson ? b : a)
    : null;
  return {
    kind: "dates",
    ref: "dates:" + (state.anchor?.depart || "unset"),
    title: "Dates",
    sub: "",
    options: tripDateOptions(state).map((p) => {
      const c = comparisons.find((x) => x.depart === p.depart && x.return === p.return);
      const d = c?.deltaPerPerson == null ? 0 : Math.round(c.deltaPerPerson);
      return {
        id: p.id,
        depart: p.depart,
        return: p.return,
        label: tripDateShortLabel(p.depart, p.return),
        delta: !c || p.id === "d0" || d === 0
          ? ""
          : d < 0
            ? "save " + formatTripDateMoney(-d, currency)
            : "+" + formatTripDateMoney(d, currency),
        cheapest: Boolean(cheapest && c && cheapest === c),
      };
    }),
  };
}

/** Factual data for decision insights; no generated conclusion when no real saving exists. */
export function bestTripDateSaving(
  state: TripDateState,
  rows: DatePriceRow[],
  travelers: number,
  currency = "USD",
): Record<string, string | number> | null {
  const savings = compareTripDatePrices(state.anchor, rows, travelers)
    .filter((c) => c.deltaPerPerson != null && c.deltaPerPerson < 0)
    .filter((c) => tripDateOptions(state).some((p) => p.depart === c.depart && p.return === c.return))
    .sort((a, b) => a.deltaPerPerson! - b.deltaPerPerson!);
  const best = savings[0];
  if (!best) return null;
  return {
    depart: best.depart,
    return: best.return,
    savesPerPerson: Math.round(-best.deltaPerPerson! * 100) / 100,
    savesPerPersonFormatted: formatTripDateMoney(-best.deltaPerPerson!, currency),
    totalPerPerson: best.totalPerPerson,
    currency,
    basis: best.basis,
  };
}
