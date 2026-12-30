/**
 * Multi-city itineraries: how long in each city and which flights connect them.
 */
import type { FlightLeg } from "@/lib/ai/flight-intent";

export type CityStopInput = { city: string; nights?: number; area?: string };
export type CityStop = {
  index: number;
  city: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  /** Stay area chosen for this city in the creator chat. */
  area?: string;
  /** True when the traveler did not say how long and Travis split the time. */
  estimated?: boolean;
};

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const cityKey = (c?: string | null) =>
  String(c || "").split(",")[0]!.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
export const cityName = (c?: string | null) => String(c || "").split(",")[0]!.trim();

const CITY_ALIASES: Record<string, string> = {
  hk: "Hong Kong", hkg: "Hong Kong", hongkong: "Hong Kong",
  sg: "Singapore", sin: "Singapore", gz: "Guangzhou",
  bj: "Beijing", peking: "Beijing",
  nyc: "New York", newyorkcity: "New York", ny: "New York",
  la: "Los Angeles", sf: "San Francisco",
  cdmx: "Mexico City", tlv: "Tel Aviv", kl: "Kuala Lumpur",
  rio: "Rio de Janeiro", ldn: "London",
};

export function properCityName(c?: string | null): string {
  const name = cityName(c);
  const key = cityKey(name);
  if (Object.prototype.hasOwnProperty.call(CITY_ALIASES, key)) return CITY_ALIASES[key]!;
  if (name && (name === name.toLowerCase() || name === name.toUpperCase())) {
    return name.toLowerCase().split(/\s+/).map((w, i) =>
      i > 0 && /^(?:de|del|da|do|das|dos|la|le|di|am|on|upon)$/.test(w)
        ? w
        : w.charAt(0).toUpperCase() + w.slice(1)
    ).join(" ");
  }
  return name;
}

export const sameCityKey = (c?: string | null) => cityKey(properCityName(c));

export function pendingAreaCities(profile: {
  cityStops?: CityStopInput[];
  orientedCities?: string[];
  cityAreas?: Array<{ city: string; area: string }>;
}): string[] {
  const stops = profile.cityStops || [];
  if (stops.length < 2) return [];
  return stops.filter((s) => {
    const k = sameCityKey(s.city);
    return !s.area?.trim()
      && !(profile.orientedCities || []).some((c) => sameCityKey(c) === k)
      && !(profile.cityAreas || []).some((c) => c.area?.trim() && sameCityKey(c.city) === k);
  }).map((s) => properCityName(s.city));
}

export function isMultiCity(type?: string | null): boolean {
  return type === "multi_city" || type === "open_jaw";
}

/** Cities visited, in order, excluding the home city. */
export function citiesFromLegs(legs: FlightLeg[] = [], home?: string | null): string[] {
  if (legs.length < 2) return [];
  const homeKey = cityKey(home || legs[0]?.origin);
  const out: string[] = [];
  for (const leg of legs) {
    const c = cityName(leg.destination);
    const k = cityKey(c);
    if (!k || k === homeKey) continue;
    if (out.length && cityKey(out[out.length - 1]) === k) continue;
    out.push(c);
  }
  return out.slice(0, 5);
}

export function normalizeCityStops(
  stops: Array<{ city?: string | null; nights?: number | null; area?: string | null }> | null | undefined,
  legs: FlightLeg[] = [],
  home?: string | null,
): CityStopInput[] {
  const homeKey = cityKey(home);
  const given = (stops || [])
    .map((s) => ({
      city: cityName(s?.city).slice(0, 80),
      ...(typeof s?.nights === "number" && s.nights >= 1 ? { nights: Math.min(60, Math.round(s.nights)) } : {}),
      ...(typeof s?.area === "string" && s.area.trim() ? { area: s.area.trim().slice(0, 80) } : {}),
    }))
    .filter((s) => s.city && cityKey(s.city) !== homeKey)
    .slice(0, 5);
  const fromLegs = citiesFromLegs(legs, home);
  if (given.length >= 2) return given;
  if (fromLegs.length >= 2) {
    return fromLegs.map((city) => given.find((g) => cityKey(g.city) === cityKey(city)) || { city });
  }
  return [];
}

