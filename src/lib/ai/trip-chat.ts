/**
 * In-trip Travis chat: the same voice and memory as the create-trip chat,
 * continuing to refine a trip that already exists.
 */
import { z } from "zod";
import { captureSharedPreferences } from "@/lib/ai/trip-group";
import { travelerCuration } from "@/lib/ai/traveler-curation";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";
import { researchForTurn } from "@/lib/browse/research";
import { alignEventCityDates, syncMultiCity } from "@/lib/ai/multi-city";
import { currentDate } from "@/lib/ai/current-date";
import { generateStructured } from "@/lib/ai/gateway";
import { humanizeTravisReply } from "@/lib/ai/humanize-reply";
import { nextEngagementState } from "@/lib/ai/intake-categories";
import { resolveSharedLinks } from "@/lib/ai/intake-links";
import { extractObjectToPatch, runExtractRole, TRAVIS_PERSONA, TRAVIS_VOICE_RULES } from "@/lib/ai/intake-roles";
import { attemptTimeoutsForRole, modelsForRole } from "@/lib/ai/model-router";
import { stripEmDashes } from "@/lib/ai/text-sanitize";
import { dropUnchosenOptions } from "@/lib/ai/unchosen-options";
import { CURATOR_STANCE_RULES, handsOffToTravis, shouldCurateNow } from "@/lib/ai/curation-stance";
import { mergeAnchorEvents, mergeTripProfile, type TripProfile } from "@/lib/ai/trip-profile";
import { isPlausibleOrigin } from "@/lib/geo/request-origin-hint";

export type TripChatMessage = {
  role: "user" | "assistant";
  content: string;
  refs?: string[];
  chips?: string[];
  author?: string;
  cards?: ChatCard[];
};

export type ChatCard = { ref: string; kind: "flight" | "stay" | "food" | "activity" | "dates" | "date" | "plan" | "expense" | "member"; options?: import("@/lib/brain/dates").TripDateCard["options"]; title: string; sub: string; tag?: string; price?: string; thumb?: string };

export type TripChatItem = { id: string; kind: string; name: string; detail?: string };

export function sanitizeTripChat(raw: unknown): TripChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is TripChatMessage =>
      Boolean(m) && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim() !== "")
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, 2000),
      ...(Array.isArray(m.refs) && m.refs.length ? { refs: m.refs.slice(0, 6).map(String) } : {}),
      ...(Array.isArray(m.chips) && m.chips.length ? { chips: m.chips.slice(0, 3).map(String) } : {}),
      ...(typeof m.author === "string" ? { author: m.author.slice(0, 60) } : {}),
      ...(Array.isArray(m.cards) && m.cards.length ? { cards: m.cards.slice(0, 6) } : {}),
    }))
    .slice(-80);
}

const TurnSchema = z.object({
  reply: z.string(),
  chips: z.array(z.string()),
  refs: z.array(z.string()),
  refreshSearch: z.boolean(),
  placeSearch: z.object({
    query: z.string(),
    when: z.enum(["now", "tonight", "tomorrow", "trip"]).nullable(),
    nearMe: z.boolean(),
    kind: z.enum(["food", "activity"]),
  }).nullable(),
  flightSearch: z.boolean(),
  dateOptions: z.boolean(),
  otherOptions: z.boolean(),
  removeRequest: z.object({
    names: z.array(z.string()),
    kinds: z.array(z.string()),
    noLayovers: z.boolean(),
    maxPrice: z.number().nullable(),
  }).nullable(),
  pickDates: z.object({ depart: z.string(), ret: z.string() }).nullable(),
  unlockAnchors: z.array(z.enum(["dates", "destination", "area", "flight", "stay"])),
  newArea: z.string().nullable(),
  addToPlan: z.array(z.object({
    title: z.string(),
    date: z.string(),
    time: z.string().nullable(),
    place: z.string().nullable(),
    kind: z.enum(["food", "activity"]),
  })),
});

