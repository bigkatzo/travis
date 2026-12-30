/**
 * On-demand searches for the in-trip Travis chat.
 * Each request is its own search inside the trip's fixed anchors (dates, destination).
 * Results are appended to explore_items; only the affected category is replaced.
 */
import { and, eq } from "drizzle-orm";
import { requireDb, schema } from "@/db";
import { resolveLocation } from "@/lib/ai/search-orchestrator";
import { rankFlightOffers, rankStayOptions } from "@/lib/ai/trip-planner";
import type { TripProfile } from "@/lib/ai/trip-profile";
import { TripQueryPlanSchema } from "@/lib/ai/schemas";
import { searchDuffelPlaces, searchFlights } from "@/lib/providers/duffel";
import { searchStays } from "@/lib/providers/nuitee";
import { getGoogleMapsApiKey, isGoogleMapsConfigured } from "@/lib/providers/env";
import { providerFetch } from "@/lib/providers/http";
import { placePhotoProxyUrl } from "@/lib/providers/place-photos";
import { recommendationsToExploreItems } from "@/lib/trips/explore-persist";
import { extractPlacesFromSearch } from "@/lib/browse/extract-places";
import { searchWeb } from "@/lib/browse/research";

type Db = ReturnType<typeof requireDb>;

export type PlaceSearchRequest = {
  query: string;
  when: "now" | "tonight" | "tomorrow" | "trip" | null;
  nearMe: boolean;
  kind: "food" | "activity";
};

export type FoundPlace = {
  ref: string;
  id: string;
  kind: "food" | "activity";
  name: string;
  address: string | null;
  rating: number | null;
  hours: string | null;
  openThen: boolean | null;
  mapsUrl: string | null;
};

export type FoundFlight = { ref: string; airline: string; route: string; dates: string; stops: number; ppUsd: number | null };
export type FoundStay = { ref: string; name: string; priceUsd: number | null };

export async function bookedKinds(db: Db, tripId: string): Promise<{ flight: boolean; stay: boolean }> {
  const rows = await db
    .select({ type: schema.bookings.bookingType, status: schema.bookings.status })
    .from(schema.bookings)
    .where(eq(schema.bookings.tripId, tripId));
  const live = rows.filter((r) => r.status === "confirmed" || r.status === "authorized");
  const plan = await db
    .select({ title: schema.planItems.title, status: schema.planItems.bookingStatus })
    .from(schema.planItems)
    .where(eq(schema.planItems.tripId, tripId));
  return {
    flight: live.some((r) => r.type === "flight"),
    stay: live.some((r) => r.type === "stay") || plan.some((p) => p.status === "booked" && /hotel|stay|hostel|apartment/i.test(p.title)),
  };
}

// ---------- places ----------

type GPlace = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string | null;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  types?: string[];
  photos?: Array<{ name?: string }>;
  googleMapsUri?: string;
  utcOffsetMinutes?: number;
  currentOpeningHours?: { openNow?: boolean };
  regularOpeningHours?: {
    weekdayDescriptions?: string[];
    periods?: Array<{ open?: { day?: number; hour?: number; minute?: number }; close?: { day?: number; hour?: number; minute?: number } }>;
  };
};