/** Build the full flight chain: home, each city, and home again unless not returning. */
export function legsForStops(stops: Array<{ city: string; checkIn?: string; checkOut?: string }>, home: string, returnsHome = true): FlightLeg[] {
  if (!stops.length) return [];
  const legs: FlightLeg[] = [];
  let from = home;
  for (const s of stops) {
    legs.push({ origin: from, destination: s.city, ...(s.checkIn ? { date: s.checkIn } : {}) });
    from = s.city;
  }
  const last = stops[stops.length - 1]!;
  if (returnsHome && home) legs.push({ origin: from, destination: home, ...(last.checkOut ? { date: last.checkOut } : {}) });
  return legs;
}

export function returnsHome(legs: FlightLeg[] = [], home?: string | null): boolean {
  if (legs.length < 2) return true;
  const h = cityKey(home || legs[0]?.origin);
  return cityKey(legs[legs.length - 1]?.destination) === h;
}

/**
 * Lay cities out on the calendar. Stated nights and stated leg dates win;
 * the rest of the trip is split evenly across the cities without a length.
 */
export function buildCityItinerary(input: {
  stops: CityStopInput[];
  legs?: FlightLeg[];
  start: string;
  end?: string | null;
}): CityStop[] {
  const { stops } = input;
  if (stops.length < 2 || !ISO.test(input.start)) return [];
  const legs = input.legs || [];
  const stated: Array<number | undefined> = stops.map((s, i) => {
    if (s.nights) return s.nights;
    const arrive = legs.find((l) => cityKey(l.destination) === cityKey(s.city))?.date;
    const leave = legs.find((l) => cityKey(l.origin) === cityKey(s.city))?.date;
    const a = i === 0 ? input.start : arrive;
    if (a && leave && ISO.test(a) && ISO.test(leave) && ms(leave) > ms(a)) return Math.round((ms(leave) - ms(a)) / DAY);
    return undefined;
  });
  const fixed = stated.reduce<number>((n, v) => n + (v || 0), 0);
  const open = stated.filter((v) => !v).length;
  const total = input.end && ISO.test(input.end) && ms(input.end) > ms(input.start) ? Math.round((ms(input.end) - ms(input.start)) / DAY) : 0;
  const remaining = Math.max(open, total - fixed);
  let left = open ? (total ? remaining : open * 3) : 0;
  let openLeft = open;
  let at = ms(input.start);
  return stops.map((s, index) => {
    let nights = stated[index];
    const estimated = !nights;
    if (!nights) {
      nights = Math.max(1, Math.round(left / openLeft));
      left -= nights;
      openLeft -= 1;
    }
    const checkIn = iso(at);
    at += nights * DAY;
    return { index, city: s.city, checkIn, checkOut: iso(at), nights, ...(s.area ? { area: s.area } : {}), ...(estimated ? { estimated: true } : {}) };
  });
}

/** Keep city stops and flight legs consistent on a profile. */
export function syncMultiCity<T extends {
  flightType?: string;
  flightLegs?: FlightLeg[];
  cityStops?: CityStopInput[];
  origin?: string;
  origins?: string[];
  dates: { start?: string; end?: string; nights?: number };
}>(profile: T, prior?: { cityStops?: CityStopInput[] }): T {
  if (!isMultiCity(profile.flightType)) return { ...profile, cityStops: undefined };
  const home = cityName(profile.origin || profile.origins?.[0] || profile.flightLegs?.[0]?.origin);
  const prev = prior?.cityStops || [];
  const stops = normalizeCityStops(
    profile.cityStops?.map((s) => ({ ...s, city: properCityName(s?.city) })),
    (profile.flightLegs || []).map((l) => ({
      ...l,
      ...(l.destination ? { destination: properCityName(l.destination) } : {}),
    })),
    home,
  ).map((s) => {
    const old = prev.find((p) => sameCityKey(p.city) === sameCityKey(s.city));
    return {
      ...s,
      ...(!s.nights && old?.nights ? { nights: old.nights } : {}),
      ...(!s.area && old?.area ? { area: old.area } : {}),
    };
  });
  if (stops.length < 2) return { ...profile, cityStops: undefined };
  const back = returnsHome(profile.flightLegs, home);
  const allStated = stops.every((s) => s.nights);
  const total = allStated ? stops.reduce((n, s) => n + s.nights!, 0) : 0;
  let dates = profile.dates;
  if (allStated) {
    dates = {
      ...dates,
      nights: total,
      ...(dates.start && ISO.test(dates.start) ? { end: iso(ms(dates.start) + total * DAY) } : {}),
    };
  }
  const oldLegs = profile.flightLegs || [];
  const legs = home
    ? legsForStops(stops, home, back).map((l) => {
        const old = oldLegs.find((o) => sameCityKey(o.origin) === sameCityKey(l.origin) && sameCityKey(o.destination) === sameCityKey(l.destination));
        return old?.date ? { ...l, date: old.date } : l;
      })
    : oldLegs;
  return { ...profile, cityStops: stops, flightLegs: legs.length ? legs : undefined, dates };
}


