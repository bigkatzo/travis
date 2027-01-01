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
import { DateActionError, applyDateConsensus, getTripChatDates, proposeTripDate, setTripDateAnchor, unlockTripDates } from "@/lib/trips/trip-dates";
import { bestTripDateSaving, buildTripDateCard, tripDateShortLabel, buildTripDateState, dateStateFromTrip, tripDateMatrix, tripDateOptions, type TripDateCard } from "@/lib/brain/dates";
import { findActorMembership, resolveTripActor } from "@/lib/trips/membership";
import { isCaptainMember, updateTripAsCaptain } from "@/lib/trips/mutate";
import { updateStoredCrew } from "@/lib/trips/crew-persist";
import { listCrewPhotoTravelers, markCrewPhotoOffer, shouldOfferCrewPhotos } from "@/lib/trips/crew-avatars";
import { alignConsensusRefs, chatPlanEntries, clientPlanEntries, extraChatItems, learnedMemberPrefs, linkedCards, loadChatContext, mergeChatItems, planChatAdds, travelerContext, tripAnchors, type ChatPlanEntry } from "@/lib/ai/trip-chat-context";
import { buildFeedbackState, buildTripState, formatConsensusForChat, projectTripStateForMember, withUserTimeZone, type FeedbackState, type VoteInput } from "@/lib/brain";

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

  const body = (await request.json().catch(() => ({}))) as { message?: unknown; items?: unknown; plan?: unknown; planEntries?: unknown; tab?: unknown; refresh?: unknown; clientTimeZone?: unknown; here?: unknown };
  const profile = mergeTripProfile(createEmptyTripProfile(), (meta.intakeProfile || {}) as Partial<TripProfile>);
  const savedGroupProfile = profile.groupProfile;
  // Server-side privacy projection via shared TripState.
  const initialState = projectTripStateForMember(buildTripState({ id: trip.id, profile, ...(Array.isArray(meta.guestRoster) && meta.guestRoster.length ? { crew: meta.guestRoster as import("@/lib/ai/traveler-mix").GuestRosterEntry[] } : {}) }), { isCaptain: isCaptainMember(member) });
  if (!initialState.groupProfile) delete profile.groupProfile;
  if (!profile.destination && trip.destination) profile.destination = trip.destination;
  if (!profile.dates.start && trip.startDate) profile.dates = { ...profile.dates, start: trip.startDate, end: trip.endDate || undefined };
  const canonicalDates = dateStateFromTrip(meta, trip);
  const savedDateSystem = (meta.plan as { dates?: { system?: unknown } } | undefined)?.dates?.system || meta.tripDateState;
  if (savedDateSystem && canonicalDates.anchor && trip.startDate && trip.endDate) {
    const start = String(trip.startDate).slice(0, 10);
    const end = String(trip.endDate).slice(0, 10);
    if (profile.dates.start !== start || profile.dates.end !== end) {
      profile.dates = {
        ...profile.dates,
        start,
        end,
        nights: canonicalDates.anchor.nights,
        label: tripDateShortLabel(start, end),
      };
    }
  }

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
  const clientPlan = clientPlanEntries(body.planEntries);
  const tab = typeof body.tab === "string" ? body.tab.slice(0, 30) : "";

  try {
    const captain = isCaptainMember(member);
    const tz = typeof body.clientTimeZone === "string" && body.clientTimeZone.length < 64 ? body.clientTimeZone : "UTC";
    return await withUserTimeZone(tz, async () => {
    const [booked, voteRows, memberRows] = await Promise.all([
      bookedKinds(db, trip.id).catch(() => ({ flight: false, stay: false })),
      db.select({
        exploreItemId: schema.votes.exploreItemId,
        memberId: schema.votes.memberId,
        value: schema.votes.value,
        note: schema.votes.note,
        externalId: schema.exploreItems.externalId,
        category: schema.exploreItems.category,
        title: schema.exploreItems.title,
        metadata: schema.exploreItems.metadata,
      }).from(schema.votes).innerJoin(schema.exploreItems, and(eq(schema.exploreItems.id, schema.votes.exploreItemId), eq(schema.exploreItems.tripId, schema.votes.tripId))).where(eq(schema.votes.tripId, trip.id)).catch(() => []),
      db.select({ id: schema.tripMembers.id }).from(schema.tripMembers).where(eq(schema.tripMembers.tripId, trip.id)).catch(() => []),
    ]);
    const feedback: FeedbackState = buildFeedbackState({
      votes: voteRows.map((v) => ({ exploreItemId: v.exploreItemId, externalId: v.externalId, category: v.category, title: v.title, memberId: v.memberId, value: v.value, note: v.note, metadata: (v.metadata || null) as Record<string, unknown> | null } satisfies VoteInput)),
      totalMembers: Math.max(1, memberRows.length),
      exclusions: profile.searchExclusions,
    });
    const initialDates = dateStateFromTrip(meta, trip);
    if (booked.flight && !initialDates.unlockedByCaptain) initialDates.lockedByBooking = true;
    const initialDateRows = Array.isArray(meta.dateMatrix) ? meta.dateMatrix as import("@/lib/ai/trip-planner").DateMatrixRow[] : [];
    const datePeople = Number((meta.plan as { party?: { travelers?: number } } | undefined)?.party?.travelers || meta.travelerCount || 1);
    const dateCurrency = String((meta.plan as { currency?: string } | undefined)?.currency || trip.currency || "USD");
    const ctx = await loadChatContext(db, trip.id, meta as Record<string, any>);
    const anchors = tripAnchors(meta as Record<string, any>, ctx.explore);
    const savedPlan = chatPlanEntries(meta as Record<string, any>);
    const memberPrefs = ((meta as Record<string, any>).memberChatPrefs || {}) as Record<string, Record<string, unknown>>;
    const turnItems = mergeChatItems(items, extraChatItems({ explore: ctx.explore, anchors, planEntries: savedPlan, clientPlan, expenses: ctx.expenses }));
    const turn = await runTripChatTurn({
      tripContext: {
        travelers: travelerContext({ members: ctx.members, roster: Array.isArray(meta.guestRoster) ? meta.guestRoster as import("@/lib/ai/traveler-mix").GuestRosterEntry[] : [], viewerId: member.id, memberPrefs }),
        anchors: anchors.map((a) => ({ ref: "plan:" + a.id, title: a.title, date: a.date, start: a.start, place: a.place })),
        planEntries: [...savedPlan.map((e) => ({ ref: "plan:" + e.id, title: e.title, date: e.date, start: e.start })), ...clientPlan.map((e) => ({ ref: "plan:" + e.id, title: e.title, date: e.date, start: e.start, fixed: e.locked }))].slice(0, 60),
        tab: ctx.expenses.map((x) => ({ ref: "expense:" + x.id, note: x.note, amount: x.amountCents / 100, currency: x.currency })),
        dateProposals: ctx.explore.filter((r) => r.provider === "date_proposal").map((r) => ({ ref: "date:" + r.id, label: r.title })),
        ...(tab ? { currentScreen: tab } : {}),
        speakingWith: { name: member.displayName, role: captain ? "captain" : "member" },
      },
      groupConsensus: alignConsensusRefs(formatConsensusForChat(feedback), ctx.explore),
      canRefresh: captain,
      booked,
      history: threadFor(meta, member),
      message,
      author: member.displayName || "Traveler",
      profile,
      ...(captain && meta.crewProfiles && Array.isArray(meta.guestRoster)
        ? { crew: meta.guestRoster as import("@/lib/ai/traveler-mix").GuestRosterEntry[] }
        : {}),
      photoOffer: captain && shouldOfferCrewPhotos(meta, await listCrewPhotoTravelers(db, trip).catch(() => [])),
      trip: {
        dateOptions: tripDateOptions(initialDates).map(({ depart, return: ret }) => ({ depart, return: ret })),
        datesLockedByBooking: Boolean(booked.flight && !initialDates.unlockedByCaptain),
        bestDateSaving: booked.flight && !initialDates.unlockedByCaptain ? null : bestTripDateSaving(initialDates, initialDateRows, datePeople, dateCurrency),
        title: trip.title, destination: trip.destination, startDate: trip.startDate, endDate: trip.endDate, currency: trip.currency, cities: (meta.plan as { cityItinerary?: unknown } | undefined)?.cityItinerary || null },
      items: turnItems,
      plan,
    });
    // On-demand searches: each request searches inside the trip's anchors and never rebuilds the trip.
    const refs: string[] = [];
    const results: Record<string, unknown> = {};
    let exploreUpdated = false;
    let dateCard: TripDateCard | null = null;
    const unlocked = new Set(turn.unlock);
    if (captain && unlocked.has("dates")) {
      const previous = dateStateFromTrip(meta, trip);
      if (previous.anchor) {
        initialDates.unlockedByCaptain = true;
        initialDates.lockedByBooking = false;
      }
    }
    const actorForDates = { id: member.id, displayName: member.displayName || "Traveler", role: member.role };
    const lockedDates = initialDates.lockedByBooking && !initialDates.unlockedByCaptain;
    const hereRaw = body.here as { lat?: unknown; lng?: unknown } | undefined;
    const here = hereRaw && typeof hereRaw.lat === "number" && typeof hereRaw.lng === "number" ? { lat: hereRaw.lat, lng: hereRaw.lng } : null;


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
    const sharedPick = turn.pickDates
      ? tripDateOptions(dateStateFromTrip(meta, trip)).find((p) => p.depart === turn.pickDates!.depart && p.return === turn.pickDates!.ret)
      : null;
    if (turn.pickDates && lockedDates) {
      turn.pickDates = null;
      turn.flightSearch = false;
      results.datesLocked = { message: "Flights are booked. Only the captain can unlock these dates." };
    }
    if (sharedPick && captain && meta.plan && anchorPair && pairKey(turn.pickDates!) !== pairKey(anchorPair)) {
      try {
        if ((booked.flight || initialDates.mode === "strict") && unlocked.has("dates") && !dateStateFromTrip(meta, trip).unlockedByCaptain) {
          await unlockTripDates(db, trip, actorForDates);
        }
        const changed = await setTripDateAnchor(db, trip, actorForDates, sharedPick.depart, sharedPick.return);
        const [fresh] = await db.select().from(schema.trips).where(eq(schema.trips.id, trip.id)).limit(1);
        if (fresh) Object.assign(meta, fresh.metadata || {});
        nextProfileEarly = { ...nextProfileEarly, dates: { ...nextProfileEarly.dates, start: sharedPick.depart, end: sharedPick.return, nights: sharedPick.nights } };
        anchorPair = { depart: sharedPick.depart, ret: sharedPick.return };
        picked = true;
        turn.flightSearch = false;
        turn.staySearch = false;
        turn.dateOptions = false;
        exploreUpdated = changed.changed;
        unlocked.delete("dates");
      } catch (error) {
        if (!(error instanceof DateActionError)) throw error;
        results.dateChange = { error: error.message };
        picked = true;
        turn.flightSearch = false;
        turn.staySearch = false;
        turn.dateOptions = false;
      }
    }
    if (!picked && captain && turn.pickDates && anchorPair && pairKey(turn.pickDates) !== pairKey(anchorPair)) {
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

    if (!captain && sharedPick && !lockedDates) {
      try {
        const proposal = await proposeTripDate(db, trip, actorForDates, sharedPick.depart, sharedPick.return);
        const applied = await applyDateConsensus(db, trip.id, proposal.proposalId);
        results.dateProposal = { depart: sharedPick.depart, return: sharedPick.return, applied };
        exploreUpdated = true;
      } catch (error) {
        if (!(error instanceof DateActionError)) throw error;
        results.dateChange = { error: error.message };
      }
      turn.dateOptions = false;
    }

    // Other dates: search a few genuinely different pairs of the same length, keep the trip dates as they are.
    let dateOptionsDone = false;
    const asksOtherDates = /\b(other|another|different|more|alternative|alternate|earlier|later)\s+(travel\s+|trip\s+)?(dates?|date options)\b|\b(otras|m[aá]s|diferentes)\s+fechas\b/i.test(message);
    if ((turn.dateOptions || asksOtherDates) && !turn.placeSearch && anchorPair && !picked &&
        (asksOtherDates || lastCards.some((c) => c.kind === "flight" || c.kind === "dates") || /\bdates?\b/i.test(message) || [...history].reverse().some((m) => m.role === "assistant" && (m.refs || []).some((r) => r.startsWith("flight:"))))) {
      try {
        const found = await getTripChatDates(db, trip.id, actorForDates, !lockedDates);
        if (found.locked) {
          results.datesLocked = { message: "Flights are booked. Only the captain can unlock these dates." };
        } else if (found.card) {
          dateCard = found.card;
          results.dateOptions = { tripDates: anchorPair, sameTripLength: true, options: found.card.options, bestSaving: found.bestSaving };
          for (const o of found.card.options) shownPairs.add(pairKey({ depart: o.depart, ret: o.return }));
          exploreUpdated = true;
          const [fresh] = await db.select().from(schema.trips).where(eq(schema.trips.id, trip.id)).limit(1);
          const freshMeta = (fresh?.metadata || {}) as Record<string, unknown>;
          for (const key of ["plan", "tripDateState", "dateMatrix"]) if (key in freshMeta) meta[key] = freshMeta[key];
        }
      } catch (error) {
        console.error("[travis/trip-chat/dates]", error);
        const saved = dateStateFromTrip(meta, trip);
        dateCard = buildTripDateCard(saved, initialDateRows, datePeople, dateCurrency);
        results.dateOptions = { tripDates: anchorPair, sameTripLength: true, options: dateCard.options, searchFailed: true };
      }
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
        const unlockedDates = buildTripDateState({
          anchorDepart: start,
          anchorReturn: end,
          mode: "flexible",
          explicit: true,
          preserveAnchor: true,
          unlockedByCaptain: true,
          lockedByBooking: false,
          events: pinnedEventDates(nextProfile),
        });
        planPatch.dates = { ...dates, anchorDepart: start, anchorReturn: end, matrix: tripDateMatrix(unlockedDates), system: unlockedDates };
        await saveMeta(db, trip.id, { tripDateState: unlockedDates });
        meta.tripDateState = unlockedDates;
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
    const flexibleDates = anchorPair && !datesAreStrict(nextProfile, message) && !picked && !lockedDates;
    const chatDates = dateStateFromTrip({ ...meta }, {
      startDate: anchorPair?.depart || trip.startDate,
      endDate: anchorPair?.ret || trip.endDate,
    });
    if (turn.flightSearch && flexibleDates) {
      const pairs = [
        anchorPair!,
        ...tripDateOptions(chatDates).slice(1).map((p) => ({ depart: p.depart, ret: p.return })),
      ];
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
      const found = await searchTripFlights({ db, tripId: trip.id, memberId: member.id, meta, profile: nextProfile, replace, append: !captain, feedback })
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
      const stays = await searchTripStays({ db, tripId: trip.id, memberId: member.id, meta, profile: nextProfile, area: turn.newArea, append: !captain || (turn.otherOptions && !unlocked.has("stay") && !unlocked.has("area")), excludeNames: shownNames, feedback }).catch(() => []);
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
    let addToPlan: Array<Record<string, unknown>> = turn.addToPlan;
    const planCards: ChatCard[] = [];
    let plannedSaved: ChatPlanEntry[] = [];
    if (turn.addToPlan.length) {
      const planned = planChatAdds(savedPlan, turn.addToPlan, anchors, member.id, () => "chatplan-" + crypto.randomUUID());
      if (planned.saved.length) await saveMeta(db, trip.id, { chatPlanEntries: planned.entries });
      plannedSaved = planned.saved;
      addToPlan = planned.saved.map((e) => ({ id: e.id, title: e.title, date: e.date, time: e.start, place: e.place, kind: e.category }));
      for (const e of planned.saved) planCards.push({ ref: "plan:" + e.id, kind: "plan", title: e.title, sub: [e.date, e.start, e.place].filter(Boolean).join(" · "), tag: "Plan" });
    }
    const freshExplore = await loadChatContext(db, trip.id, meta as Record<string, any>);
    const allCards = [
      ...(await cardsForExplore(db, trip.id).catch(() => [] as ChatCard[])),
      ...linkedCards({ explore: freshExplore.explore, anchors, planEntries: [...savedPlan, ...plannedSaved], clientPlan, expenses: freshExplore.expenses }),
    ];
    const byRef = new Map(allCards.map((c) => [c.ref, c]));
    messages = messages.map((m) => {
      if (m.role !== "assistant" || m.cards?.length || !m.refs?.length) return m;
      const cards = m.refs.map((r) => byRef.get(r)).filter((c): c is ChatCard => Boolean(c));
      return cards.length ? { ...m, cards } : m;
    });
    reply = messages[messages.length - 1]?.role === "assistant" ? { ...reply, ...(messages[messages.length - 1]!.cards ? { cards: messages[messages.length - 1]!.cards } : {}) } : reply;
    if (planCards.length && reply.role === "assistant") {
      const have = new Set((reply.cards || []).map((c) => c.ref));
      reply = { ...reply, cards: [...(reply.cards || []), ...planCards.filter((c) => !have.has(c.ref))].slice(0, 6) };
      messages = sanitizeTripChat([...messages.slice(0, -1), reply]);
    }

    if (dateCard) {
      const savedCard: ChatCard = { ...dateCard };
      reply = { ...reply, cards: [savedCard, ...(reply.cards || [])].slice(0, 6) };
      messages = sanitizeTripChat([...messages.slice(0, -1), reply]);
    }

    if (captain && shouldOfferCrewPhotos(meta, await listCrewPhotoTravelers(db, trip).catch(() => []))) {
      await markCrewPhotoOffer(db, trip.id, { offeredAt: new Date().toISOString() }).catch(() => undefined);
    }

    if (captain) {
      // A date pill may have changed the trip while Travis was answering.
      await db.transaction(async (tx) => {
        const [latest] = await tx.select().from(schema.trips).where(eq(schema.trips.id, trip.id)).for("update");
        if (!latest) return;
        const latestMeta = (latest.metadata || {}) as Record<string, any>;
        let savedProfile = nextProfile;
        const latestChange = latestMeta.tripDateState as import("@/lib/brain/dates").TripDateState | undefined;
        const pillChanged = "tripDateUndo" in latestMeta;
        const latestAnchor = latestChange?.anchor;
        const initialAnchor = initialDates.anchor;
        const chatChangedDates = picked || turn.eventDatesChanged || unlocked.has("dates");
        if (pillChanged && latestAnchor && !chatChangedDates &&
            (latestAnchor.depart !== initialAnchor?.depart || latestAnchor.return !== initialAnchor?.return ||
             JSON.stringify(latestMeta.tripDateUndo) !== JSON.stringify((meta as Record<string, unknown>).tripDateUndo))) {
          savedProfile = {
            ...nextProfile,
            dates: { ...nextProfile.dates, ...(latestMeta.intakeProfile?.dates || {}) },
            ...(latestMeta.intakeProfile?.flightLegs ? { flightLegs: latestMeta.intakeProfile.flightLegs } : {}),
          };
        }
        const countOf = (p: Partial<TripProfile>) => p.travelerMix?.travelerCount || p.attendees?.travelerCount || 0;
        const beforeCount = countOf(profile);
        const afterCount = countOf(savedProfile);
        const storedCount = Number(latestMeta.travelerCount) || Number(latestMeta.plan?.party?.travelers) || afterCount;
        const partySize = afterCount > 0 && beforeCount > 0 && afterCount !== beforeCount ? afterCount : storedCount || afterCount;
        const crew = partySize > 0
          ? await updateStoredCrew(tx, trip.id, {
              ...latestMeta,
              intakeProfile: savedProfile,
              travelerCount: partySize,
            }, { travelers: partySize, captainName: member.displayName || undefined })
          : {};
        const countPatch: Record<string, unknown> = {};
        if (partySize > 0 && partySize !== storedCount) {
          countPatch.travelerCount = partySize;
          if (latestMeta.plan?.party) {
            countPatch.plan = { ...latestMeta.plan, party: { ...latestMeta.plan.party, travelers: partySize } };
          }
          await tx.update(schema.tripMembers).set({ partySize }).where(eq(schema.tripMembers.id, member.id));
        }
        await tx.update(schema.trips)
          .set({ metadata: sql`coalesce(${schema.trips.metadata}, '{}'::jsonb) || ${JSON.stringify({ travisChat: messages, intakeProfile: savedProfile, ...crew, ...countPatch })}::jsonb` })
          .where(eq(schema.trips.id, trip.id));
      });
    } else {
      await db.update(schema.trips)
        .set({ metadata: sql`jsonb_set(coalesce(${schema.trips.metadata}, '{}'::jsonb), '{travisChats}', coalesce(${schema.trips.metadata}->'travisChats', '{}'::jsonb) || ${JSON.stringify({ [member.id]: messages })}::jsonb)` })
        .where(eq(schema.trips.id, trip.id));
      const learned = learnedMemberPrefs(profile, nextProfile);
      if (Object.keys(learned).length) {
        await saveMeta(db, trip.id, { memberChatPrefs: { ...memberPrefs, [member.id]: { ...(memberPrefs[member.id] || {}), ...learned } } });
      }
      const dietaryChanged = Boolean(nextProfile.dietary && JSON.stringify(nextProfile.dietary) !== JSON.stringify(profile.dietary));
      if (dietaryChanged) {
        await saveMeta(db, trip.id, { intakeProfile: {
          ...profile,
          ...(savedGroupProfile ? { groupProfile: savedGroupProfile } : {}),
          dietary: nextProfile.dietary,
        } });
      }
    }
    return json({ ok: true, reply, refreshSearch: false, exploreUpdated, addToPlan });
    });
  } catch (err) {
    console.error("[travis/trip-chat]", err);
    return json({ ok: false, error: "Can't connect right now" }, 502);
  }
}