function localClock(tz: string, offsetDays: number) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { day, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

/** null when hours are unknown. */
function openAt(p: GPlace, day: number, minutes: number): boolean | null {
  const periods = p.regularOpeningHours?.periods;
  if (!periods?.length) return null;
  const t = day * 1440 + minutes;
  for (const per of periods) {
    if (!per.open) continue;
    if (!per.close) return true; // open 24 hours
    const start = (per.open.day ?? 0) * 1440 + (per.open.hour ?? 0) * 60 + (per.open.minute ?? 0);
    let end = (per.close.day ?? 0) * 1440 + (per.close.hour ?? 0) * 60 + (per.close.minute ?? 0);
    if (end <= start) end += 7 * 1440;
    if ((t >= start && t < end) || (t + 7 * 1440 >= start && t + 7 * 1440 < end)) return true;
  }
  return false;
}

function hoursFor(p: GPlace, day: number): string | null {
  const d = p.regularOpeningHours?.weekdayDescriptions;
  if (!d?.length) return null;
  // Google lists Monday first.
  return d[(day + 6) % 7] || null;
}

export async function findPlaces(input: {
  db: Db;
  tripId: string;
  memberId: string;
  request: PlaceSearchRequest;
  profile: TripProfile;
  destination: string;
  timeZone: string;
  here: { lat: number; lng: number } | null;
  /** Names already shown, skipped when the traveler asks for other options. */
  excludeNames?: string[];
}): Promise<{ places: FoundPlace[]; searchedFor: string; near: string }> {
  const { request, profile } = input;
  if (!isGoogleMapsConfigured()) return { places: [], searchedFor: request.query, near: input.destination };
  const diet = [profile.dietary?.notes || "", ...(profile.dietary?.profiles || [])].join(" ").toLowerCase();
  let query = request.query.trim();
  const dietWord = /vegan/.test(diet) ? "vegan" : /vegetarian/.test(diet) ? "vegetarian" : /kosher/.test(diet) ? "kosher" : /halal/.test(diet) ? "halal" : /gluten/.test(diet) ? "gluten free" : "";
  if (dietWord && request.kind === "food" && !query.toLowerCase().includes(dietWord)) query = `${dietWord} ${query}`;

  let center: { lat: number; lng: number } | null = null;
  let near = input.destination;
  if (request.nearMe && input.here) {
    center = input.here;
    near = "your current location";
  } else {
    const pin = profile.areaPins?.[0];
    if (profile.preferredArea) near = `${profile.preferredArea}, ${input.destination}`;
    else if (pin) center = { lat: pin.lat, lng: pin.lng };
  }
  const textQuery = request.nearMe && input.here ? `${query} near me` : `${query} in ${near}`;

  const body: Record<string, unknown> = { textQuery, pageSize: 12 };
  if (center) body.locationBias = { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: request.nearMe ? 3000 : 15000 } };
  if (request.when === "now") body.openNow = true;
  const res = await providerFetch<{ places?: GPlace[] }>({
    provider: "google_maps",
    url: "https://places.googleapis.com/v1/places:searchText",
    method: "POST",
    timeoutMs: 12_000,
    headers: {
      "X-Goog-Api-Key": getGoogleMapsApiKey()!,
      "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.types,places.photos,places.googleMapsUri,places.currentOpeningHours,places.regularOpeningHours,places.utcOffsetMinutes",
    },
    body,
  }).catch(() => ({ places: [] as GPlace[] }));

  const tz = input.timeZone || "UTC";
  const target = request.when === "tonight"
    ? { ...localClock(tz, 0), minutes: 20 * 60 }
    : request.when === "tomorrow"
      ? { ...localClock(tz, 1), minutes: 13 * 60 }
      : request.when === "now" ? localClock(tz, 0) : null;

  let candidates = (res.places ?? []).filter((p) => p.id && p.displayName?.text);
  const openState = (p: GPlace): boolean | null => {
    if (!target) return null;
    if (request.when === "now" && typeof p.currentOpeningHours?.openNow === "boolean") return p.currentOpeningHours.openNow;
    return openAt(p, target.day, target.minutes);
  };
  if (target) {
    const open = candidates.filter((p) => openState(p) !== false);
    if (open.length) candidates = open;
  }
  const excluded = new Set((input.excludeNames || []).map((n) => n.trim().toLowerCase()));
  if (excluded.size) candidates = candidates.filter((p) => !excluded.has(String(p.displayName?.text || "").trim().toLowerCase()));
  candidates = candidates.slice(0, 4);

  // Google Places unavailable or empty: use web research and keep only named places it actually found.
  if (!candidates.length) {
    const web = await searchWeb([textQuery, `${query} ${near} guide`], { maxResults: 8 }).catch(() => ({ hits: [], costMicrocents: 0 }));
    const extracted = await extractPlacesFromSearch({ hits: web.hits, destination: near, timeoutMs: 25_000 }).catch(() => ({ places: [], costMicrocents: 0 }));
    const wantFood = request.kind === "food";
    const picked = extracted.places
      .filter((x) => !excluded.has(String(x.name || "").trim().toLowerCase()))
      .filter((x) => x.name?.trim() && (wantFood ? /food|restaurant|cafe|bar|eat|drink|coffee/i.test(String(x.kind)) || !/hotel|stay|lodging/i.test(String(x.kind)) : !/hotel|lodging/i.test(String(x.kind))))
      .sort((a, b) => {
        if (!dietWord) return 0;
        const score = (x: typeof a) => (web.hits.some((h) => `${h.title} ${h.snippet}`.toLowerCase().includes(x.name.toLowerCase()) && `${h.title} ${h.snippet}`.toLowerCase().includes(dietWord)) || (x.note || "").toLowerCase().includes(dietWord) ? 1 : 0);
        return score(b) - score(a);
      })
      .slice(0, 4);
    const existingWeb = await input.db.select().from(schema.exploreItems).where(eq(schema.exploreItems.tripId, input.tripId));
    const outWeb: FoundPlace[] = [];
    for (const x of picked) {
      const kind: "food" | "activity" = wantFood || /food|restaurant|cafe|bar/i.test(String(x.kind)) ? "food" : "activity";
      const externalId = `web:${x.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
      let row = existingWeb.find((e) => e.externalId === externalId);
      const source = x.citations?.[0]?.sourceUrl || null;
      if (!row) {
        const [inserted] = await input.db.insert(schema.exploreItems).values({
          tripId: input.tripId,
          category: kind,
          provider: "curated",
          externalId,
          title: x.name.trim(),
          location: { address: x.area || null },
          metadata: {
            buckets: ["curated"],
            foundInChat: true,
            note: x.note || "",
            pin: { placeId: externalId, name: x.name.trim(), types: [String(x.kind || kind)], source: "curated", sourceUrl: source },
            ui: { id: externalId, name: x.name.trim(), category: kind, note: x.note || "", sourceUrl: source, bookingUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${x.name} ${near}`)}`, bookingChannel: "Google Maps" },
          },
          createdByMemberId: input.memberId,
        }).returning();
        row = inserted;
      }
      if (!row) continue;
      outWeb.push({ ref: `${row.category}:${row.id}`, id: row.id, kind, name: row.title, address: x.area || null, rating: null, hours: null, openThen: null, mapsUrl: null, ...(x.note ? { note: x.note } : {}) } as FoundPlace);
    }
    return { places: outWeb, searchedFor: query, near };
  }

  const existing = await input.db.select().from(schema.exploreItems).where(eq(schema.exploreItems.tripId, input.tripId));
  const out: FoundPlace[] = [];
  for (const p of candidates) {
    const types = (p.types || []).join(" ").toLowerCase();
    const kind: "food" | "activity" = /restaurant|cafe|coffee|bar|bakery|food|meal|dining|night_club|wine|brewery/.test(types) ? "food" : request.kind;
    let row = existing.find((e) => e.externalId === p.id && (e.category === "food" || e.category === "activity"));
    const photo = p.photos?.[0]?.name ? placePhotoProxyUrl(p.photos[0].name) : "";
    if (!row) {
      const [inserted] = await input.db.insert(schema.exploreItems).values({
        tripId: input.tripId,
        category: kind,
        provider: "google_places",
        externalId: p.id!,
        title: p.displayName!.text!,
        currency: null,
        location: { lat: p.location?.latitude ?? null, lng: p.location?.longitude ?? null, address: p.formattedAddress ?? null },
        metadata: {
          buckets: ["places"],
          foundInChat: true,
          pin: { placeId: p.id, name: p.displayName!.text, types: p.types || [], rating: p.rating ?? null, source: "google_places", ...(photo ? { photo } : {}) },
          ui: {
            id: p.id,
            name: p.displayName!.text,
            category: kind,
            rating: p.rating ?? null,
            ...(photo ? { photo } : {}),
            bookingUrl: p.googleMapsUri || `https://www.google.com/maps/place/?q=place_id:${p.id}`,
            bookingChannel: "Google Maps",
          },
        },
        createdByMemberId: input.memberId,
      }).returning();
      row = inserted;
    }
    if (!row) continue;
    out.push({
      ref: `${row.category}:${row.id}`,
      id: row.id,
      kind: row.category as "food" | "activity",
      name: row.title,
      address: p.formattedAddress ?? null,
      rating: p.rating ?? null,
      hours: hoursFor(p, target?.day ?? localClock(tz, 0).day),
      openThen: openState(p),
      mapsUrl: p.googleMapsUri ?? null,
    });
  }
  return { places: out, searchedFor: query, near };
}

