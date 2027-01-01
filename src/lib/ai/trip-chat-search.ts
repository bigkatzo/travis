import { addDaysIso, currentDate, proposedDateFloor } from "@/lib/brain/dates";
import { dateOptionsContextId, loadOrFetchTripInventory } from "@/lib/brain/query-planner";
import type { FeedbackState } from "@/lib/brain/feedback";
import { groupSearchHints, matchesDealbreaker, type GroupPlaceSearch } from "@/lib/ai/trip-group";
/**
 * On-demand searches for the in-trip Travis chat.
 * Each request is its own search inside the trip's fixed anchors (dates, destination).
 * Results are appended to explore_items; only the affected category is replaced.
 */
import { and, eq } from "drizzle-orm";
import { requireDb, schema } from "@/db";
import { resolveLocation } from "@/lib/ai/search-orchestrator";
import { rankFlightOffers, rankStayOptions, type StayRankContext } from "@/lib/ai/trip-planner";
import { buildStayRankContext } from "@/lib/ai/search-orchestrator";
import { currentPrefetchContext, withPrefetchContext } from "@/lib/cache/intake-prefetch-cache";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";
import type { NormalizedStayOption } from "@/lib/providers/nuitee";
import type { TripProfile } from "@/lib/ai/trip-profile";
import { TripQueryPlanSchema } from "@/lib/ai/schemas";
import { searchDuffelPlaces, searchFlights } from "@/lib/providers/duffel";
import { inferGuestNationality, searchStays } from "@/lib/providers/nuitee";
import { getGoogleMapsApiKey, isGoogleMapsConfigured } from "@/lib/providers/env";
import { providerFetch } from "@/lib/providers/http";
import { placePhotoProxyUrl } from "@/lib/providers/place-photos";
import { recommendationsToExploreItems } from "@/lib/trips/explore-persist";
import { extractPlacesFromSearch } from "@/lib/browse/extract-places";
import { flexibleShifts, monthRangeFromText, routeLegsOfTrip, searchMultiCityLegFlights, type FlightLegTag } from "@/lib/ai/multi-city-flights";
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

  // Broad requests use what Travis learned about the travelers. Specific searches stay specific.
  const groupHints = groupSearchHints(profile.groupProfile);
  let personal: GroupPlaceSearch | undefined;
  if (groupHints) {
    const broad = query.toLowerCase().trim();
    if (request.kind === "food" && /^(?:(?:best|good|some|local|a|an|great)\s+)*(?:restaurants?|dinner|lunch|food|places to eat|where to eat|dining)(?:\s+(?:places|spots|tonight|recommendations))?$/.test(broad)) {
      personal = groupHints.searches.find((x) => x.category === "food");
    } else if (/^(?:nightlife|night life|going out|night out)$/.test(broad)) {
      personal = groupHints.searches.find((x) => x.category === "nightlife");
    } else if (request.kind === "activity" && /^(?:(?:best|good|some|fun|great)\s+)*(?:activities|things to do|attractions|experiences|places to visit|sightseeing)$/.test(broad)) {
      personal = groupHints.searches.find((x) => x.category === "activity") || groupHints.searches.find((x) => x.category === "nightlife");
    }
    if (personal) {
      query = personal.query;
      if (dietWord && request.kind === "food" && !query.toLowerCase().includes(dietWord)) query = dietWord + " " + query;
    }
  }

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
  if (personal && groupHints) {
    candidates = candidates.filter((p) => !matchesDealbreaker(
      { name: p.displayName?.text, types: p.types || [] }, groupHints.dealbreakers));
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
      .filter((x) => !personal || !matchesDealbreaker(x, groupHints?.dealbreakers))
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
      const kind: "food" | "activity" = personal
        ? (personal.category === "food" ? "food" : "activity")
        : wantFood || /food|restaurant|cafe|bar/i.test(String(x.kind)) ? "food" : "activity";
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
    const kind: "food" | "activity" = personal
      ? (personal.category === "food" ? "food" : "activity")
      : /restaurant|cafe|coffee|bar|bakery|food|meal|dining|night_club|wine|brewery/.test(types) ? "food" : request.kind;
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

function passengersFromPlan(plan: NonNullable<ReturnType<typeof planOf>>) {
  return [
    ...Array.from({ length: Math.max(1, plan.party.adults) }, () => ({ type: "adult" as const })),
    ...(plan.party.childrenAges || []).map((age) => ({ age })),
  ];
}

function exclusionsOf(meta: Record<string, unknown>, explicit?: SearchExclusions): SearchExclusions | undefined {
  return explicit ?? (meta.exclusions as SearchExclusions | undefined);
}

function applyConsensusOrder<T extends { id?: string; hotelId?: string }>(items: T[], feedback?: FeedbackState | null): T[] {
  if (!feedback || !Object.keys(feedback.byExternalId).length) return items;
  const scoreOf = (x: T) => {
    const c = feedback.byExternalId[String(x.id ?? x.hotelId ?? "")];
    if (!c) return 0;
    return c.status === "consensus" ? 100 + c.netScore : c.status === "leading" ? 50 + c.netScore : c.status === "vetoed" ? -100 : c.netScore;
  };
  return items.filter((x) => feedback.byExternalId[String(x.id ?? x.hotelId ?? "")]?.status !== "vetoed")
    .sort((a, b) => scoreOf(b) - scoreOf(a));
}

type AiFit = { aiRank?: number; aiReason?: string };

/** AI fit saved on this trip's Explore items at build time, keyed by provider id. */
async function savedAiFit(db: Db, tripId: string, category: "flight" | "stay"): Promise<Map<string, AiFit>> {
  const rows = await db.select().from(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, tripId), eq(schema.exploreItems.category, category)));
  const out = new Map<string, AiFit>();
  for (const row of rows) {
    const ui = (((row.metadata || {}) as Record<string, unknown>).ui || {}) as Record<string, unknown>;
    if (typeof ui.aiRank !== "number" || !row.externalId) continue;
    out.set(row.externalId, { aiRank: ui.aiRank, ...(typeof ui.aiReason === "string" ? { aiReason: ui.aiReason } : {}) });
  }
  return out;
}