type EventAnchor = { title: string; date?: string; location?: string; notes?: string };
type EventProfile = {
  flightType?: string;
  flightLegs?: FlightLeg[];
  cityStops?: CityStopInput[];
  anchorEvents?: EventAnchor[];
  dates: { start?: string; end?: string; nights?: number; label?: string };
};

const validDay = (d?: string | null): d is string =>
  typeof d === "string" && ISO.test(d) && Number.isFinite(ms(d)) && iso(ms(d)) === d;
const eventWords = (s?: string | null) =>
  " " + String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";

/** Index of each visit to the city where an event takes place. */
function eventCityIndexes(stops: CityStopInput[], event: EventAnchor): number[] {
  const find = (text?: string): number[] => {
    if (!text?.trim()) return [];
    const hay = eventWords(text);
    return stops.flatMap((s, i) => {
      if (sameCityKey(s.city) === sameCityKey(text)) return [i];
      const key = sameCityKey(s.city);
      const aliases = key === "guangzhou" ? ["Canton"]
        : key === "hongkong" ? ["HK", "HKG"]
        : key === "newyork" ? ["NYC"]
        : [];
      const names = [properCityName(s.city), cityName(s.city), ...aliases];
      return names.some((n) => cityKey(n) && hay.includes(eventWords(n))) ? [i] : [];
    });
  };
  const located = find(event.location);
  return located.length ? located : find(event.title);
}

const EVENT_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Research stores the end of an event in its notes, sometimes followed by other phases. */
function eventEnd(event: EventAnchor): string {
  const start = event.date!;
  const notes = event.notes || "";
  const month = "(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)";
  const re = new RegExp(
    "\\b(\\d{4}-\\d{2}-\\d{2})\\b"
    + "|\\b(" + month + ")\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|to|through)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?(?:,?\\s+(20\\d{2}))?\\b"
    + "|\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|to|through)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?\\s+(?:of\\s+)?(" + month + ")\\b(?:,?\\s+(20\\d{2}))?",
    "gi",
  );
  const found: Array<{ date: string; last: string; index: number; end: number }> = [];
  const make = (m: string, d: string, year?: string) => {
    const mi = EVENT_MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1;
    let y = Number(year || start.slice(0, 4));
    if (!year && mi < Number(start.slice(5, 7)) - 6) y += 1;
    return y + "-" + String(mi).padStart(2, "0") + "-" + String(Number(d)).padStart(2, "0");
  };
  for (const m of notes.matchAll(re)) {
    let date: string;
    let last: string;
    if (m[1]) date = last = m[1];
    else if (m[2]) {
      date = make(m[2], m[3]!, m[5]);
      last = m[4] ? make(m[2], m[4], m[5]) : date;
    } else {
      date = make(m[8]!, m[6]!, m[9]);
      last = m[7] ? make(m[8]!, m[7]!, m[9]) : date;
    }
    found.push({ date, last, index: m.index!, end: m.index! + m[0].length });
  }
  for (let i = 0; i < found.length; i++) {
    const f = found[i]!;
    const before = notes.slice(Math.max(0, f.index - 24), f.index);
    let end: string | undefined;
    if (f.date === start) {
      if (f.last > start) end = f.last;
      else {
        const n = found[i + 1];
        if (n && /^\s*(?:-|–|—|to|through|until)\s*$/i.test(notes.slice(f.end, n.index))) end = n.last;
      }
    } else if (/(?:\bend(?:s|ing)?(?:\s+date)?|\buntil|\bthrough)\s*(?:on|is)?\s*[:=]?\s*$/i.test(before)) {
      end = f.last;
    }
    if (validDay(end) && end >= start) return end;
  }
  return start;
}

/**
 * Place a multi-city trip around events in its cities, keeping each city's nights.
 * An existing itinerary that already covers the events stays as it is.
 */