// ---------- flights ----------

async function airportFor(name: string): Promise<string | null> {
  if (!name.trim()) return null;
  const direct = await resolveLocation(name, "flight_destination").catch(() => null);
  if (direct?.duffel?.iataCode) return direct.duffel.iataCode;
  const hits = await searchDuffelPlaces(name).catch(() => []);
  return hits.find((h) => h.iataCode)?.iataCode ?? null;
}

async function destinationAirport(plan: { destination: { raw?: string; label?: string; duffel?: { iataCode?: string } | null } }, profile: TripProfile): Promise<string | null> {
  if (plan.destination.duffel?.iataCode) return plan.destination.duffel.iataCode;
  const raw = plan.destination.raw || plan.destination.label || profile.destination || "";
  const own = await airportFor(raw);
  if (own) return own;
  // Island / region destinations: use the arrival airport the trip already named (e.g. Baltra).
  const home = (profile.origin || "").toLowerCase();
  for (const leg of profile.flightLegs || []) {
    for (const name of [leg.destination, leg.origin]) {
      if (!name || name.toLowerCase() === home) continue;
      const code = await airportFor(name);
      if (code) return code;
    }
  }
  for (const ev of profile.anchorEvents || []) {
    const m = /([A-Z][a-z]+)\s+Airport/.exec(ev.location || "");
    if (m) {
      const code = await airportFor(m[1]!);
      if (code) return code;
    }
  }
  return null;
}

