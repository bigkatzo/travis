import { currentDate } from "@/lib/ai/current-date";

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const MIN_LEAD_DAYS = 10;
export const MONTH_END_DAYS = 7;

const MONTHS: Record<string, number> = {
  january: 0, jan: 0, enero: 0, february: 1, feb: 1, febrero: 1, march: 2, mar: 2, marzo: 2,
  april: 3, apr: 3, abril: 3, may: 4, mayo: 4, june: 5, jun: 5, junio: 5, july: 6, jul: 6, julio: 6,
  august: 7, aug: 7, agosto: 7, september: 8, sep: 8, sept: 8, septiembre: 8, october: 9, oct: 9, octubre: 9,
  november: 10, nov: 10, noviembre: 10, december: 11, dec: 11, diciembre: 11,
};
const MONTH_RE = new RegExp("\\b(" + Object.keys(MONTHS).join("|") + ")\\b", "gi");

const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** Days left in the current month after today (Dec 29 -> 2). */
export function daysLeftInMonth(today: string): number {
  const d = new Date(today + "T00:00:00Z");
  return daysInMonth(d.getUTCFullYear(), d.getUTCMonth()) - d.getUTCDate();
}

/** Earliest start Travis may propose when the traveler gave no dates: about 10 days out, and next month once this month is nearly over. */
export function earliestProposedStart(today: string = currentDate()): string {
  let earliest = addDays(today, MIN_LEAD_DAYS);
  if (daysLeftInMonth(today) < MONTH_END_DAYS) {
    const d = new Date(today + "T00:00:00Z");
    const nextMonth = iso(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    if (nextMonth > earliest) earliest = nextMonth;
  }
  return earliest;
}

/** Move a proposed range forward so it starts no earlier than earliestProposedStart, keeping its length. */
export function clampProposedRange(start: string, end: string, today: string = currentDate()): { start: string; end: string; moved: boolean } {
  if (!ISO.test(start) || !ISO.test(end)) return { start, end, moved: false };
  const earliest = earliestProposedStart(today);
  if (start >= earliest) return { start, end, moved: false };
  const nights = Math.max(1, Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / DAY));
  return { start: earliest, end: addDays(earliest, nights), moved: true };
}

/**
 * Next occurrence of a month named without a year.
 * A month that already passed means next year. The current month counts as passed for proposals
 * when it is nearly over or the proposed start would be sooner than the minimum lead time.
 */
export function nextMonthOccurrence(month: number, today: string = currentDate(), proposed = true): { year: number; start: string; end: string } {
  const d = new Date(today + "T00:00:00Z");
  let year = d.getUTCFullYear();
  const current = d.getUTCMonth();
  if (month < current) year += 1;
  else if (month === current && proposed && iso(year, month, daysInMonth(year, month)) < earliestProposedStart(today)) year += 1;
  return { year, start: iso(year, month, 1), end: iso(year, month, daysInMonth(year, month)) };
}

/** Month index named in text without a year right after it, or null. */
export function yearlessMonthInText(text: string): number | null {
  const t = String(text || "").toLowerCase();
  for (const m of t.matchAll(MONTH_RE)) {
    const word = m[1]!;
    if (word === "may" && !/\b(in|for|early|mid|late|next|of)\s+may\b/.test(t)) continue;
    const after = t.slice((m.index ?? 0) + word.length, (m.index ?? 0) + word.length + 12);
    if (/^\s*,?\s*(of\s+)?20\d{2}\b/.test(after)) return null;
    return MONTHS[word]!;
  }
  return null;
}

const DATE_WORDS = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}(st|nd|rd|th)|next (week|month|weekend)|this (week|weekend|month)|tomorrow|tonight|weekend|20\d{2}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i;
const CUE_WORDS = /\b(ski\w*|snowboard\w*|carnival|carnaval|d[ií]a de (los )?muertos|day of the dead|f1|formula 1|grand prix|gp|spring break|cherry blossoms?|sakura|oktoberfest|christmas|navidad|new year|a[ñn]o nuevo|easter|semana santa|holiday|festival|concert|wedding|conference|fair|expo|marathon|world cup|olympics|season|temporada)\b/i;

/** True when the traveler named dates, a month, or a dated cue, so their timing wins over defaults. */
export function userGaveTiming(texts: string | string[]): boolean {
  const all = Array.isArray(texts) ? texts.join("\n") : texts;
  return DATE_WORDS.test(all) || CUE_WORDS.test(all);
}

/**
 * Adjust dates Travis proposed or defaulted.
 * - A yearless month the traveler named rolls to its next occurrence.
 * - With no timing from the traveler, the proposal starts at least about 10 days out and not in a month that is nearly over.
 * - Explicit dates from the traveler are left alone, apart from the existing past-date guard.
 */
export function adjustProposedDates(
  start: string,
  end: string,
  userTexts: string | string[],
  today: string = currentDate(),
): { start: string; end: string; changed: boolean } {
  if (!ISO.test(start) || !ISO.test(end)) return { start, end, changed: false };
  const texts = Array.isArray(userTexts) ? userTexts : [userTexts];
  const joined = texts.join("\n");
  const month = yearlessMonthInText(joined);
  if (month !== null) {
    const s = new Date(start + "T00:00:00Z");
    if (s.getUTCMonth() === month) {
      const next = nextMonthOccurrence(month, today);
      if (s.getUTCFullYear() < next.year) {
        const shift = next.year - s.getUTCFullYear();
        const e = new Date(end + "T00:00:00Z");
        const ns = iso(s.getUTCFullYear() + shift, s.getUTCMonth(), s.getUTCDate());
        const ne = iso(e.getUTCFullYear() + shift, e.getUTCMonth(), e.getUTCDate());
        return { start: ns, end: ne, changed: true };
      }
    }
    return { start, end, changed: false };
  }
  if (userGaveTiming(joined)) return { start, end, changed: false };
  const clamped = clampProposedRange(start, end, today);
  return { start: clamped.start, end: clamped.end, changed: clamped.moved };
}

export const DATE_PROPOSAL_RULES =
  "Date proposals when the traveler has not given strict dates, most important first: " +
  "(1) Explicit dates or windows from the traveler always win. Next come explicit cues such as ski trip (snow season for that region: Dec-Mar in the Alps and Rockies, Jun-Sep in the Andes and New Zealand), Carnival in Rio, Dia de Muertos (Oct 31-Nov 2), F1 in a city, spring break (Mar-Apr), cherry blossoms, Oktoberfest; for anything date-specific use researched dates for the next upcoming occurrence and never guess a year. " +
  "(2) Without a cue, propose the nearest sensible future window: never a past date, never the current month when it is nearly over (late December means January or a bit later), and never about 11 months away such as next November unless the traveler asked for it or it is clearly the best season or the named event. Weigh the destination's best time to visit and interest windows that match the group, and mention a strong one briefly as an option without forcing it. " +
  "(3) Always year-correct: a named month that already passed this year means next year.";