function applyAiFit<T extends { id?: string; hotelId?: string }>(items: T[], fit: Map<string, AiFit>): T[] {
  if (!fit.size) return items;
  return items
    .map((item) => {
      const hit = fit.get(String(item.id ?? item.hotelId ?? ""));
      return hit ? { ...item, ...hit } : item;
    })
    .sort((a, b) => (fit.get(String(a.id ?? a.hotelId ?? ""))?.aiRank ?? Number.MAX_SAFE_INTEGER) - (fit.get(String(b.id ?? b.hotelId ?? ""))?.aiRank ?? Number.MAX_SAFE_INTEGER));
}

function bucketOffers<T extends { id: string }>(ranked: ReturnType<typeof rankFlightOffers>): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const list of [ranked.best_overall, ranked.cheapest, ranked.fastest_nonstop, ranked.best_refundable_value]) {
    for (const o of (list || []) as unknown as T[]) if (o?.id && !seen.has(o.id)) { seen.add(o.id); out.push(o); }
  }
  return out;
}

export async function searchTripFlights(input: {
  db: Db;
  tripId: string;
  memberId: string;
  meta: Record<string, unknown>;
  profile: TripProfile;
  replace: boolean;
  /** Add new flights to Explore without removing existing ones (suggestions from any traveler). */
  append?: boolean;
  exclusions?: SearchExclusions;
  feedback?: FeedbackState | null;
}): Promise<{ flights: FoundFlight[]; problem: string | null; providerError?: string | null; origin: string | null; destination: string | null }> {
  const plan = planOf(input.meta);
  const originName = input.profile.origin || plan?.origin.raw || "";
  if (!plan) return { flights: [], problem: "trip plan missing", origin: originName, destination: null };
  const ex = exclusionsOf(input.meta, input.exclusions);
  const maxConnections = (ex?.noLayovers || input.feedback?.learned.avoidLayovers) ? 0 : plan.flights.maxConnections ?? undefined;

  let multiError: string | null = null;
  const multi = await multiCityChatFlights({
    ...input,
    shifts: [0],
    strict: datesAreStrict(input.profile),
    maxConnections,
  }).catch((err) => {
    multiError = err instanceof Error ? err.message : String(err);
    return null;
  });
  if (multiError) {
    return {
      flights: [],
      problem: "Could not connect to the flight provider right now.",
      providerError: multiError,
      origin: originName || null,
      destination: null,
    };
  }
  if (multi) {
    const flights = legFoundFlights(multi.items).flights;
    if (!flights.length && multi.providerError) {
      return {
        flights: [],
        problem: "Could not connect to the flight provider right now.",
        providerError: multi.providerError,
        origin: originName || null,
        destination: null,
      };
    }
    return { flights, problem: flights.length ? null : "no flights found", origin: originName || null, destination: null };
  }
  if (!originName || /^flexible/i.test(originName)) return { flights: [], problem: "origin unknown", origin: null, destination: null };
  const origin = await airportFor(originName);
  const destination = await destinationAirport(plan, input.profile);
  if (!origin || !destination) return { flights: [], problem: !origin ? `could not find an airport for ${originName}` : "could not find the arrival airport", origin: originName, destination: plan.destination.raw };
  if (origin.toUpperCase() === destination.toUpperCase()) {
    return { flights: [], problem: "origin unknown", origin: null, destination: plan.destination.raw };
  }
  const depart = plan.dates.anchorDepart;
  const ret = plan.dates.anchorReturn;
  const oneWay = input.profile.flightType === "one_way";
  let flightErr: string | null = null;
  const passengers = passengersFromPlan(plan);
  // Search without the stops filter so "no layovers" or "any stops" only re-filters saved results.
  const inventory = await loadOrFetchTripInventory<NormalizedFlightOffer>({ tripId: input.tripId, category: "flights", locked: {
    origin, destination, depart, ret: oneWay ? null : ret, oneWay, passengers, cabin: plan.flights.cabinClass,
  }, fetch: () => searchFlights({
    slices: [
      { origin, destination, departureDate: depart },
      ...(oneWay ? [] : [{ origin: destination, destination: origin, departureDate: ret }]),
    ],
    passengers,
    cabinClass: plan.flights.cabinClass,
  }).catch((err) => {
    flightErr = err instanceof Error ? err.message : String(err);
    return null;
  }) });
  let offers = inventory.items;
  if (!offers) {
    return {
      flights: [],
      problem: "Could not connect to the flight provider right now.",
      providerError: flightErr ?? "flight search failed",
      origin: originName,
      destination,
    };
  }
  if (typeof maxConnections === "number") offers = offers.filter((o) => (o.slices || []).every((sl) => (sl.stops || 0) <= maxConnections));
  const excludedNames = [...(ex?.names || []), ...(input.feedback?.learned.excludedNames || [])].map((n) => n.toLowerCase()).filter(Boolean);
  if (input.feedback?.learned.avoidRedEyes) {
    const nonRedEyes = offers.filter((o) => { const m = String(o.slices?.[0]?.segments?.[0]?.departingAt || "").match(/T(\d{2})/); const h = m ? Number(m[1]) : 12; return h >= 5 && h < 22; });
    if (nonRedEyes.length) offers = nonRedEyes;
  }
  if (excludedNames.length) offers = offers.filter((o) => !excludedNames.some((n) => String(o.airline?.name || "").toLowerCase().includes(n) || String(o.airline?.iataCode || "").toLowerCase() === n));
  const ranked = rankFlightOffers(offers, { hideTestInventory: process.env.NODE_ENV === "production" });
  const flightFit = await savedAiFit(input.db, input.tripId, "flight").catch(() => new Map<string, AiFit>());
  if (flightFit.size || input.feedback?.consensusPicks.length) {
    let ordered = applyAiFit(bucketOffers<NormalizedFlightOffer & AiFit>(ranked), flightFit);
    ordered = applyConsensusOrder(ordered, input.feedback);
    ranked.best_overall = ordered.slice(0, Math.max(3, ranked.best_overall.length)) as typeof ranked.best_overall;
  }
  const nextPlan = { ...plan, origin: { ...plan.origin, raw: originName, duffel: { iataCode: origin, type: "city" as const, airportCodes: [origin] } } };
  const items = recommendationsToExploreItems({
    plan: nextPlan,
    recommendations: { flights: ranked, stays: { best_overall: [], cheapest: [], best_refundable_value: [] }, places: [], friendPicks: [], diningHandoffs: [], perPerson: { cheapestFlight: null, cheapestStay: null, tripEstimate: null } } as never,
    dateMatrix: [],
    advocacyHighlights: [],
  }).filter((i) => i.category === "flight");
  if (input.replace && items.length) await replaceCategory(input.db, input.tripId, input.memberId, "flight", items);
  else if (input.append && items.length) {
    const existing = await input.db.select().from(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, input.tripId), eq(schema.exploreItems.category, "flight")));
    const have = new Set(existing.map((e) => e.externalId));
    const fresh = items.filter((i) => !have.has(i.externalId ?? null));
    if (fresh.length) {
      await input.db.insert(schema.exploreItems).values(fresh.map((item) => ({
        tripId: input.tripId, category: item.category, provider: item.provider ?? null, externalId: item.externalId ?? null, title: item.title,
        priceMinor: item.priceMinor ?? null, currency: item.currency ?? null, cancellationPolicy: item.cancellationPolicy ?? null, location: item.location ?? null,
        metadata: item.metadata || {}, createdByMemberId: input.memberId,
      })));
    }
  }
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
  feedback?: FeedbackState | null;
}): Promise<FoundStay[]> {
  const plan = planOf(input.meta);
  if (!plan) return [];
  const area = input.area || input.profile.preferredArea || "";
  const where = area ? `${area}, ${plan.destination.raw}` : plan.destination.raw;
  const geo = area ? await resolveLocation(where, "stay_destination").catch(() => null) : null;
  const placeId = geo?.nuitee?.placeId || plan.destination.nuitee?.placeId;
  const existing = input.append
    ? await input.db.select().from(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, input.tripId), eq(schema.exploreItems.category, "stay")))
    : [];
  const offset = input.append ? existing.length : 0;
  const guestNationality = inferGuestNationality({
    origin: input.profile.origin || plan.origin.raw,
    currency: plan.currency,
  });
  const refundableRatesOnly = plan.stays.refundablePreference === "required";
  const occupancies = plan.party.rooms.map((r) => ({ adults: r.adults, children: r.children }));
  // Refundability is a filter on saved rates, not a different search.
  const inventory = await loadOrFetchTripInventory<NormalizedStayOption>({ tripId: input.tripId, category: "stays", locked: {
    checkin: plan.dates.anchorDepart, checkout: plan.dates.anchorReturn, currency: plan.currency,
    guestNationality, occupancies, place: placeId || where, offset,
  }, fetch: () => searchStays({
    checkin: plan.dates.anchorDepart,
    checkout: plan.dates.anchorReturn,
    currency: plan.currency,
    guestNationality,
    occupancies,
    ...(placeId ? { placeId } : { cityName: where }),
    limit: 200,
    ...(offset > 0 ? { offset } : {}),
  }) });
  let stays = inventory.items || [];
  if (refundableRatesOnly) {
    stays = stays
      .map((s) => ({ ...s, rates: s.rates.filter((r) => r.cancellationPolicies?.refundableTag === "RFN") }))
      .filter((s) => s.rates.length);
  }
  const excludedStayNames = [...(input.excludeNames || []), ...(((input.meta.exclusions as { names?: string[] } | undefined)?.names) || []), ...(input.feedback?.learned.excludedNames || [])].map((n) => n.toLowerCase());
  if (excludedStayNames.length) stays = stays.filter((s) => !excludedStayNames.some((n) => n && String(s.name || "").toLowerCase().includes(n)));
  if (!stays.length) return [];
  const stayRankContext: StayRankContext = {
    ...buildStayRankContext(plan),
    ...((area || input.feedback?.learned.preferredAreas.length) ? { preferredAreaLabel: area || input.feedback?.learned.preferredAreas[0], preferredNeighborhoods: [...new Set([...(area ? [area] : []), ...(input.feedback?.learned.preferredAreas || []), ...(plan.stays.neighborhoods || [])])] } : {}),
    ...(input.profile.preferredArea && !area ? { preferredAreaLabel: input.profile.preferredArea } : {}),
    roomsNeeded: plan.party.rooms.length,
    travelers: plan.party.travelers,
    couples: plan.party.couples,
    refundablePreference: plan.stays.refundablePreference,
  };
  const ranked = rankStayOptions(stays, stayRankContext);
  const stayFit = await savedAiFit(input.db, input.tripId, "stay").catch(() => new Map<string, AiFit>());
  if (stayFit.size || input.feedback?.consensusPicks.length) {
    const all = [...ranked.best_overall, ...ranked.cheapest, ...ranked.best_refundable_value];
    const unique = all.filter((s, i) => all.findIndex((x) => x.hotelId === s.hotelId) === i);
    const ordered = applyConsensusOrder(applyAiFit(unique, stayFit), input.feedback);
    ranked.best_overall = ordered.slice(0, Math.max(3, ranked.best_overall.length));
  }
  const items = recommendationsToExploreItems({
    plan,
    recommendations: { flights: { best_overall: [], cheapest: [], fastest_nonstop: [], best_refundable_value: [] }, stays: ranked, places: [], friendPicks: [], diningHandoffs: [], perPerson: { cheapestFlight: null, cheapestStay: null, tripEstimate: null } } as never,
    dateMatrix: [],
    advocacyHighlights: [],
  }).filter((i) => i.category === "stay");
  let rows;
  if (input.append) {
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
export type ChatCard = { ref: string; kind: "flight" | "stay" | "food" | "activity" | "dates" | "date" | "plan" | "expense" | "member"; options?: import("@/lib/brain/dates").TripDateCard["options"]; title: string; sub: string; tag?: string; price?: string; thumb?: string };

const DAY_MS = 86_400_000;
export { addDaysIso };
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

/** About 3 date pairs of the same length, spread across the range when known, skipping ones already shown. */
export function alternativeDatePairs(
  anchor: DatePairOption,
  exclude: string[],
  count = 3,
  includeAnchor = false,
  keepDates: string[] = [],
  range?: { start: string; end: string } | null,
): DatePairOption[] {
  const nights = Math.max(1, nightsBetween(anchor.depart, anchor.ret));
  const today = currentDate();
  const floor = proposedDateFloor(anchor.depart, today);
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

  const isFeasible = (p: DatePairOption) => {
    if (p.depart <= today || (p.depart < floor && p.depart !== anchor.depart) || seen.has(pairKey(p))) return false;
    if (range && (p.depart < range.start || p.depart > range.end || p.ret > range.end)) return false;
    if (!pinned.every((d) => d >= p.depart && d <= p.ret)) return false;
    return true;
  };

  if (range) {
    const startMs = Date.parse(`${anchor.depart}T00:00:00Z`);
    const rangeStartMs = Date.parse(`${range.start}T00:00:00Z`);
    const rangeEndMs = Date.parse(`${range.end}T00:00:00Z`);
    const minShift = Math.max(-45, Math.floor((rangeStartMs - startMs) / DAY_MS));
    const maxShift = Math.min(45, Math.ceil((rangeEndMs - startMs) / DAY_MS));
    const feasible: DatePairOption[] = [];
    for (let s = minShift; s <= maxShift; s++) {
      const depart = addDaysIso(anchor.depart, s);
      const p = { depart, ret: addDaysIso(depart, nights) };
      if (isFeasible(p)) feasible.push(p);
    }
    const needed = count - out.length;
    if (feasible.length && needed > 0) {
      if (feasible.length <= needed) {
        for (const p of feasible) {
          seen.add(pairKey(p));
          out.push(p);
        }
      } else {
        for (let i = 0; i < needed; i++) {
          const idx = needed === 1 ? Math.floor(feasible.length / 2) : Math.round((i * (feasible.length - 1)) / (needed - 1));
          const p = feasible[idx]!;
          if (!seen.has(pairKey(p))) {
            seen.add(pairKey(p));
            out.push(p);
          }
        }
      }
      return out.sort((a, b) => a.depart.localeCompare(b.depart));
    }
  }

  for (const k of [3, 2, 5, 1, 4, 6, 7, 8, 9, 10]) {
    if (out.length >= count) break;
    for (const dir of [-1, 1]) {
      if (out.length >= count) break;
      const depart = addDaysIso(anchor.depart, dir * k);
      const p = { depart, ret: addDaysIso(depart, nights) };
      if (!isFeasible(p)) continue;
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

export async function flightItemsForPair(
  plan: NonNullable<ReturnType<typeof planOf>>,
  profile: TripProfile,
  pair: DatePairOption,
  dateKey: string,
  options: { maxConnections?: number | null; tripId?: string | null } = {},
) {
  const originName = profile.origin || plan.origin.raw || "";
  const origin = await airportFor(originName);
  const destination = await destinationAirport(plan, profile);
  if (!origin || !destination) return { items: [] as ReturnType<typeof recommendationsToExploreItems>, origin, destination, providerError: null as string | null };
  const oneWay = profile.flightType === "one_way";
  const maxConnections =
    typeof options.maxConnections === "number"
      ? options.maxConnections
      : plan.flights.maxConnections ?? undefined;
  let providerError: string | null = null;
  // Repeated date-option searches reuse the saved provider response.
  const pairSearch = () => searchFlights({
    slices: [
      { origin, destination, departureDate: pair.depart },
      ...(oneWay ? [] : [{ origin: destination, destination: origin, departureDate: pair.ret }]),
    ],
    passengers: passengersFromPlan(plan),
    cabinClass: plan.flights.cabinClass,
    ...(typeof maxConnections === "number" ? { maxConnections } : {}),
  });
  const offers = await (currentPrefetchContext()
    ? pairSearch()
    : withPrefetchContext(dateOptionsContextId(options.tripId, pairKey(pair)), "prefetch", pairSearch)).catch((err) => {
    providerError = err instanceof Error ? err.message : String(err);
    return [] as Awaited<ReturnType<typeof searchFlights>>;
  });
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
  return { items, origin, destination, providerError };
}

function flightCardFromItem(i: { externalId?: string | null; title: string; metadata: Record<string, unknown> }, origin: string | null, destination: string | null): { flight: FoundFlight; card: ChatCard } {
  const ui = (i.metadata.ui || {}) as Record<string, unknown>;
  const legs = Array.isArray(ui.legs) ? (ui.legs as Array<{ from?: string; to?: string }>) : [];
  const legTag = i.metadata.flightLeg as FlightLegTag | undefined;
  const route = legTag ? `${legTag.origin} to ${legTag.destination}` : legs.length ? `${legs[0]?.from} to ${legs[0]?.to}${legs[1] ? `, back from ${legs[1].from}` : ""}` : `${origin} to ${destination}`;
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


/** Multi-city trips: search every leg on its own for the given whole-trip date shifts and save the results. */
async function multiCityChatFlights(input: {
  db: Db;
  tripId: string;
  memberId: string;
  meta: Record<string, unknown>;
  profile: TripProfile;
  shifts: number[];
  replace: boolean;
  /** Suggestion from a traveler: never delete existing flights. */
  append?: boolean;
  strict?: boolean;
  maxConnections?: number | null;
}): Promise<{ items: ReturnType<typeof recommendationsToExploreItems>; legs: number; providerError?: string | null } | null> {
  const route = routeLegsOfTrip(input.meta, input.profile);
  if (!route) return null;
  const start = route.plan.dates.anchorDepart;
  const end = route.plan.dates.anchorReturn;
  const allowed = new Set(flexibleShifts({
    start,
    end,
    strict: Boolean(input.strict),
    range: monthRangeFromText(input.profile.dates?.label || "", start),
    pinned: (input.profile.anchorEvents || []).filter((e) => e.locked && e.date).map((e) => String(e.date)),
    count: 12,
  }));
  let shifts = input.shifts.filter((sh) => allowed.has(sh));
  if (!shifts.length || !input.strict) {
    // Fill up to about 3 date options that stay inside the traveler's month and cover locked events.
    for (const sh of allowed) if (shifts.length < 3 && !shifts.includes(sh)) shifts.push(sh);
  }
  if (input.strict) shifts = [0];
  const found = await searchMultiCityLegFlights({
    plan: route.plan,
    legs: route.legs,
    shifts: shifts.sort((a, b) => a - b),
    hideTestInventory: process.env.NODE_ENV === "production",
    perSearch: 2,
    maxConnections: input.maxConnections,
  });
  const firstErr = found.status.find((s) => s.error)?.error ?? null;
  const items = found.items;
  if (!items.length) return { items, legs: route.legs.length, providerError: firstErr };
  const row = (item: (typeof items)[number]) => ({
    tripId: input.tripId,
    category: "flight" as const,
    provider: item.provider ?? null,
    externalId: item.externalId ?? null,
    title: item.title,
    priceMinor: item.priceMinor ?? null,
    currency: item.currency ?? null,
    cancellationPolicy: item.cancellationPolicy ?? null,
    location: item.location ?? null,
    metadata: item.metadata || {},
    createdByMemberId: input.memberId,
  });
  if (input.replace) {
    await input.db.delete(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, input.tripId), eq(schema.exploreItems.category, "flight")));
    await input.db.insert(schema.exploreItems).values(items.map(row));
  } else {
    const existing = await input.db.select().from(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, input.tripId), eq(schema.exploreItems.category, "flight")));
    // Older round-trip results do not belong to any leg of this route.
    if (!input.append)
    for (const e of existing) {
      const m = (e.metadata || {}) as Record<string, unknown>;
      if (!m.flightLeg && !m.locked) await input.db.delete(schema.exploreItems).where(eq(schema.exploreItems.id, e.id));
    }
    const keyOf = (externalId: string | null | undefined, m: Record<string, unknown>) => {
      const tag = m.flightLeg as FlightLegTag | undefined;
      return `${externalId}:${tag?.index ?? ""}:${tag?.date ?? String(((m.ui || {}) as Record<string, unknown>).dates || "")}`;
    };
    const have = new Set(existing.map((e) => keyOf(e.externalId, (e.metadata || {}) as Record<string, unknown>)));
    const fresh = items.filter((i) => !have.has(keyOf(i.externalId, i.metadata)));
    if (fresh.length) await input.db.insert(schema.exploreItems).values(fresh.map(row));
  }
  return { items, legs: route.legs.length, providerError: firstErr };
}

function legFoundFlights(items: ReturnType<typeof recommendationsToExploreItems>): { flights: FoundFlight[]; cards: ChatCard[] } {
  const flights: FoundFlight[] = [];
  const cards: ChatCard[] = [];
  for (const i of items) {
    const { flight, card } = flightCardFromItem(i as never, null, null);
    flights.push(flight);
    cards.push(card);
  }
  return { flights, cards };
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
  const route = routeLegsOfTrip(input.meta, input.profile);
  if (route) {
    const base = plan.dates.anchorDepart;
    const shifts = [...new Set(input.pairs.map((p) => Math.round((Date.parse(`${p.depart}T00:00:00Z`) - Date.parse(`${base}T00:00:00Z`)) / 86_400_000)))];
    const multi = await multiCityChatFlights({ db: input.db, tripId: input.tripId, memberId: input.memberId, meta: input.meta, profile: input.profile, shifts, replace: false });
    for (const pair of input.pairs) {
      const shift = Math.round((Date.parse(`${pair.depart}T00:00:00Z`) - Date.parse(`${base}T00:00:00Z`)) / 86_400_000);
      const mine = (multi?.items || []).filter((i) => (i.metadata.flightLeg as FlightLegTag | undefined)?.shiftDays === shift);
      const found = legFoundFlights(mine);
      options.push({ depart: pair.depart, ret: pair.ret, label: dateLabel(pair.depart, pair.ret), flights: found.flights });
      flights.push(...found.flights);
      cards.push(...found.cards);
    }
    return { options, cards: cards.slice(0, 12), flights };
  }
  const existing = await input.db.select().from(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, input.tripId), eq(schema.exploreItems.category, "flight")));
  const have = new Set(existing.map((e) => e.externalId));
  const results = await Promise.all(input.pairs.map((pair, i) => flightItemsForPair(plan, input.profile, pair, pair.depart === plan.dates.anchorDepart && pair.ret === plan.dates.anchorReturn ? "d0" : `alt-${pair.depart}`, { tripId: input.tripId }).then((r) => ({ pair, ...r, i }))));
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
  return rows.filter((row) => row.provider !== "date_proposal").map((row) => {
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