export function planOf(meta: Record<string, unknown>) {
  const parsed = TripQueryPlanSchema.safeParse(meta.plan);
  return parsed.success ? parsed.data : null;
}

async function replaceCategory(db: Db, tripId: string, memberId: string, category: "flight" | "stay", items: ReturnType<typeof recommendationsToExploreItems>) {
  await db.delete(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, tripId), eq(schema.exploreItems.category, category)));
  const rows = items.filter((i) => i.category === category);
  if (!rows.length) return [];
  return db.insert(schema.exploreItems).values(rows.map((item) => ({
    tripId,
    category: item.category,
    provider: item.provider ?? null,
    externalId: item.externalId ?? null,
    title: item.title,
    priceMinor: item.priceMinor ?? null,
    currency: item.currency ?? null,
    cancellationPolicy: item.cancellationPolicy ?? null,
    location: item.location ?? null,
    metadata: item.metadata || {},
    createdByMemberId: memberId,
  }))).returning();
}

export async function searchTripFlights(input: {
  db: Db;
  tripId: string;
  memberId: string;
  meta: Record<string, unknown>;
  profile: TripProfile;
  replace: boolean;
}): Promise<{ flights: FoundFlight[]; problem: string | null; origin: string | null; destination: string | null }> {
  const plan = planOf(input.meta);
  const originName = input.profile.origin || plan?.origin.raw || "";
  if (!plan) return { flights: [], problem: "trip plan missing", origin: originName, destination: null };
  if (!originName || /^flexible/i.test(originName)) return { flights: [], problem: "origin unknown", origin: null, destination: null };
  const origin = await airportFor(originName);
  const destination = await destinationAirport(plan, input.profile);
  if (!origin || !destination) return { flights: [], problem: !origin ? `could not find an airport for ${originName}` : "could not find the arrival airport", origin: originName, destination: plan.destination.raw };
  const depart = plan.dates.anchorDepart;
  const ret = plan.dates.anchorReturn;
  const oneWay = input.profile.flightType === "one_way";
  const offers = await searchFlights({
    slices: [
      { origin, destination, departureDate: depart },
      ...(oneWay ? [] : [{ origin: destination, destination: origin, departureDate: ret }]),
    ],
    passengers: Array.from({ length: Math.max(1, plan.party.adults) }, () => ({ type: "adult" as const })),
    cabinClass: plan.flights.cabinClass,
  }).catch(() => null);
  if (!offers) return { flights: [], problem: "flight search failed", origin: originName, destination };
  const ranked = rankFlightOffers(offers, { hideTestInventory: process.env.NODE_ENV === "production" });
  const nextPlan = { ...plan, origin: { ...plan.origin, raw: originName, duffel: { iataCode: origin, type: "city" as const, airportCodes: [origin] } } };
  const items = recommendationsToExploreItems({
    plan: nextPlan,
    recommendations: { flights: ranked, stays: { best_overall: [], cheapest: [], best_refundable_value: [] }, places: [], friendPicks: [], diningHandoffs: [], perPerson: { cheapestFlight: null, cheapestStay: null, tripEstimate: null } } as never,
    dateMatrix: [],
    advocacyHighlights: [],
  }).filter((i) => i.category === "flight");
  if (input.replace && items.length) await replaceCategory(input.db, input.tripId, input.memberId, "flight", items);
  const flights: FoundFlight[] = items.slice(0, 3).map((i) => {
    const ui = (i.metadata.ui || {}) as Record<string, unknown>;
    return {
      ref: `flight:${String(ui.id || i.externalId)}`,
      airline: String(ui.airline || i.title),
      route: `${origin} to ${destination}`,
      dates: String(ui.dates || `${depart} to ${ret}`),
      stops: Number(ui.stops ?? 0),
      ppUsd: typeof ui.ppUsd === "number" ? ui.ppUsd : null,
    };
  });
  return { flights, problem: flights.length ? null : "no flights found", origin: originName, destination };
}