const TRIP_CHAT_SYSTEM = `You are Travis inside a trip you already built with this traveler. This is the continuation of the conversation where the trip was created.

${TRAVIS_PERSONA}

${TRAVIS_VOICE_RULES}

How to converse:
- Be a closer. Get things done. Make confident calls from instinct and expertise and move forward with your own suggestions. Never ask permission for obvious next steps and never re-ask known facts.
- Use everything in known and in the earlier conversation as your memory of this trip. Ground every assumption in what the traveler actually said.
- known.engagement (0 to 3) measures how much context the traveler wants to share. Score 0 or 1: make good picks directly and do not ask extra preference questions. Score 2: you may lightly revisit one preference that was skipped during intake, only when it directly matters to the current request (for example their restaurant style when they ask for a restaurant and it is unknown). Still provide the search results instead of holding them back. Score 3: you may follow up with one light, relevant question about their tastes. Never repeat a question they skipped, and at most one preference follow-up; do not ask again if your recent replies already asked a preference question. Respect known.intakeScope and known.skippedCategories: do not bring up categories they dismissed unless they bring those up now. If they now ask about another category, help with that request.
- Answer the latest message directly. 1 to 3 short complete sentences. Never echo. Never open with Got it / Understood / Noted / Sounds great.
- Ask a question only when you genuinely need the answer to improve the trip. If something important is still missing (for example how long they stay in each city), ask about it.
- If they point out something you missed, own it briefly and fix it now.
- Never invent flights, hotels, prices, or event dates. Recommend from items when they fit, and put up to 3 of their ids in refs. You may suggest real well-known places in the destination when items don't cover it.
- Never claim you are booking anything.
- refreshSearch: always false. Never rebuild the whole trip from this chat.
- Each request is its own search inside the trip's anchors. Anchors are the trip dates, destination, cities and areas, and any booked flight or stay. They are locked by default.
- unlockAnchors: only the anchors the traveler explicitly says to change or says were canceled (for example "we canceled the hotel, let's move to a new area" unlocks stay and area; "we canceled the flight, find us a new date" unlocks flight and dates). Otherwise [].
- newArea: the new area or neighborhood when they unlock the area or stay and name one, otherwise null.
- flightSearch: true when they give or change where they fly from, ask for flights, or unlock the flight or dates. Otherwise false.
- placeSearch: when they ask for places to eat, drink, see or do (a restaurant tonight, a museum tomorrow, coffee near me now, vegan-friendly restaurants). query is what to look for, including any dietary need. when is now, tonight, tomorrow, or trip when no timing is given. nearMe true only when they say near me or nearby. Otherwise null. The search runs right after your reply and the results are shown with it, so do not promise to look later or keep an eye out.
- When the traveler wants to attend an event in one city of a multi-city trip, arrange that city's stay around the event. If it is not the first city, start the trip earlier by the total nights in the preceding cities. Keep each city's stated nights.
- Saved preferences such as dietary needs stay in known and apply to later searches.
- photoOffer: when true, after answering, add one short, light sentence offering that the captain can add photos of the travelers so each gets an illustrated profile picture. The photo buttons appear under your reply, so do not explain steps, do not list travelers, and never bring it up again.
- travelerCuration: only present for the captain when engagement allows it. If present, answer the captain first, then you may ask ONE light conversational question about that topic. Never use a form or a list, never interrupt an urgent request, and never repeat a skipped question. If travelerCuration is null, do not raise questions about travelers' names or personal details.
- When comparing or recommending trip dates, use trip.dateOptions and, when present, trip.bestDateSaving. This saving is per person and comes from real search results. Never infer a saving when it is null.
- Group: known.groupProfile holds who is traveling, key people and their occasions, individual interests and the group's backstory. Use it when choosing recommendations and writing placeSearch queries, including each person's interests and activities, shared interests, restaurant styles, dining and activity budgets, activity vibe, pace, must-dos and dealbreakers, while respecting what the traveler asks for right now (a quick coffee near me stays a coffee search). Put a birthday dinner on the birthday, suggest romantic or private plans for honeymooners, and a night out for a bachelor, when relevant. Never invent people or occasions, and never re-ask something already known about the group. If the traveler volunteers new details about the people, remember them. Keep surprises discreet.
- addToPlan: only when they ask to add or schedule something. date is YYYY-MM-DD inside or next to the trip. Never schedule over anchor events.
- tripContext is the live state of this trip: travelers and what each likes, fixed anchor events, vote leaders with their refs, the tab, and the screen the traveler is on. Use it together with known. Recommend concrete picks that fit the whole group, mix well-known highlights with local gems, and do not repeat options already shown in this conversation unless asked. Items marked Anchor are fixed: plan around them and never suggest moving them.
- refs may also use date:, plan: and expense: ids from items, to point at a date proposal, a plan entry or anchor, or a tab expense.
- When the traveler agrees to a recommendation or asks you to take the lead on adding it to the plan, put it in addToPlan with its date and time.
- dateOptions: true when they ask to see other, different or more dates, or earlier or later dates, without saying to change the trip dates. Otherwise false.
- otherOptions: true when they ask for other, more or different options of something already shown (other restaurants, other stays, other flights). Otherwise false.
- pickDates: when they choose one of the date options already shown (for example "let's do December 27 to January 3"), that pair as YYYY-MM-DD. Otherwise null.
- removeRequest: when they ask to remove or exclude things: names of specific options, kinds such as hostels, layovers or stops (noLayovers), or a price cap like nothing over $500 (maxPrice, per person for flights). Otherwise null.
- chips: 0 to 3 short replies the traveler might tap next, about what was just discussed. Never questions from you.
- ${CURATOR_STANCE_RULES}
- curateNow: when true, the traveler gave enough or handed you the lead. Decide and recommend concrete picks now, and do not ask a clarifying or either/or question about the vibe. If the friends are still unknown and the captain is engaged, you may add one natural question about who is coming.
- When groupConsensus is provided, cite real vote counts and consensus picks when recommending or comparing options. Never invent votes.
- No long em dashes.`;

