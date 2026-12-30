import { and, eq, sql } from "drizzle-orm";
import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { isAiGatewayConfigured } from "@/lib/ai/gateway";
import { POST as planFromChatRoute } from "@/app/api/trips/plan-from-chat/route";
import { presentSearchResults, runTripChatTurn, sanitizeTripChat, type TripChatItem } from "@/lib/ai/trip-chat";
import { alternativeDatePairs, bookedKinds, cardsForExplore, datesAreStrict, findPlaces, pinnedEventDates, pairKey, mergeExclusions, removeExploreMatches, dropExcludedNewItems, searchFlightDateOptions, searchTripFlights, searchTripStays, type ChatCard, type DatePairOption } from "@/lib/ai/trip-chat-search";
import { buildTripBrief, createEmptyTripProfile, mergeTripProfile, tripBriefToSearchMessage, type TripProfile } from "@/lib/ai/trip-profile";
import { buildCityItinerary, legsForStops, returnsHome, type CityStop } from "@/lib/ai/multi-city";
import { GUEST_CREATE_ENABLED } from "@/lib/create-trip/guest-create";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import { findActorMembership, resolveTripActor } from "@/lib/trips/membership";
import { isCaptainMember, updateTripAsCaptain } from "@/lib/trips/mutate";

export const maxDuration = 180;
const HEADERS = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEADERS });

async function load(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  if (!isDatabaseConfigured()) return { error: json({ ok: false, error: "Database is not configured" }, 503) };
  const { slug } = await context.params;
  const db = requireDb();
  const trip = await resolveTripBySlugOrId(db, (slug || "").trim());
  if (!trip) return { error: json({ ok: false, error: "Trip not found" }, 404) };
  const { actor, rawGuest } = await resolveTripActor(request);
  const member = await findActorMembership(db, trip.id, actor, rawGuest);
  if (!member) return { error: json({ ok: false, error: "Join this trip to chat with Travis" }, 401) };
  return { db, trip, actor, member, meta: (trip.metadata || {}) as Record<string, unknown> };
}

async function saveMeta(db: ReturnType<typeof requireDb>, tripId: string, patch: Record<string, unknown>) {
  await db.update(schema.trips)
    .set({ metadata: sql`coalesce(${schema.trips.metadata}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` })
    .where(eq(schema.trips.id, tripId));
}

// The Captain continues the create chat; every other member gets a private thread.
function threadFor(meta: Record<string, unknown>, member: { id: string; role?: string | null }) {
  if (member.role === "captain") return sanitizeTripChat(meta.travisChat);
  const all = (meta.travisChats || {}) as Record<string, unknown>;
  return sanitizeTripChat(all[member.id]);
}

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  await connection();
  const ctx = await load(request, context);
  if ("error" in ctx) return ctx.error;
  return json({ ok: true, messages: threadFor(ctx.meta, ctx.member) });
}