export function alignEventCityDates<T extends EventProfile>(
  profile: T,
  options?: { anchors?: EventAnchor[] },
): T {
  const stops = profile.cityStops || [];
  if (!isMultiCity(profile.flightType) || stops.length < 2) return profile;
  const anchors = (options?.anchors || profile.anchorEvents || [])
    .filter((e) => validDay(e.date))
    .map((e) => ({ event: e, indexes: eventCityIndexes(stops, e) }))
    .filter((e) => e.indexes.length > 0)
    .sort((a, b) => a.event.date!.localeCompare(b.event.date!));
  const later = anchors.filter((a) => a.indexes[0]! > 0);
  if (!later.length) return profile;

  const currentStart = validDay(profile.dates.start) ? profile.dates.start : undefined;
  const baselineStart = currentStart || later[0]!.event.date!;
  const baselineEnd = currentStart
    ? profile.dates.end
    : profile.dates.nights ? iso(ms(baselineStart) + profile.dates.nights * DAY) : undefined;
  // Preserve the actual split of this itinerary, including cities whose length was estimated.
  const baseline = buildCityItinerary({
    stops,
    legs: profile.flightLegs,
    start: baselineStart,
    end: baselineEnd,
  });
  if (baseline.length < 2) return profile;
  const fixedNights = baseline.map((s) => ({ city: s.city, nights: s.nights, ...(s.area ? { area: s.area } : {}) }));

  const coversStop = (stop: CityStop, event: EventAnchor) => {
    const start = event.date!;
    const lastDay = eventEnd(event);
    // If the event is longer than the stay, cover as much as possible from its first day.
    const possibleEnd = iso(ms(start) + (stop.nights - 1) * DAY);
    const end = lastDay < possibleEnd ? lastDay : possibleEnd;
    return stop.checkIn <= start && end < stop.checkOut;
  };
  const covered = (itinerary: CityStop[], a: typeof anchors[number]) =>
    a.indexes.some((i) => Boolean(itinerary[i] && coversStop(itinerary[i]!, a.event)));
  if (currentStart && later.every((a) => covered(baseline, a))) return profile;

  const choices = currentStart ? later : anchors;
  const candidates = choices.map((a) => {
    const index = a.indexes[0]!;
    const before = baseline.slice(0, index).reduce((n, s) => n + s.nights, 0);
    const start = iso(ms(a.event.date!) - before * DAY);
    const itinerary = buildCityItinerary({ stops: fixedNights, start });
    return {
      start,
      itinerary,
      score: anchors.filter((other) => covered(itinerary, other)).length,
    };
  });
  // Prefer covering as many events as possible; keep chronological order on ties.
  const best = candidates.reduce((a, b) => b.score > a.score ? b : a);
  const start = best.start;
  const end = best.itinerary[best.itinerary.length - 1]!.checkOut;
  const delta = currentStart ? ms(start) - ms(currentStart) : 0;

  let flightLegs = profile.flightLegs;
  if (flightLegs?.length) {
    if (currentStart) {
      flightLegs = flightLegs.map((l) => validDay(l.date) ? { ...l, date: iso(ms(l.date) + delta) } : l);
    } else {
      flightLegs = flightLegs.map((l) => {
        if (!validDay(l.date)) return l;
        const arriving = best.itinerary.find((s) => sameCityKey(s.city) === sameCityKey(l.destination));
        if (arriving) return { ...l, date: arriving.checkIn };
        const leaving = [...best.itinerary].reverse().find((s) => sameCityKey(s.city) === sameCityKey(l.origin));
        return leaving ? { ...l, date: leaving.checkOut } : l;
      });
    }
  }
  return {
    ...profile,
    dates: {
      ...profile.dates,
      start,
      end,
      nights: baseline.reduce((n, s) => n + s.nights, 0),
      ...(profile.dates.label ? { label: start + " → " + end } : {}),
    },
    ...(flightLegs ? { flightLegs } : {}),
  };
}

/** Initial trip start derived from an event, accounting for cities visited before it. */
export function tripStartForEvent(profile: EventProfile, event: EventAnchor | undefined): string | undefined {
  if (!event?.date) return undefined;
  const aligned = alignEventCityDates({
    ...profile,
    dates: { nights: profile.dates.nights, start: undefined as string | undefined },
    anchorEvents: [event],
  });
  return aligned.dates.start || event.date;
}