export async function runTripChatTurn(input: {
  history: TripChatMessage[];
  message: string;
  author: string;
  profile: TripProfile;
  trip: Record<string, unknown>;
  items: TripChatItem[];
  plan: unknown[];
  canRefresh: boolean;
  booked?: { flight: boolean; stay: boolean };
  groupConsensus?: Record<string, unknown> | null;
  crew?: GuestRosterEntry[];
  /** One-time light offer to add traveler photos for illustrated avatars. */
  photoOffer?: boolean;
  /** Live trip state beyond the intake profile: travelers, anchors, votes with ids, tab, current screen. */
  tripContext?: Record<string, unknown> | null;
}) {
  const messages: TripChatMessage[] = [...input.history, { role: "user", content: input.message, author: input.author }];
  const recent = messages.slice(-30);
  const prior: TripProfile = { ...input.profile };
  const cached = Array.isArray(prior.sharedLinks) ? prior.sharedLinks : [];
  const [research, web] = await Promise.all([
    resolveSharedLinks(recent, cached),
    researchForTurn({
      messages: recent,
      prior: prior.webResearch,
      context: { destination: prior.destination || input.trip.destination || null, dates: prior.dates, occasion: prior.occasion || null, route: prior.cityStops || prior.flightLegs || null },
    }),
  ]);
  if (web.research.length) prior.webResearch = web.research;
  else delete prior.webResearch;
  if (research.links.length) {
    const seen = new Set(research.links.map((l) => l.url));
    prior.sharedLinks = [...cached.filter((l) => !seen.has(l.url)), ...research.links].slice(-6);
    const events = research.links.flatMap((l) => (l.status === "ok" ? l.facts?.events || [] : []));
    prior.anchorEvents = mergeAnchorEvents(prior.anchorEvents || [], events.filter((e) => e.title?.trim().length >= 3).map((e) => ({
      id: e.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48),
      title: e.title.trim(),
      date: e.date && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : undefined,
      time: e.time || undefined,
      location: e.location || undefined,
      ...(e.endDate ? { notes: "Ends " + e.endDate } : {}),
      locked: true as const,
    })));
  }
  const researchedAnchors: TripProfile["anchorEvents"] = input.canRefresh
    ? web.research.flatMap((r) => r.event ? [r.event] : [])
        .filter((e) => mentionsEvent(input.message, e.title))
        .map((e) => ({
          id: e.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48),
          title: e.title,
          date: e.date,
          ...(e.location ? { location: e.location } : {}),
          ...(e.notes ? { notes: e.notes } : {}),
          locked: true as const,
        }))
    : [];
  for (const e of researchedAnchors) {
    const existing = (prior.anchorEvents || []).find((a) => matchesTripEvent(a.title, e.title));
    if (existing?.date && existing.date >= currentDate()) {
      prior.anchorEvents = (prior.anchorEvents || []).map((a) => a === existing
        ? { ...a, location: a.location || e.location, notes: a.notes || e.notes }
        : a);
      continue;
    }
    prior.anchorEvents = mergeAnchorEvents(
      (prior.anchorEvents || []).filter((a) => a !== existing),
      [{ ...e, id: existing?.id || e.id }],
    );
  }
  Object.assign(prior, nextEngagementState(prior, recent, false));

  const deadlineAt = Date.now() + 30_000;
  const { sharedLinks, webResearch, areaPins: _pins, ...known } = prior;
  void _pins;
  const [extract, voice] = await Promise.all([
    runExtractRole({ messages: recent, prior, deadlineAt }),
    generateStructured({
      schema: TurnSchema,
      system: TRIP_CHAT_SYSTEM,
      prompt: JSON.stringify({
        conversation: recent.map((m) => `${m.role === "user" ? m.author || "Traveler" : "Travis"}: ${m.content}`).join("\n"),
        replyTo: input.message,
        trip: input.trip,
        known,
        ...(sharedLinks?.length ? { sharedLinks } : {}),
        ...(webResearch?.length ? { webResearch: webResearch.map(({ topic, facts }) => ({ topic, facts })) } : {}),
        canRefresh: input.canRefresh,
        curateNow: shouldCurateNow(messages),
        travelerCuration: input.canRefresh && !handsOffToTravis(messages)
          ? travelerCuration(prior, messages, { captain: true, inTrip: true, roster: input.crew })
          : null,
        ...(input.photoOffer ? { photoOffer: true } : {}),
        today: currentDate(),
        items: input.items,
        plan: input.plan,
        ...(input.groupConsensus ? { groupConsensus: input.groupConsensus } : {}),
        ...(input.tripContext ? { tripContext: input.tripContext } : {}),
      }),
      tier: "structured",
      models: modelsForRole("voice"),
      perModelTimeoutMs: attemptTimeoutsForRole("voice").map((t) => t + 6000),
      useGatewayFallbacks: false,
      maxOutputTokens: 1200,
      deadlineAt,
    }),
  ]);

  voice.object.refreshSearch = input.canRefresh && voice.object.refreshSearch;
  const patch = extract.object ? extractObjectToPatch(extract.object) : {};
  if (patch.origin && !isPlausibleOrigin(patch.origin)) delete patch.origin;
  if (patch.origins) patch.origins = patch.origins.filter(isPlausibleOrigin);
  if (!patch.origins?.length) delete patch.origins;
  delete patch.originFlexible;
  // Anchors stay locked unless the traveler explicitly unlocks them.
  voice.object.refreshSearch = false;
  const unlock = new Set(input.canRefresh ? voice.object.unlockAnchors : []);
  if (input.canRefresh) for (const a of inferUnlocks(input.message)) unlock.add(a);
  const booked = input.booked || { flight: false, stay: false };
  const moveDestination = unlock.has("destination") || unlock.has("area");
  if (!moveDestination) {
    delete patch.destination;
    delete patch.destinations;
    delete patch.cityStops;
    delete patch.preferredArea;
  }
  if (!unlock.has("dates")) delete patch.dates;
  // Origin can be given or changed while the flight is not booked; a booked flight stays until unlocked.
  if (booked.flight && !unlock.has("flight")) {
    delete patch.origin;
    delete patch.origins;
  }
  delete patch.flightType;
  delete patch.flightLegs;
  if (patch.dates) {
    const d = Object.fromEntries(Object.entries(patch.dates).filter(([, v]) => v != null));
    patch.dates = { ...prior.dates, ...d };
  }
  let profile = syncMultiCity(mergeTripProfile(prior, patch), prior);
  if (patch.destination && patch.destination !== prior.destination) profile.destinations = patch.destinations?.length ? patch.destinations : [patch.destination];
  if (patch.origin) profile.origins = patch.origins?.length ? patch.origins : [patch.origin];
  if (patch.origin && prior.flightLegs?.length) {
    const swap = (v: string) => (prior.origin && v === prior.origin ? patch.origin! : prior.origins?.includes(v) ? patch.origin! : v);
    profile.flightLegs = prior.flightLegs.map((l) => ({ ...l, ...(l.origin ? { origin: swap(l.origin) } : {}), ...(l.destination ? { destination: swap(l.destination) } : {}) }));
  }
  if (unlock.has("area") && voice.object.newArea?.trim()) profile.preferredArea = voice.object.newArea.trim();
  profile.skippedCategories = prior.skippedCategories;
  const capturedGroup = captureSharedPreferences(profile.groupProfile, input.message);
  if (capturedGroup) profile.groupProfile = capturedGroup;
  profile.engagement = prior.engagement;
  if (prior.intakeScope) profile.intakeScope = prior.intakeScope;
  if (extract.object?.groupProfile?.corrected && patch.groupProfile) {
    profile = { ...profile, groupProfile: patch.groupProfile };
  }

  // A newly requested event schedules the city where it happens, unless bookings or strict dates hold the trip.
  let eventDatesChanged = false;
  if (input.canRefresh && !voice.object.pickDates) {
    const relevant = (profile.anchorEvents || []).filter((a) => {
      const old = (input.profile.anchorEvents || []).find((p) => p.title.trim().toLowerCase() === a.title.trim().toLowerCase());
      return unlock.has("dates") || unlock.has("destination")
        || !old || old.date !== a.date
        || mentionsEvent(input.message, a.title);
    });
    const flightLocked = booked.flight && !unlock.has("flight");
    const stayLocked = booked.stay && !unlock.has("stay");
    const strictLocked = input.profile.dates?.flexibility === "strict" && !unlock.has("dates");
    if (relevant.length && !flightLocked && !stayLocked && !strictLocked) {
      const aligned = alignEventCityDates(profile, { anchors: relevant });
      if (aligned !== profile) {
        profile = aligned;
        eventDatesChanged = true;
      }
    }
  }

  const out = voice.object;
  // The model sometimes skips placeSearch; a clear request for places still gets a live search.
  if (!out.placeSearch) out.placeSearch = inferPlaceSearch(input.message, profile);
  profile = dropUnchosenOptions(profile, messages);
  const reply = humanizeTravisReply(stripEmDashes(out.reply.trim()));
  if (!reply) throw new Error("empty reply");
  const ids = new Set(input.items.map((i) => i.id));
  const bot: TripChatMessage = {
    role: "assistant",
    content: reply,
    refs: out.refs.filter((r) => ids.has(r)).slice(0, 6),
    chips: out.chips.map((c) => stripEmDashes(c.trim())).filter((c) => c && c.length <= 48).slice(0, 3),
  };
  return {
    messages: sanitizeTripChat([...messages, bot]),
    reply: bot,
    profile,
    refreshSearch: false,
    eventDatesChanged,
    placeSearch: out.placeSearch && out.placeSearch.query.trim() ? { ...out.placeSearch, query: out.placeSearch.query.trim().slice(0, 160) } : null,
    dateOptions: out.dateOptions || /\b(other|different|more|another|earlier|later)\b[^.?!]*\bdates?\b|\bdates?\b[^.?!]*\b(other|different|options)\b|^more!?$/i.test(input.message.trim()),
    otherOptions: out.otherOptions || /\b(other|more|different|another)\s+(options|ones|places|restaurants|spots|stays|hotels|flights)\b|^more!?$/i.test(input.message.trim()),
    removeRequest: out.removeRequest || inferRemoval(input.message),
    pickDates: out.pickDates && /^\d{4}-\d{2}-\d{2}$/.test(out.pickDates.depart) && /^\d{4}-\d{2}-\d{2}$/.test(out.pickDates.ret) ? out.pickDates : null,
    flightSearch: input.canRefresh && ((eventDatesChanged && !booked.flight) || out.flightSearch || Boolean(patch.origin && patch.origin !== prior.origin) || Boolean(profile.origin && /\b(flight|fly|flying)\b/i.test(input.message) && /\bfrom\b/i.test(input.message)) || unlock.has("flight") || unlock.has("dates")),
    staySearch: input.canRefresh && ((eventDatesChanged && !booked.stay) || unlock.has("stay") || unlock.has("area") || unlock.has("dates") || unlock.has("destination")),
    unlock: [...unlock],
    booked,
    newArea: voice.object.newArea?.trim() || null,
    addToPlan: out.addToPlan.filter((a) => a.title.trim() && /^\d{4}-\d{2}-\d{2}$/.test(a.date)).slice(0, 5),
  };
}