// ---------- stays (only when the stay or area anchor is unlocked) ----------

export async function searchTripStays(input: {
  db: Db;
  tripId: string;
  memberId: string;
  meta: Record<string, unknown>;
  profile: TripProfile;
  area: string | null;
  /** Keep existing stays and add new ones (other options). */
  append?: boolean;
  excludeNames?: string[];
}): Promise<FoundStay[]> {
  const plan = planOf(input.meta);
  if (!plan) return [];
  const area = input.area || input.profile.preferredArea || "";
  const where = area ? `${area}, ${plan.destination.raw}` : plan.destination.raw;
  const geo = area ? await resolveLocation(where, "stay_destination").catch(() => null) : null;
  const placeId = geo?.nuitee?.placeId || plan.destination.nuitee?.placeId;
  const stays = await searchStays({
    checkin: plan.dates.anchorDepart,
    checkout: plan.dates.anchorReturn,
    currency: plan.currency,
    occupancies: plan.party.rooms.map((r) => ({ adults: r.adults, children: r.children })),
    ...(placeId ? { placeId } : { cityName: where }),
    limit: 30,
  }).catch(() => []);
  if (!stays.length) return [];
  const ranked = rankStayOptions(stays);
  const items = recommendationsToExploreItems({
    plan,
    recommendations: { flights: { best_overall: [], cheapest: [], fastest_nonstop: [], best_refundable_value: [] }, stays: ranked, places: [], friendPicks: [], diningHandoffs: [], perPerson: { cheapestFlight: null, cheapestStay: null, tripEstimate: null } } as never,
    dateMatrix: [],
    advocacyHighlights: [],
  }).filter((i) => i.category === "stay");
  let rows;
  if (input.append) {
    const existing = await input.db.select().from(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, input.tripId), eq(schema.exploreItems.category, "stay")));
    const have = new Set(existing.map((e) => e.externalId));
    const fresh = items.filter((i) => !have.has(i.externalId ?? null) && !(input.excludeNames || []).some((n) => n.toLowerCase() === i.title.toLowerCase())).slice(0, 3);
    rows = fresh.length ? await input.db.insert(schema.exploreItems).values(fresh.map((item) => ({
      tripId: input.tripId, category: item.category, provider: item.provider ?? null, externalId: item.externalId ?? null, title: item.title,
      priceMinor: item.priceMinor ?? null, currency: item.currency ?? null, cancellationPolicy: item.cancellationPolicy ?? null, location: item.location ?? null,
      metadata: item.metadata || {}, createdByMemberId: input.memberId,
    }))).returning() : [];
  } else {
    rows = await replaceCategory(input.db, input.tripId, input.memberId, "stay", items);
  }
  return rows.slice(0, 3).map((r) => ({ ref: `stay:${String(((r.metadata as Record<string, unknown>).ui as Record<string, unknown> | undefined)?.id || r.externalId)}`, name: r.title, priceUsd: r.priceMinor != null ? r.priceMinor / 100 : null }));
}

// ---------- date options ----------

export type DatePairOption = { depart: string; ret: string };
export type ChatCard = { ref: string; kind: "flight" | "stay" | "food" | "activity"; title: string; sub: string; tag?: string; price?: string; thumb?: string };

const DAY_MS = 86_400_000;
export const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const nightsBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
export const pairKey = (p: DatePairOption) => `${p.depart}/${p.ret}`;