export async function POST(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  await connection();
  const limited = await enforceIpRateLimit(request, RATE_LIMITS.aiChat);
  if (limited) return limited;
  if (!isAiGatewayConfigured()) return json({ ok: false, error: "AI is not configured" }, 503);
  const ctx = await load(request, context);
  if ("error" in ctx) return ctx.error;
  const { db, trip, actor, member, meta } = ctx;
  if (actor?.kind !== "user" && !GUEST_CREATE_ENABLED) return json({ ok: false, error: "Sign in to chat with Travis" }, 401);

  const body = (await request.json().catch(() => ({}))) as { message?: unknown; items?: unknown; plan?: unknown; refresh?: unknown; clientTimeZone?: unknown; here?: unknown };
  const profile = mergeTripProfile(createEmptyTripProfile(), (meta.intakeProfile || {}) as Partial<TripProfile>);
  const savedGroupProfile = profile.groupProfile;
  // A surprise planned by the Captain must not reach the person being surprised.
  if (!isCaptainMember(member) && profile.groupProfile?.keyPeople.some((k) => k.surprise)) {
    delete profile.groupProfile;
  }
  if (!profile.destination && trip.destination) profile.destination = trip.destination;
  if (!profile.dates.start && trip.startDate) profile.dates = { ...profile.dates, start: trip.startDate, end: trip.endDate || undefined };

  if (body.refresh === true) {
    if (!isCaptainMember(member)) return json({ ok: false, error: "Only the Captain can refresh the trip" }, 403);
    const rl = await enforceIpRateLimit(request, { name: "api:trip-chat-refresh", limit: 10, windowMs: 60 * 60_000 });
    if (rl) return rl;
    try {
      const brief = buildTripBrief({ ...profile, sharedLinks: undefined });
      const headers = new Headers(request.headers);
      headers.delete("content-length");
      headers.set("content-type", "application/json");
      const res = await planFromChatRoute(new Request(new URL("/api/trips/plan-from-chat", request.url), {
        method: "POST",
        headers,
        body: JSON.stringify({
          message: tripBriefToSearchMessage(brief),
          ...(profile.groupProfile ? { groupProfile: profile.groupProfile } : {}),
          tripId: trip.id,
          currency: brief.currency,
          flightType: profile.flightType,
          flightLegs: profile.flightLegs,
          cityStops: profile.cityStops,
          ...(profile.skippedCategories?.length ? { skippedCategories: profile.skippedCategories } : {}),
          ...(profile.origins?.length ? { origins: profile.origins } : {}),
          ...(profile.dates?.flexibility ? { dateFlexibility: profile.dates.flexibility } : {}),
          clientTimeZone: typeof body.clientTimeZone === "string" ? body.clientTimeZone : undefined,
        }),
      }));
      const result = await res.json().catch(() => null);
      if (!res.ok || !result?.ok || !result.plan || !result.recommendations) {
        return json({ ok: false, error: result?.error || "Could not refresh the trip" }, res.ok ? 500 : res.status);
      }
      await updateTripAsCaptain(db, trip.id, member, {
        destination: result.plan.destination.label || result.plan.destination.raw || trip.destination,
        startDate: result.plan.dates.anchorDepart,
        endDate: result.plan.dates.anchorReturn,
        planSnapshot: { plan: result.plan, recommendations: result.recommendations, dateMatrix: result.dateMatrix || [], advocacyHighlights: result.advocacyHighlights || [] },
      });
      await saveMeta(db, trip.id, { tripBrief: brief });
      return json({ ok: true, refreshed: true });
    } catch (err) {
      console.error("[travis/trip-chat/refresh]", err);
      return json({ ok: false, error: "Could not refresh the trip" }, 500);
    }
  }

  const message = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";
  if (!message) return json({ ok: false, error: "message is required" }, 400);
  const items: TripChatItem[] = (Array.isArray(body.items) ? body.items : []).slice(0, 40).flatMap((i: Partial<TripChatItem>) =>
    i && typeof i.id === "string" && typeof i.name === "string"
      ? [{ id: i.id.slice(0, 120), kind: String(i.kind || "").slice(0, 20), name: i.name.slice(0, 100), detail: String(i.detail || "").slice(0, 140) }]
      : []);
  const plan = (Array.isArray(body.plan) ? body.plan : []).slice(0, 40).map((p) => String(p).slice(0, 140));

  try {
    const captain = isCaptainMember(member);
    const booked = await bookedKinds(db, trip.id).catch(() => ({ flight: false, stay: false }));
    const turn = await runTripChatTurn({
      canRefresh: captain,
      booked,
      history: threadFor(meta, member),
      message,
      author: member.displayName || "Traveler",
      profile,
      trip: { title: trip.title, destination: trip.destination, startDate: trip.startDate, endDate: trip.endDate, currency: trip.currency, cities: (meta.plan as { cityItinerary?: unknown } | undefined)?.cityItinerary || null },
      items,
      plan,
    });
    // On-demand searches: each request searches inside the trip's anchors and never rebuilds the trip.
    const refs: string[] = [];
    const results: Record<string, unknown> = {};
    let exploreUpdated = false;
    const tz = typeof body.clientTimeZone === "string" && body.clientTimeZone.length < 64 ? body.clientTimeZone : "UTC";
    const hereRaw = body.here as { lat?: unknown; lng?: unknown } | undefined;
    const here = hereRaw && typeof hereRaw.lat === "number" && typeof hereRaw.lng === "number" ? { lat: hereRaw.lat, lng: hereRaw.lng } : null;
    const unlocked = new Set(turn.unlock);

    const history = threadFor(meta, member);
    const shownNames = history.flatMap((m) => (m.cards || []).map((c) => c.title));
    const lastCards = [...history].reverse().find((m) => m.role === "assistant" && m.cards?.length)?.cards || [];
    const planDates = ((meta.plan as { dates?: { anchorDepart?: string; anchorReturn?: string } } | undefined)?.dates) || {};
    let anchorPair: DatePairOption | null = planDates.anchorDepart && planDates.anchorReturn
      ? { depart: planDates.anchorDepart, ret: planDates.anchorReturn }
      : trip.startDate && trip.endDate ? { depart: String(trip.startDate).slice(0, 10), ret: String(trip.endDate).slice(0, 10) } : null;
    const shownPairs = new Set<string>(Array.isArray(meta.travisShownDatePairs) ? (meta.travisShownDatePairs as string[]) : []);
    if (anchorPair) shownPairs.add(pairKey(anchorPair));
    let nextProfileEarly = turn.profile;
    if (captain && turn.eventDatesChanged && nextProfileEarly.dates.start && nextProfileEarly.dates.end) {
      const { start, end } = nextProfileEarly.dates;
      const oldPlan = (meta.plan || {}) as Record<string, unknown>;
      const oldDates = (oldPlan.dates || {}) as Record<string, unknown>;
      const oldCities = Array.isArray(oldPlan.cityItinerary) ? oldPlan.cityItinerary as CityStop[] : [];
      const itinerary = buildCityItinerary({
        stops: nextProfileEarly.cityStops || [],
        legs: nextProfileEarly.flightLegs,
        start,
        end,
      });
      const home = nextProfileEarly.origin || nextProfileEarly.origins?.[0] || nextProfileEarly.flightLegs?.[0]?.origin || "";
      const legs = home
        ? legsForStops(itinerary, home, returnsHome(nextProfileEarly.flightLegs, home))
        : nextProfileEarly.flightLegs;
      const planPatch = {
        ...oldPlan,
        dates: {
          ...oldDates,
          anchorDepart: start,
          anchorReturn: end,
          matrix: [{ id: "d0", depart: start, nights: nextProfileEarly.dates.nights ?? 1, return: end, isAnchor: true, offsetDays: 0 }],
        },
        cityItinerary: itinerary.map((stop, i) => {
          const old = oldCities[i];
          return old && old.city === stop.city ? { ...old, ...stop } : stop;
        }),
        flightLegs: legs,
      };
      const oldBrief = meta.tripBrief as { profile?: TripProfile } & Record<string, unknown> | undefined;
      const briefPatch = oldBrief ? {
        tripBrief: {
          ...oldBrief,
          startDate: start,
          endDate: end,
          nights: nextProfileEarly.dates.nights,
          datesLabel: start + " → " + end,
          ...(oldBrief.profile ? { profile: { ...oldBrief.profile, dates: nextProfileEarly.dates, flightLegs: nextProfileEarly.flightLegs, anchorEvents: nextProfileEarly.anchorEvents } } : {}),
        },
      } : {};
      await saveMeta(db, trip.id, { plan: planPatch, ...briefPatch });
      meta.plan = planPatch;
      await db.update(schema.trips).set({ startDate: start, endDate: end }).where(eq(schema.trips.id, trip.id));
      anchorPair = { depart: start, ret: end };
      turn.dateOptions = false;
    }

    // Picking a shown date option updates the trip dates and refreshes flights and stays for them.
    let picked = false;
    if (captain && turn.pickDates && anchorPair && pairKey(turn.pickDates) !== pairKey(anchorPair)) {
      const pick = turn.pickDates;
      const plan = (meta.plan || {}) as Record<string, unknown>;
      const dates = (plan.dates || {}) as Record<string, unknown>;
      const nights = Math.max(1, Math.round((Date.parse(pick.ret) - Date.parse(pick.depart)) / 86_400_000));
      const planPatch = { ...plan, dates: { ...dates, anchorDepart: pick.depart, anchorReturn: pick.ret, matrix: [{ id: "d0", depart: pick.depart, nights, return: pick.ret, isAnchor: true, offsetDays: 0 }] } };
      await saveMeta(db, trip.id, { plan: planPatch });
      meta.plan = planPatch;
      await db.update(schema.trips).set({ startDate: pick.depart, endDate: pick.ret }).where(eq(schema.trips.id, trip.id));
      nextProfileEarly = { ...nextProfileEarly, dates: { ...nextProfileEarly.dates, start: pick.depart, end: pick.ret, nights } };
      picked = true;
      turn.flightSearch = !booked.flight;
      turn.staySearch = !booked.stay;
      turn.dateOptions = false;
    }

    // Other dates: search a few genuinely different pairs of the same length, keep the trip dates as they are.
    let dateOptionsDone = false;
    if (turn.dateOptions && !turn.placeSearch && anchorPair && (lastCards.some((c) => c.kind === "flight") || /\bdates?\b/i.test(message) || [...history].reverse().some((m) => m.role === "assistant" && (m.refs || []).some((r) => r.startsWith("flight:"))))) {
      const pairs = alternativeDatePairs(anchorPair, [...shownPairs], 3, false, pinnedEventDates(nextProfileEarly));
      const found = await searchFlightDateOptions({ db, tripId: trip.id, memberId: member.id, meta, profile: nextProfileEarly, pairs }).catch(() => ({ options: [], cards: [], flights: [] }));
      results.dateOptions = { tripDates: anchorPair, sameTripLength: true, options: found.options };
      refs.push(...found.cards.map((c) => c.ref));
      for (const o of found.options) shownPairs.add(pairKey(o));
      exploreUpdated = exploreUpdated || found.cards.length > 0;
      dateOptionsDone = true;
      turn.flightSearch = false;
    }

    // "More" continues the last search with new results instead of repeating it.
    if (/^(more|more please|show me more|any more)\W*$/i.test(message.trim()) && !lastCards.some((c) => c.kind === "flight") && !(!lastCards.length && [...history].reverse().find((m) => m.role === "assistant" && m.refs?.length)?.refs?.some((r) => r.startsWith("flight:")))) {
      const lastPlace = [...lastCards].reverse().find((c) => c.kind === "food" || c.kind === "activity");
      if (lastPlace && !turn.placeSearch) turn.placeSearch = { query: lastPlace.kind === "food" ? "restaurants" : "things to do", when: "trip", nearMe: false, kind: lastPlace.kind === "food" ? "food" : "activity" };
      turn.otherOptions = true;
      turn.dateOptions = false;
    }

    // Removal: drop matching Explore items and remember the exclusion for later searches.
    if (captain && turn.removeRequest) {
      const ex = mergeExclusions(nextProfileEarly.searchExclusions, turn.removeRequest);
      const removed = await removeExploreMatches(db, trip.id, ex, booked, unlocked).catch(() => [] as string[]);
      nextProfileEarly = { ...nextProfileEarly, searchExclusions: ex };
      results.removed = { removed, exclusions: ex };
      exploreUpdated = exploreUpdated || removed.length > 0;
      turn.placeSearch = null;
      turn.dateOptions = false;
      turn.flightSearch = false;
      turn.staySearch = false;
    }

    if (turn.placeSearch) {
      const found = await findPlaces({
        db, tripId: trip.id, memberId: member.id, request: turn.placeSearch, profile: turn.profile,
        destination: trip.destination || turn.profile.destination || "", timeZone: tz, here,
        ...(turn.otherOptions ? { excludeNames: shownNames } : {}),
      }).catch(() => ({ places: [], searchedFor: turn.placeSearch!.query, near: trip.destination || "" }));
      results.places = { searchedFor: found.searchedFor, near: found.near, when: turn.placeSearch.when, items: found.places };
      refs.push(...found.places.slice(0, 3).map((x) => x.ref));
      exploreUpdated = found.places.length > 0;
    }

    let nextProfile = nextProfileEarly;
    if (captain && (unlocked.has("dates") || unlocked.has("destination"))) {
      const plan = (meta.plan || {}) as Record<string, unknown>;
      const dates = (plan.dates || {}) as Record<string, unknown>;
      const start = nextProfile.dates?.start;
      const end = nextProfile.dates?.end;
      const planPatch: Record<string, unknown> = { ...plan };
      if (unlocked.has("dates") && start && end) {
        planPatch.dates = { ...dates, anchorDepart: start, anchorReturn: end, matrix: [{ id: "d0", depart: start, nights: nextProfile.dates?.nights ?? 1, return: end, isAnchor: true, offsetDays: 0 }] };
      }
      if (unlocked.has("destination") && nextProfile.destination && nextProfile.destination !== profile.destination) {
        planPatch.destination = { raw: nextProfile.destination, label: nextProfile.destination, duffel: null, nuitee: null, confidence: 0.5, countryCode: null, alternatives: [] };
      }
      await saveMeta(db, trip.id, { plan: planPatch });
      meta.plan = planPatch;
      if (unlocked.has("dates") && start && end) {
        await db.update(schema.trips).set({ startDate: start, endDate: end }).where(eq(schema.trips.id, trip.id));
      }
    }

    // An origin is known but the trip has no flights yet: look them up instead of leaving Flights empty.
    if (captain && !turn.flightSearch && nextProfile.origin) {
      const have = await db.select({ id: schema.exploreItems.id }).from(schema.exploreItems)
        .where(and(eq(schema.exploreItems.tripId, trip.id), eq(schema.exploreItems.category, "flight"))).limit(1);
      if (!have.length && /\b(flight|fly|flying|from)\b/i.test(message)) turn.flightSearch = true;
    }

    // Flexible dates: show the trip dates plus a couple of alternatives of the same length.
    const flexibleDates = anchorPair && !datesAreStrict(nextProfile, message) && !picked;
    if (turn.flightSearch && flexibleDates) {
      const pairs = [anchorPair!, ...alternativeDatePairs(anchorPair!, [pairKey(anchorPair!)], 2, false, pinnedEventDates(nextProfile))];
      const found = await searchFlightDateOptions({ db, tripId: trip.id, memberId: member.id, meta, profile: nextProfile, pairs }).catch(() => ({ options: [], cards: [], flights: [] }));
      results.flights = { dateOptions: found.options, tripDates: anchorPair };
      refs.push(...found.cards.map((c) => c.ref));
      for (const o of found.options) shownPairs.add(pairKey(o));
      exploreUpdated = exploreUpdated || found.cards.length > 0;
      turn.flightSearch = false;
    }

    if (turn.flightSearch) {
      // Any traveler can suggest flights; only the Captain's search replaces the list, and others append.
      const replace = captain && !(booked.flight && !unlocked.has("flight"));
      const found = await searchTripFlights({ db, tripId: trip.id, memberId: member.id, meta, profile: nextProfile, replace, append: !captain })
        .catch(() => ({ flights: [], problem: "flight search failed", origin: nextProfile.origin || null, destination: null }));
      results.flights = { ...found, savedToExplore: replace && found.flights.length > 0, bookedFlightKept: !replace };
      if (replace) refs.push(...found.flights.map((f) => f.ref));
      exploreUpdated = exploreUpdated || (replace && found.flights.length > 0);
      if (captain && nextProfile.origin) {
        const plan = (meta.plan || {}) as Record<string, unknown>;
        const origin = (plan.origin || {}) as Record<string, unknown>;
        if (origin.raw !== nextProfile.origin) {
          const planPatch = { ...plan, origin: { raw: nextProfile.origin, label: nextProfile.origin, duffel: null, nuitee: null, confidence: 0.5, countryCode: null, alternatives: [] } };
          await saveMeta(db, trip.id, { plan: planPatch });
          meta.plan = planPatch;
        }
      }
    }

    if (turn.staySearch && !(booked.stay && !unlocked.has("stay"))) {
      const stays = await searchTripStays({ db, tripId: trip.id, memberId: member.id, meta, profile: nextProfile, area: turn.newArea, append: !captain || (turn.otherOptions && !unlocked.has("stay") && !unlocked.has("area")), excludeNames: shownNames }).catch(() => []);
      results.stays = { area: turn.newArea || nextProfile.preferredArea || null, items: stays };
      refs.push(...stays.map((x) => x.ref));
      exploreUpdated = exploreUpdated || stays.length > 0;
    }

    if (captain && shownPairs.size) await saveMeta(db, trip.id, { travisShownDatePairs: [...shownPairs].slice(-20) });
    void dateOptionsDone;

    if (nextProfileEarly.searchExclusions && refs.length) {
      const kept = await dropExcludedNewItems(db, trip.id, nextProfileEarly.searchExclusions, refs, booked, unlocked).catch(() => refs);
      refs.splice(0, refs.length, ...kept);
    }

    let messages = turn.messages;
    let reply = turn.reply;
    if (Object.keys(results).length) {
      const presented = await presentSearchResults({ message, reply: turn.reply.content, results, refs }).catch(() => null);
      if (presented) {
        reply = { ...turn.reply, content: presented.reply, refs: presented.refs.length ? presented.refs : refs, chips: presented.chips.length ? presented.chips : turn.reply.chips };
        messages = sanitizeTripChat([...turn.messages.slice(0, -1), reply]);
      } else if (refs.length) {
        reply = { ...turn.reply, refs };
        messages = sanitizeTripChat([...turn.messages.slice(0, -1), reply]);
      }
    }

    // Snapshot cards on every message so older replies keep their own results after later searches.
    const allCards = await cardsForExplore(db, trip.id).catch(() => [] as ChatCard[]);
    const byRef = new Map(allCards.map((c) => [c.ref, c]));
    messages = messages.map((m) => {
      if (m.role !== "assistant" || m.cards?.length || !m.refs?.length) return m;
      const cards = m.refs.map((r) => byRef.get(r)).filter((c): c is ChatCard => Boolean(c));
      return cards.length ? { ...m, cards } : m;
    });
    reply = messages[messages.length - 1]?.role === "assistant" ? { ...reply, ...(messages[messages.length - 1]!.cards ? { cards: messages[messages.length - 1]!.cards } : {}) } : reply;

    if (captain) {
      await saveMeta(db, trip.id, { travisChat: messages, intakeProfile: nextProfile });
    } else {
      await db.update(schema.trips)
        .set({ metadata: sql`jsonb_set(coalesce(${schema.trips.metadata}, '{}'::jsonb), '{travisChats}', coalesce(${schema.trips.metadata}->'travisChats', '{}'::jsonb) || ${JSON.stringify({ [member.id]: messages })}::jsonb)` })
        .where(eq(schema.trips.id, trip.id));
      const dietaryChanged = Boolean(nextProfile.dietary && JSON.stringify(nextProfile.dietary) !== JSON.stringify(profile.dietary));
      if (dietaryChanged) {
        await saveMeta(db, trip.id, { intakeProfile: {
          ...profile,
          ...(savedGroupProfile ? { groupProfile: savedGroupProfile } : {}),
          dietary: nextProfile.dietary,
        } });
      }
    }
    return json({ ok: true, reply, refreshSearch: false, exploreUpdated, addToPlan: turn.addToPlan });
  } catch (err) {
    console.error("[travis/trip-chat]", err);
    return json({ ok: false, error: "Can't connect right now" }, 502);
  }
}