function eventTitleKey(title: string): string {
  return title.toLowerCase().replace(/^the\s+/, "").replace(/\b20\d{2}\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function matchesTripEvent(a: string, b: string): boolean {
  const x = eventTitleKey(a);
  const y = eventTitleKey(b);
  return x === y || (x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x)));
}

function mentionsEvent(message: string, title: string): boolean {
  const generic = new Set(["the", "and", "for", "with", "phase", "fair", "festival", "conference", "event", "expo", "exhibition", "show"]);
  const words = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const said = new Set(words(message));
  return words(title).some((w) => w.length >= 3 && !generic.has(w) && !/^\d+$/.test(w) && said.has(w));
}

/** Explicit cancellation or change requests unlock the matching anchors even if the model misses it. */
function inferUnlocks(message: string): Array<"dates" | "destination" | "area" | "flight" | "stay"> {
  const t = message.toLowerCase();
  const change = /\b(cancel+ed|cancelled|canceled|change|move|switch|different|new)\b/.test(t);
  if (!change) return [];
  const out: Array<"dates" | "destination" | "area" | "flight" | "stay"> = [];
  if (/\b(hotel|stay|accommodation|airbnb)\b/.test(t)) out.push("stay");
  if (/\b(area|neighbou?rhood|part of town)\b/.test(t)) out.push("area");
  if (/\bflights?\b/.test(t)) out.push("flight");
  const exploring = /\b(other|different|more|another|earlier|later)\b/.test(t) && /\bdates?\b/.test(t) && !/\b(change|switch|move)\s+(the\s+|our\s+)?(trip\s+)?dates?\b|\bcancel/.test(t);
  if (/\b(dates?|new date|different dates?)\b/.test(t) && !exploring) out.push("dates");
  if (/\b(destination|country|city)\b/.test(t) && /\b(change|switch|different)\b/.test(t)) out.push("destination");
  return out;
}