export function dateLabel(depart: string, ret: string): string {
  const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  return `${fmt(depart)} - ${fmt(ret)}`;
}

/** Dates are strict only when the traveler said so, or a locked dated event pins the trip. */
export function datesAreStrict(profile: TripProfile, extraText = ""): boolean {
  if (profile.dates?.flexibility === "strict") return true;
  if (/\b(exact|strict|fixed|locked) dates\b|\bdates are (exact|strict|fixed|locked)\b|\bstrictly\b/i.test(extraText)) return true;
  return false;
}

/** About 3 date pairs of the same length, shifted earlier and later, skipping ones already shown. */
export function alternativeDatePairs(anchor: DatePairOption, exclude: string[], count = 3, includeAnchor = false, keepDates: string[] = []): DatePairOption[] {
  const nights = Math.max(1, nightsBetween(anchor.depart, anchor.ret));
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set(exclude);
  const out: DatePairOption[] = [];
  if (includeAnchor && !seen.has(pairKey(anchor))) {
    out.push(anchor);
    seen.add(pairKey(anchor));
  }
  // Keep fixed events that fall inside the current trip inside every alternative.
  const pinned = keepDates
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .flatMap((d) => [d, `${anchor.depart.slice(0, 4)}-${d.slice(5)}`, `${anchor.ret.slice(0, 4)}-${d.slice(5)}`])
    .filter((d) => d >= anchor.depart && d <= anchor.ret);
  for (let k = 1; out.length < count && k <= 10; k++) {
    for (const dir of [-1, 1]) {
      if (out.length >= count) break;
      const depart = addDaysIso(anchor.depart, dir * k);
      const ret = addDaysIso(depart, nights);
      const p = { depart, ret };
      if (depart <= today || seen.has(pairKey(p))) continue;
      if (!pinned.every((d) => d >= depart && d <= ret)) continue;
      seen.add(pairKey(p));
      out.push(p);
    }
  }
  return out.sort((a, b) => a.depart.localeCompare(b.depart));
}

/** Dates of locked events on the trip, used to keep alternatives relevant. */
export function pinnedEventDates(profile: TripProfile): string[] {
  return (profile.anchorEvents || []).filter((e) => e.locked && e.date).map((e) => String(e.date));
}

export async function flightItemsForPair(plan: NonNullable<ReturnType<typeof planOf>>, profile: TripProfile, pair: DatePairOption, dateKey: string) {
  const originName = profile.origin || plan.origin.raw || "";
  const origin = await airportFor(originName);
  const destination = await destinationAirport(plan, profile);
  if (!origin || !destination) return { items: [] as ReturnType<typeof recommendationsToExploreItems>, origin, destination };
  const oneWay = profile.flightType === "one_way";
  const offers = await searchFlights({
    slices: [
      { origin, destination, departureDate: pair.depart },
      ...(oneWay ? [] : [{ origin: destination, destination: origin, departureDate: pair.ret }]),
    ],
    passengers: Array.from({ length: Math.max(1, plan.party.adults) }, () => ({ type: "adult" as const })),
    cabinClass: plan.flights.cabinClass,
  }).catch(() => []);
  const ranked = rankFlightOffers(offers, { hideTestInventory: process.env.NODE_ENV === "production" });
  const pairPlan = {
    ...plan,
    origin: { ...plan.origin, raw: originName },
    dates: { ...plan.dates, anchorDepart: pair.depart, anchorReturn: pair.ret, matrix: [{ id: dateKey, depart: pair.depart, nights: Math.max(1, nightsBetween(pair.depart, pair.ret)), return: pair.ret, isAnchor: true, offsetDays: 0 }] },
  };
  const items = recommendationsToExploreItems({
    plan: pairPlan,
    recommendations: { flights: ranked, stays: { best_overall: [], cheapest: [], best_refundable_value: [] }, places: [], friendPicks: [], diningHandoffs: [], perPerson: { cheapestFlight: null, cheapestStay: null, tripEstimate: null } } as never,
    dateMatrix: [],
    advocacyHighlights: [],
  }).filter((i) => i.category === "flight");
  return { items, origin, destination };
}

