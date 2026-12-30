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
  const stops = normalizeCityStops(profile.cityStops, profile.flightLegs, home).map((s) => {
    if (s.nights) return s;
    const old = prev.find((p) => cityKey(p.city) === cityKey(s.city));
    return old?.nights ? { ...s, nights: old.nights } : s;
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
        const old = oldLegs.find((o) => cityKey(o.origin) === cityKey(l.origin) && cityKey(o.destination) === cityKey(l.destination));
        return old?.date ? { ...l, date: old.date } : l;
      })
    : oldLegs;
  return { ...profile, cityStops: stops, flightLegs: legs.length ? legs : undefined, dates };
}