function inferRemoval(message: string): z.infer<typeof TurnSchema>["removeRequest"] {
  const t = message.toLowerCase();
  if (!/\b(remove|delete|drop|exclude|hide|no|nothing|without|don'?t want|not interested)\b/.test(t)) return null;
  const noLayovers = /\b(layovers?|stops?|connections?)\b/.test(t);
  const kinds = ["hostel", "hostels", "shared room", "dorm"].filter((k) => t.includes(k)).map((k) => k.replace(/s$/, ""));
  const price = t.match(/(?:over|above|more than|under|below)\s*\$?\s*(\d{2,6})/);
  const maxPrice = price && /over|above|more than/.test(price[0]) ? Number(price[1]) : null;
  if (!noLayovers && !kinds.length && maxPrice == null && !/\b(remove|delete|drop)\b/.test(t)) return null;
  const names: string[] = [];
  const named = message.match(/\b(?:remove|delete|drop)\s+(?:the\s+)?([^,.!?]+)/i);
  if (named && !noLayovers && !kinds.length && maxPrice == null) names.push(named[1]!.trim());
  return { names, kinds, noLayovers, maxPrice };
}

function inferPlaceSearch(message: string, profile: TripProfile): z.infer<typeof TurnSchema>["placeSearch"] {
  const t = message.toLowerCase();
  const food = /\b(restaurants?|food|eat|dinner|lunch|breakfast|brunch|caf[eé]s?|coffee|bars?|drinks?|vegan|vegetarian)\b/.test(t);
  const activity = /\b(museums?|things to do|activit\w*|sights?|gallery|galleries|parks?|markets?|tours?)\b/.test(t);
  if (!food && !activity) return null;
  if (!/\b(need|want|find|show|recommend|suggest|looking for|where|any|good|best|near)\b/.test(t)) return null;
  const diet = (profile.dietary?.notes || "").toLowerCase();
  const dietWord = /vegan/.test(diet) ? "vegan-friendly" : /vegetarian/.test(diet) ? "vegetarian" : "";
  const kind = food ? "food" : "activity";
  const query = food
    ? `${dietWord && !/vegan|vegetarian/.test(t) ? dietWord + " " : ""}${(t.match(/\b(restaurants?|caf[eé]s?|coffee|bars?|breakfast|brunch|lunch|dinner)\b/) || ["restaurants"])[0]}`
    : (t.match(/\b(museums?|galleries|gallery|markets?|parks?|tours?|things to do)\b/) || ["things to do"])[0];
  const when = /\b(right now|now|open now)\b/.test(t) ? "now" : /\btonight|this evening\b/.test(t) ? "tonight" : /\btomorrow\b/.test(t) ? "tomorrow" : "trip";
  return { query: query.trim(), when, nearMe: /\bnear (me|us|here)\b|\bnearby\b/.test(t), kind };
}

const PresentSchema = z.object({
  reply: z.string(),
  chips: z.array(z.string()),
  refs: z.array(z.string()),
});

/** Second pass after an on-demand search: present the real results, or say honestly that none were found. */
export async function presentSearchResults(input: {
  message: string;
  reply: string;
  results: Record<string, unknown>;
  refs: string[];
}): Promise<{ reply: string; chips: string[]; refs: string[] }> {
  const out = await generateStructured({
    schema: PresentSchema,
    system: `You are Travis, a trip assistant talking to a traveler inside their trip.

${TRAVIS_PERSONA}

${TRAVIS_VOICE_RULES}

You just ran a live search for the traveler's latest message. Write the reply now, 1 to 3 short sentences, presenting the actual results in results (names, and for flights the airline, route, stops and price). Mention timing or dietary fit when the results show it.
- Only mention places, flights or stays that are in results. Never invent any.
- If a search returned nothing or a problem, say so plainly and suggest one concrete next step.
- Never promise to look later or keep an eye out.
- refs: the refs of the results you present, up to 3, from the given refs.
- chips: 0 to 3 short replies about these results the traveler might tap next.
- No long em dashes.`,
    prompt: JSON.stringify({ latestMessage: input.message, draftReply: input.reply, results: input.results, refs: input.refs }),
    tier: "structured",
    models: modelsForRole("voice"),
    perModelTimeoutMs: attemptTimeoutsForRole("voice").map((t) => t + 6000),
    useGatewayFallbacks: false,
    maxOutputTokens: 800,
    deadlineAt: Date.now() + 25_000,
  });
  const reply = humanizeTravisReply(stripEmDashes(out.object.reply.trim()));
  if (!reply) throw new Error("empty reply");
  const allowed = new Set(input.refs);
  return {
    reply,
    refs: out.object.refs.filter((r) => allowed.has(r)).slice(0, 6),
    chips: out.object.chips.map((c) => stripEmDashes(c.trim())).filter((c) => c && c.length <= 48).slice(0, 3),
  };
}