function flightCardFromItem(i: { externalId?: string | null; title: string; metadata: Record<string, unknown> }, origin: string | null, destination: string | null): { flight: FoundFlight; card: ChatCard } {
  const ui = (i.metadata.ui || {}) as Record<string, unknown>;
  const legs = Array.isArray(ui.legs) ? (ui.legs as Array<{ from?: string; to?: string }>) : [];
  const route = legs.length ? `${legs[0]?.from} to ${legs[0]?.to}${legs[1] ? `, back from ${legs[1].from}` : ""}` : `${origin} to ${destination}`;
  const stops = Number(ui.stops ?? 0);
  const flight: FoundFlight = {
    ref: `flight:${String(ui.id || i.externalId)}`,
    airline: String(ui.airline || i.title),
    route,
    dates: String(ui.dates || ""),
    stops,
    ppUsd: typeof ui.ppUsd === "number" ? ui.ppUsd : null,
  };
  return {
    flight,
    card: {
      ref: flight.ref,
      kind: "flight",
      title: flight.airline,
      sub: `${route} · ${flight.dates}`,
      ...(stops === 0 ? { tag: "Nonstop" } : {}),
      ...(flight.ppUsd != null ? { price: `$${Math.round(flight.ppUsd)}` } : {}),
    },
  };
}

/** Search flights for several date pairs and append them to Explore without removing existing flights or changing trip dates. */
export async function searchFlightDateOptions(input: {
  db: Db;
  tripId: string;
  memberId: string;
  meta: Record<string, unknown>;
  profile: TripProfile;
  pairs: DatePairOption[];
  anchorKey?: string;
}): Promise<{ options: Array<{ depart: string; ret: string; label: string; flights: FoundFlight[] }>; cards: ChatCard[]; flights: FoundFlight[] }> {
  const plan = planOf(input.meta);
  const options: Array<{ depart: string; ret: string; label: string; flights: FoundFlight[] }> = [];
  const cards: ChatCard[] = [];
  const flights: FoundFlight[] = [];
  if (!plan) return { options, cards, flights };
  const existing = await input.db.select().from(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, input.tripId), eq(schema.exploreItems.category, "flight")));
  const have = new Set(existing.map((e) => e.externalId));
  const results = await Promise.all(input.pairs.map((pair, i) => flightItemsForPair(plan, input.profile, pair, pair.depart === plan.dates.anchorDepart && pair.ret === plan.dates.anchorReturn ? "d0" : `alt-${pair.depart}`).then((r) => ({ pair, ...r, i }))));
  for (const r of results) {
    const best = r.items.slice().sort((a, b) => (a.priceMinor ?? Infinity) - (b.priceMinor ?? Infinity)).slice(0, 2);
    const opt = { depart: r.pair.depart, ret: r.pair.ret, label: dateLabel(r.pair.depart, r.pair.ret), flights: [] as FoundFlight[] };
    for (const item of best) {
      const { flight, card } = flightCardFromItem(item as never, r.origin, r.destination);
      opt.flights.push(flight);
      flights.push(flight);
      cards.push(card);
      if (have.has(item.externalId ?? null)) continue;
      have.add(item.externalId ?? null);
      await input.db.insert(schema.exploreItems).values({
        tripId: input.tripId,
        category: "flight",
        provider: item.provider ?? null,
        externalId: item.externalId ?? null,
        title: item.title,
        priceMinor: item.priceMinor ?? null,
        currency: item.currency ?? null,
        cancellationPolicy: item.cancellationPolicy ?? null,
        location: item.location ?? null,
        metadata: { ...(item.metadata || {}), dateOption: { depart: r.pair.depart, ret: r.pair.ret } },
        createdByMemberId: input.memberId,
      });
    }
    options.push(opt);
  }
  return { options, cards: cards.slice(0, 6), flights };
}

/** Cards for stored chat refs, read from explore_items so older messages keep their own cards. */
export async function cardsForExplore(db: Db, tripId: string): Promise<ChatCard[]> {
  const rows = await db.select().from(schema.exploreItems).where(eq(schema.exploreItems.tripId, tripId));
  return rows.map((row) => {
    const m = (row.metadata || {}) as Record<string, unknown>;
    const ui = (m.ui || {}) as Record<string, unknown>;
    if (row.category === "flight") {
      const c = flightCardFromItem({ externalId: row.externalId, title: row.title, metadata: m }, null, null).card;
      return c;
    }
    const kind = row.category as ChatCard["kind"];
    const ref = kind === "stay" ? `stay:${String(ui.id || row.externalId)}` : `${kind}:${row.id}`;
    const loc = (row.location || {}) as Record<string, unknown>;
    return {
      ref,
      kind,
      title: row.title,
      sub: String(ui.area || loc.area || loc.city || loc.address || ""),
      ...(typeof ui.photo === "string" && ui.photo ? { thumb: ui.photo } : {}),
      ...(kind === "stay" && row.priceMinor != null ? { price: `$${Math.round(row.priceMinor / 100)}` } : {}),
    };
  });
}

// ---------- removals and saved exclusions ----------

export type RemovalRequest = { names: string[]; kinds: string[]; noLayovers: boolean; maxPrice: number | null };
export type SearchExclusions = { names?: string[]; kinds?: string[]; noLayovers?: boolean; maxPrice?: number };

type ExploreRow = typeof schema.exploreItems.$inferSelect;

function rowInfo(row: ExploreRow) {
  const m = (row.metadata || {}) as Record<string, unknown>;
  const ui = (m.ui || {}) as Record<string, unknown>;
  const pin = (m.pin || {}) as Record<string, unknown>;
  const price = row.category === "flight" && typeof ui.ppUsd === "number" ? ui.ppUsd : row.priceMinor != null ? row.priceMinor / 100 : null;
  return {
    title: row.title.toLowerCase(),
    text: `${row.title} ${ui.tag || ""} ${ui.setup || ""} ${ui.categoryLabel || ""} ${(pin.types as string[] | undefined)?.join(" ") || ""}`.toLowerCase(),
    stops: Number(ui.stops ?? 0),
    price,
  };
}

export function matchesExclusions(row: ExploreRow, ex: SearchExclusions | undefined): boolean {
  if (!ex) return false;
  const info = rowInfo(row);
  if ((ex.names || []).some((n) => n && info.title.includes(n.toLowerCase()))) return true;
  if ((ex.kinds || []).some((k) => k && info.text.includes(k.toLowerCase().replace(/s$/, "")))) return true;
  if (ex.noLayovers && row.category === "flight" && info.stops > 0) return true;
  if (typeof ex.maxPrice === "number" && info.price != null && info.price > ex.maxPrice) return true;
  return false;
}

export function mergeExclusions(prev: SearchExclusions | undefined, req: RemovalRequest): SearchExclusions {
  return {
    names: [...new Set([...(prev?.names || []), ...req.names.map((n) => n.trim()).filter(Boolean)])],
    kinds: [...new Set([...(prev?.kinds || []), ...req.kinds])],
    noLayovers: Boolean(prev?.noLayovers || req.noLayovers),
    ...(req.maxPrice != null ? { maxPrice: req.maxPrice } : prev?.maxPrice != null ? { maxPrice: prev.maxPrice } : {}),
  };
}

/** Remove matching Explore items. Booked flight or stay categories stay unless unlocked. */
export async function removeExploreMatches(db: Db, tripId: string, ex: SearchExclusions, booked: { flight: boolean; stay: boolean }, unlocked: Set<string>) {
  const rows = await db.select().from(schema.exploreItems).where(eq(schema.exploreItems.tripId, tripId));
  const removed: string[] = [];
  for (const row of rows) {
    const m = (row.metadata || {}) as Record<string, unknown>;
    if (m.locked || m.kind === "anchor" || m.kind === "wish") continue;
    if (row.category === "flight" && booked.flight && !unlocked.has("flight")) continue;
    if (row.category === "stay" && booked.stay && !unlocked.has("stay")) continue;
    if (!matchesExclusions(row, ex)) continue;
    await db.delete(schema.exploreItems).where(eq(schema.exploreItems.id, row.id));
    removed.push(row.title);
  }
  return removed;
}

/** Later searches: drop any Explore item that matches saved exclusions, keeping booked flights and stays unless unlocked. */
export async function dropExcludedNewItems(db: Db, tripId: string, ex: SearchExclusions | undefined, refs: string[], booked: { flight: boolean; stay: boolean }, unlocked: Set<string>) {
  if (!ex) return refs;
  const removed = new Set(await removeExploreMatches(db, tripId, ex, booked, unlocked));
  if (!removed.size) return refs;
  const cards = await cardsForExplore(db, tripId);
  const live = new Set(cards.map((c) => c.ref));
  return refs.filter((ref) => live.has(ref));
}
