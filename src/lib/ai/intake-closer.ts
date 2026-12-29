/**
 * Hard closing state machine for Travis intake.
 * Savvy trip juice (length, departure, stay dynamic, splurge, rhythm, taste)
 * gates auto-close - never a dry form or micro-logistics loop.
 * Zero long em dashes.
 */

import type { TripProfile } from "@/lib/ai/trip-profile";

export const CLOSER_HARD_CAP_TURN = 3;

export type IntakeChatMessageLike = {
  role: "user" | "assistant";
  content: string;
};

/**
 * Elite travel-advisor juice keys that actually change curation.
 * Ask 2-3 of the highest-signal missing ones per turn - never a 5-bullet form.
 */
export type CoreJuiceKey =
  | "length"
  | "departure"
  | "travelers"
  | "occasion"
  | "trip_type"
  | "goals"
  | "schedule"
  | "spending"
  | "group_dynamics"
  | "stay_dynamic"
  | "splurge_focus"
  | "daily_rhythm"
  | "taste";

/** Soft-propose never fires before this many user turns (no first-message jump). */
export const SOFT_PROPOSE_MIN_USER_TURNS = 3;

/** Explicit "I have a good read / let's dive in" handoff language. */
export const DIVE_IN_HANDOFF =
  /\b(?:let'?s dive in|dive in|i(?:'?ve| have) (?:got )?a good (?:read|idea)|good read on (?:you|the (?:crew|group))|i think i(?:'?ve| have) (?:got )?(?:enough|a good))\b/i;

/** Basics checklist keys the founder requires before build (asked 1–2 at a time). */
export type BasicsChecklistKey =
  | "departure"
  | "travelers"
  | "length"
  | "dates"
  | "occasion"
  | "trip_type"
  | "goals"
  | "schedule"
  | "spending";

/** Count user turns in the conversation. */
export function countUserTurns(messages: IntakeChatMessageLike[]): number {
  return messages.filter((m) => m.role === "user" && m.content.trim()).length;
}

export function hasDestination(profile: TripProfile): boolean {
  return Boolean(
    profile.destination ||
      profile.destinations?.[0] ||
      profile.destinationOpen,
  );
}

export function hasRoughDates(profile: TripProfile): boolean {
  return Boolean(
    (profile.dates.start && profile.dates.end) ||
      profile.dates.label ||
      profile.dates.nights ||
      profile.dates.start,
  );
}

/** Concrete trip length (nights or start/end) - a bare month label is not enough. */
export function hasTripLength(profile: TripProfile): boolean {
  return Boolean(
    (profile.dates.start && profile.dates.end) || profile.dates.nights,
  );
}

export function hasDeparture(profile: TripProfile): boolean {
  return Boolean(
    profile.origin ||
      profile.origins?.[0] ||
      profile.originFlexible,
  );
}

export function hasStayDynamic(profile: TripProfile): boolean {
  if (profile.stayDynamic) return true;
  // Explicit travelerMix rooming (shared crew vs private solos) counts.
  const mix = profile.travelerMix;
  if (!mix) return false;
  return mix.shared > 0 || mix.solos > 0 || mix.couples > 0;
}

/**
 * Real group-dynamics understanding: who sleeps how, and whether separate
 * hotels are OK. Headcount alone is not enough.
 */
export function hasGroupDynamics(profile: TripProfile): boolean {
  if (profile.needsRoomingProbe) return false;
  const mix = profile.travelerMix;
  const explicitMix = Boolean(
    mix && (mix.couples > 0 || mix.solos > 0 || mix.shared > 0),
  );
  const stayKnown = Boolean(profile.stayDynamic);
  const separateKnown = typeof profile.separateHotelsOk === "boolean";
  // Need rooming shape (mix and/or stay dynamic) plus one-roof vs split signal
  // when the crew is bigger than a couple.
  const travelers =
    mix?.travelerCount ||
    profile.attendees.travelerCount ||
    0;
  if (travelers >= 3) {
    return (explicitMix || stayKnown) && (stayKnown || separateKnown);
  }
  if (travelers === 2) {
    return explicitMix || stayKnown || Boolean(profile.attendees.couples);
  }
  return explicitMix || stayKnown;
}

export function hasSplurgeFocus(profile: TripProfile): boolean {
  return Boolean(
    profile.splurgeFocus ||
      profile.budget?.tier ||
      profile.budget?.perPerson ||
      profile.budget?.total,
  );
}

export function hasDailyRhythm(profile: TripProfile): boolean {
  return Boolean(profile.dailyRhythm);
}

export function hasTasteAngle(profile: TripProfile): boolean {
  return Boolean(
    profile.vibe ||
      profile.discoveryStyle ||
      profile.dietary?.notes ||
      profile.dietary?.profiles?.length ||
      profile.nonNegotiables.length > 0 ||
      profile.userRecommendations.length > 0 ||
      profile.preferredArea,
  );
}

export function hasBudgetOrVibe(profile: TripProfile): boolean {
  return Boolean(
    hasSplurgeFocus(profile) ||
      profile.vibe ||
      profile.stayStyle ||
      profile.preferredArea ||
      profile.purpose ||
      profile.archetype,
  );
}

export function hasGroupVibe(profile: TripProfile): boolean {
  const travelers =
    profile.travelerMix?.travelerCount ||
    profile.attendees.travelerCount ||
    (profile.attendees.couples || 0) * 2 +
      (profile.attendees.solos || 0) +
      (profile.attendees.shared || 0) ||
    profile.attendees.adults ||
    0;
  const vibeSignal = Boolean(
    profile.vibe ||
      profile.purpose ||
      profile.archetype ||
      profile.audience,
  );
  return travelers > 0 || vibeSignal;
}

export function hasTravelerCount(profile: TripProfile): boolean {
  const count =
    profile.travelerMix?.travelerCount ||
    profile.attendees.travelerCount ||
    (profile.attendees.couples || 0) * 2 +
      (profile.attendees.solos || 0) +
      (profile.attendees.shared || 0) ||
    profile.attendees.adults ||
    0;
  return count > 0;
}

export function hasOccasion(profile: TripProfile): boolean {
  return Boolean(
    profile.occasion ||
      profile.purpose ||
      profile.archetype,
  );
}

export function hasTripType(profile: TripProfile): boolean {
  return Boolean(
    profile.archetype ||
      profile.vibe ||
      profile.purpose ||
      profile.audience,
  );
}

export function hasGoalsOrConstraints(profile: TripProfile): boolean {
  return Boolean(
    profile.mustHaves?.length ||
      profile.mustNots?.length ||
      profile.nonNegotiables.length ||
      profile.userRecommendations.length ||
      profile.activities.length ||
      profile.wishList?.some((w) => w.status !== "dropped"),
  );
}

export function hasScheduleSignal(profile: TripProfile): boolean {
  return typeof profile.plannedSchedule?.hasPlans === "boolean";
}

/**
 * Schedule satisfied by explicit signal, locked anchors, or a soft estimate
 * (nothing locked yet after we already asked).
 */
export function hasScheduleOrEstimate(
  profile: TripProfile,
  messages: IntakeChatMessageLike[] = [],
): boolean {
  if (hasScheduleSignal(profile)) return true;
  if (profile.anchorEvents?.some((a) => a.locked)) return true;
  // Asked once and still open: treat as estimated "nothing locked" so we never re-ask.
  if (coreJuiceAskedInChat(messages).schedule) return true;
  return false;
}

export function hasSpendingStyle(profile: TripProfile): boolean {
  return Boolean(
    profile.spendingStyle ||
      profile.budget?.tier ||
      profile.budget?.perPerson ||
      profile.budget?.total,
  );
}

/** Spending satisfied by explicit style or a soft estimate from vibe / splurge. */
export function hasSpendingOrEstimate(
  profile: TripProfile,
  messages: IntakeChatMessageLike[] = [],
): boolean {
  if (hasSpendingStyle(profile)) return true;
  if (profile.splurgeFocus) return true;
  if (coreJuiceAskedInChat(messages).spending) return true;
  return false;
}

/** Goals satisfied by must-haves, taste angle, or already-asked skip. */
export function hasGoalsOrEstimate(
  profile: TripProfile,
  messages: IntakeChatMessageLike[] = [],
): boolean {
  if (hasGoalsOrConstraints(profile)) return true;
  if (hasTasteAngle(profile)) return true;
  const asked = coreJuiceAskedInChat(messages);
  if (asked.goals || asked.schedule) return true;
  return false;
}

/** Essentials actually required to build a great trip. */
export function hasCloserEssentials(profile: TripProfile): boolean {
  return (
    hasDestination(profile) &&
    hasRoughDates(profile) &&
    hasGroupVibe(profile)
  );
}

/**
 * Founder basics checklist (estimates OK). Soft-propose / readyToBuild need these
 * filled, estimated, or skipped after one ask - never a rigid re-ask loop.
 */
export function hasBasicsChecklist(
  profile: TripProfile,
  messages: IntakeChatMessageLike[] = [],
): boolean {
  return (
    hasDestination(profile) &&
    hasDeparture(profile) &&
    hasTravelerCount(profile) &&
    hasTripLength(profile) &&
    hasRoughDates(profile) &&
    hasOccasion(profile) &&
    hasTripType(profile) &&
    hasGoalsOrEstimate(profile, messages) &&
    hasScheduleOrEstimate(profile, messages) &&
    hasSpendingOrEstimate(profile, messages)
  );
}

/**
 * Soft-propose path: rich people understanding + destination + rough dates.
 * Spending / schedule may still be estimated or skipped after one ask.
 */
export function hasSoftProposeBasics(
  profile: TripProfile,
  messages: IntakeChatMessageLike[] = [],
): boolean {
  return (
    hasCloserEssentials(profile) &&
    hasGroupDynamics(profile) &&
    hasDeparture(profile) &&
    hasTravelerCount(profile) &&
    (hasOccasion(profile) || hasTripType(profile)) &&
    hasSpendingOrEstimate(profile, messages) &&
    hasScheduleOrEstimate(profile, messages)
  );
}

/**
 * Enough curated juice for a tailored trip:
 * basics checklist + real group dynamics (who / rooming / one roof vs split).
 * Never treat bare headcount as enough to start curation.
 */
export function hasEnoughCuratedJuice(
  profile: TripProfile,
  messages: IntakeChatMessageLike[] = [],
): boolean {
  return hasBasicsChecklist(profile, messages) && hasGroupDynamics(profile);
}

/** Core juice still missing from the profile (priority order). */
export function missingCoreJuice(
  profile: TripProfile,
  messages: IntakeChatMessageLike[] = [],
): CoreJuiceKey[] {
  const missing: CoreJuiceKey[] = [];
  if (!hasDeparture(profile)) missing.push("departure");
  if (!hasTravelerCount(profile)) missing.push("travelers");
  if (!hasTripLength(profile)) missing.push("length");
  if (!hasRoughDates(profile)) missing.push("length");
  if (!hasOccasion(profile)) missing.push("occasion");
  if (!hasTripType(profile)) missing.push("trip_type");
  // Collapse goals + schedule: if either is open, prefer one probe.
  if (!hasGoalsOrEstimate(profile, messages) && !hasScheduleOrEstimate(profile, messages)) {
    missing.push("goals");
  } else if (!hasGoalsOrEstimate(profile, messages)) {
    missing.push("goals");
  } else if (!hasScheduleOrEstimate(profile, messages)) {
    missing.push("schedule");
  }
  if (!hasSpendingOrEstimate(profile, messages)) missing.push("spending");
  if (!hasGroupDynamics(profile)) missing.push("group_dynamics");
  if (!hasStayDynamic(profile)) missing.push("stay_dynamic");
  if (!hasSplurgeFocus(profile) && !hasSpendingOrEstimate(profile, messages)) {
    missing.push("splurge_focus");
  }
  if (!hasDailyRhythm(profile)) missing.push("daily_rhythm");
  if (!hasTasteAngle(profile) && !hasGoalsOrEstimate(profile, messages)) {
    missing.push("taste");
  }
  return [...new Set(missing)];
}

export function missingBasicsChecklist(
  profile: TripProfile,
  messages: IntakeChatMessageLike[] = [],
): BasicsChecklistKey[] {
  const missing: BasicsChecklistKey[] = [];
  if (!hasDeparture(profile)) missing.push("departure");
  if (!hasTravelerCount(profile)) missing.push("travelers");
  if (!hasTripLength(profile)) missing.push("length");
  if (!hasRoughDates(profile)) missing.push("dates");
  if (!hasOccasion(profile)) missing.push("occasion");
  if (!hasTripType(profile)) missing.push("trip_type");
  if (!hasGoalsOrEstimate(profile, messages)) missing.push("goals");
  if (!hasScheduleOrEstimate(profile, messages)) missing.push("schedule");
  if (!hasSpendingOrEstimate(profile, messages)) missing.push("spending");
  return missing;
}

/** Whether Travis already asked about each juice field in prior assistant turns. */
export function coreJuiceAskedInChat(
  messages: IntakeChatMessageLike[] = [],
): Record<CoreJuiceKey, boolean> {
  const assistant = messages
    .filter((m) => m.role === "assistant" && m.content.trim())
    .map((m) => m.content)
    .join("\n");
  return {
    length:
      /\b(?:how long|how many (?:days|nights)|roughly how long|trip length|\d+\s*nights?|long weekend|full week|which month|rough dates)\b/i.test(
        assistant,
      ),
    departure:
      /\b(?:flying from|fly from|departure(?: (?:city|hub))?|same hub|different cities|where (?:is|are) (?:everyone|you|y'?all) flying|where (?:are )?you (?:all )?coming from|flexible on flights)\b/i.test(
        assistant,
      ),
    travelers:
      /\b(?:how many (?:of you|people|friends|travelers)|who(?:'?s| is) going|crew size|group size)\b/i.test(
        assistant,
      ),
    occasion:
      /\b(?:occasion|what(?:'?s| is) (?:the )?trip for|birthday|wedding|bachelor|bachelorette|just because)\b/i.test(
        assistant,
      ),
    trip_type:
      /\b(?:type of trip|kind of trip|ski trip|beach trip|city break|food trip|party trip)\b/i.test(
        assistant,
      ),
    goals:
      /\b(?:must[- ]?haves?|must[- ]?dos?|must[- ]?nots?|non[- ]?negotiables?|goals to hit|anything you refuse)\b/i.test(
        assistant,
      ),
    schedule:
      /\b(?:already (?:booked|planned)|anything locked|concert|work meetings?|fixed dates|on the calendar)\b/i.test(
        assistant,
      ),
    spending:
      /\b(?:budget af|smart saver|luxury only|spending style|how(?:'?re| are) we spending|cheap stays|splurge only on)\b/i.test(
        assistant,
      ),
    group_dynamics:
      /\b(?:couples?|singles?|solo rooms?|shar(?:e|ing) rooms?|separate hotels?|one roof|who(?:'?s| is) coming|friends or family|sleeping (?:setup|arrangements?)|own bed)\b/i.test(
        assistant,
      ),
    stay_dynamic:
      /\b(?:shared villa|one roof|under one roof|boutique (?:hotel )?rooms?|separate rooms?|villa(?:\/| or )house|hotel rooms?|rooming|own rooms?|everyone together)\b/i.test(
        assistant,
      ),
    splurge_focus:
      /\b(?:splurge|spend (?:on|comfort)|smart spend|lean stay|go big on|killer dinners?|beach clubs?|private boat|where (?:does|do) (?:the )?(?:group|crew) (?:want to )?spend)\b/i.test(
        assistant,
      ),
    daily_rhythm:
      /\b(?:early risers?|late[- ]?night|slow mornings?|packed days?|one (?:strong )?anchor|past midnight|morning (?:hikes?|beach|coffee)|daily (?:rhythm|pace|energy))\b/i.test(
        assistant,
      ),
    taste:
      /\b(?:sceney|rooftops?|beach clubs?|VIP|neighborhood gems?|hidden bars?|live music|kosher|vegan|dietary|non[- ]?negotiable|blocos?|Sambadrome|apr[eè]s|ski[- ]?level|Guatap[eé]|Laureles|Poblado)\b/i.test(
        assistant,
      ),
  };
}

/**
 * Juice keys that are still missing AND have never been asked once.
 * Turn 1/2 must not close while these remain.
 */
export function unaskedMissingCoreJuice(
  profile: TripProfile,
  messages: IntakeChatMessageLike[] = [],
): CoreJuiceKey[] {
  const asked = coreJuiceAskedInChat(messages);
  return missingCoreJuice(profile, messages).filter((key) => !asked[key]);
}

/** Highest-signal missing juice to ask this turn (cap at 2 for short texts). */
export function prioritizeJuiceAsks(
  missing: CoreJuiceKey[],
  limit = 2,
): CoreJuiceKey[] {
  // People-first: occasion + who/rooming before logistics checklists.
  // Collapse goals + schedule into one probe slot (prefer goals wording).
  const collapsed = missing.filter((k) => k !== "schedule" || !missing.includes("goals"));
  const order: CoreJuiceKey[] = [
    "travelers",
    "occasion",
    "group_dynamics",
    "trip_type",
    "taste",
    "goals",
    "length",
    "departure",
    "spending",
    "schedule",
    "stay_dynamic",
    "splurge_focus",
    "daily_rhythm",
  ];
  return order.filter((k) => collapsed.includes(k)).slice(0, limit);
}

function destinationInsiderHook(profile: TripProfile): string | null {
  const dest = String(
    profile.destination || profile.destinations[0] || "",
  ).toLowerCase();
  const vibe = String(profile.vibe || profile.purpose || "").toLowerCase();
  if (/rio|brazil|brasil|carnival/.test(dest) || /carnival/.test(vibe)) {
    return "For Rio Carnival I'd decide early: street blocos and beach clubs, or a Sambadrome parade night as the anchor";
  }
  if (/aspen|snowmass/.test(dest)) {
    return "For Aspen I'd pin the ski-level mix first: hardcore powder days, or half the crew here for après and spa";
  }
  if (/medell[ií]n|medellin/.test(dest)) {
    return "For Medellín I'd pick the energy: rooftop Poblado nights, or slow Laureles mornings with a Guatapé day trip";
  }
  if (/tulum|cancun|cancún/.test(dest)) {
    return "For Tulum I'd choose the pace early: beach-club nights, or a quieter villa and cenotes arc";
  }
  if (/lisbon|lisboa/.test(dest)) {
    return "For Lisbon I'd lock whether food-led evenings or a quieter residential base sets the week";
  }
  if (/tokyo|kyoto/.test(dest)) {
    return "For Japan I'd decide early whether temples and slow walks or a food-led itinerary own the days";
  }
  return null;
}

/**
 * Conversationalist next ask: react + soft assume + 1–2 people-first questions.
 * Never checklist energy. Each question pulls several context pieces.
 */
export function buildCoreJuiceAskMessage(
  profile: TripProfile,
  missing: CoreJuiceKey[],
): string {
  const dest =
    profile.destination ||
    profile.destinations[0] ||
    "this trip";
  const place = String(dest).split(",")[0]!.trim();
  const count =
    profile.travelerMix?.travelerCount ||
    profile.attendees.travelerCount ||
    0;
  const hook = destinationInsiderHook(profile);
  const asks = prioritizeJuiceAsks(missing, 2);

  // People-first openers when occasion / crew / rooming are still open.
  if (asks.includes("occasion") || asks.includes("travelers")) {
    if (count >= 3) {
      return `${count}, love it for ${place}. Who's the crew? Bachelor party, birthday, just friends?`;
    }
    if (count === 2) {
      return `Two for ${place} - nice. Couple trip, or friends sharing the adventure?`;
    }
    return `Love a ${place} run. Who's coming with you, and what's the occasion?`;
  }

  if (asks.includes("group_dynamics") || asks.includes("stay_dynamic")) {
    if (count >= 3) {
      return `I'm guessing a mix of couples and friends for ${place}. Who wants their own room vs sharing, and are separate hotels fine?`;
    }
    return `I'm guessing you'd rather one solid base than hopping hotels. Couples sharing, anyone wanting a solo room?`;
  }

  if (asks.includes("taste") || asks.includes("goals") || asks.includes("trip_type")) {
    return `Nice. What are you into - adventure or more chill? You eat everything, or any hard nos? Anything already locked on the calendar?`;
  }

  const react =
    hook ||
    (profile.preferredArea
      ? `${place} around ${profile.preferredArea} is a strong shape`
      : `I'm getting a clearer read on ${place}`);

  const parts: string[] = [];
  for (const key of asks) {
    switch (key) {
      case "length":
        parts.push("how many nights / which month");
        break;
      case "departure":
        parts.push("where you're flying from");
        break;
      case "schedule":
        parts.push("anything already locked on the calendar");
        break;
      case "spending":
      case "splurge_focus":
        parts.push("budget-af, smart saver, or luxury only");
        break;
      case "daily_rhythm":
        parts.push("early mornings or late-night slow starts");
        break;
      default:
        break;
    }
  }

  if (parts.length === 0) {
    return `Ok, I think I've got a good read on this crew. Want to dive in, or tweak one piece first?`;
  }
  if (parts.length === 1) {
    return `${react}. ${parts[0].charAt(0).toUpperCase()}${parts[0].slice(1)}?`;
  }
  return `${react}. ${parts[0].charAt(0).toUpperCase()}${parts[0].slice(1)}, and ${parts[1]}?`;
}

/**
 * Chips only when they speed a real choice (binary / ternary).
 * Open questions (taste, goals, open crew lore) return [] so the turn stays chip-less.
 */
export function coreJuiceSuggestionChips(
  missing: CoreJuiceKey[],
): string[] {
  const asks = prioritizeJuiceAsks(missing, 2);
  // Open-ended probes: no chip wall.
  if (
    asks.some((k) => k === "taste" || k === "goals" || k === "daily_rhythm") &&
    !asks.some((k) =>
      ["length", "departure", "occasion", "trip_type", "spending", "schedule", "stay_dynamic"].includes(
        k,
      ),
    )
  ) {
    return [];
  }
  const chips: string[] = [];
  for (const key of asks) {
    switch (key) {
      case "length":
        chips.push("4 nights", "Long weekend", "About a week");
        break;
      case "departure":
        chips.push("Flying from NYC", "Different cities", "Flights flexible");
        break;
      case "travelers":
        chips.push("Just us 2", "4 friends", "About 6–8");
        break;
      case "occasion":
        chips.push("Friend's wedding", "Birthday trip", "Just the boys");
        break;
      case "trip_type":
        chips.push("Beach reset", "City food trip", "Ski weekend");
        break;
      case "goals":
        // Open question - no chips.
        break;
      case "schedule":
        chips.push("Nothing locked yet", "Wedding is fixed", "Concert already booked");
        break;
      case "spending":
        chips.push("Budget af", "Smart saver", "Luxury only");
        break;
      case "group_dynamics":
        chips.push("Mostly couples", "Friends sharing rooms", "Going with my fiancée");
        break;
      case "stay_dynamic":
        chips.push("Shared villa with pool", "Separate boutique rooms", "Mix of both");
        break;
      case "splurge_focus":
        chips.push("Splurge on stay", "Go big on dinners", "Private boat day");
        break;
      case "daily_rhythm":
        // Open rhythm question - no chips.
        break;
      case "taste":
        // Open taste question - no chips.
        break;
      default:
        break;
    }
  }
  if (!chips.length) return [];
  const seen = new Set<string>();
  return chips
    .filter((c) => {
      const key = c.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3);
}

/**
 * User confirmed a neighborhood / stay style (not just refining the map).
 * e.g. "Ipanema sounds right, keep it boutique" / "Base us in Laureles"
 */
export function signalsNeighborhoodOrStayConfirm(text?: string | null): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  if (/\bbase us in\b/i.test(t)) return true;
  return /\b(?:sounds right|keep it|love (?:it|that)|that works|works for me|perfect|yes,? (?:that|let'?s)|solid|let'?s (?:do|go with|lock)|go with|i'?ll take|lock (?:it|that|in)|boutique|slopeside)\b/i.test(
    t,
  );
}

/**
 * Pull the chosen neighborhood from user text.
 * Handles "Base us in Laureles", "Ipanema sounds right", "Downtown Aspen".
 */
export function extractPreferredAreaFromText(
  text?: string | null,
  knownAreas: string[] = [],
): string | null {
  const raw = String(text || "").trim();
  if (!raw) return null;

  for (const area of knownAreas) {
    const escaped = area.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(raw)) {
      return area;
    }
  }

  const baseUs = raw.match(
    /\b(?:base us in|stay(?:ing)? in|based in|home base(?: in)?|lock(?: us)? in)\s+([A-ZÀ-Ü][\wÀ-ÿ'&.\-]*(?:\s+(?:&|[A-ZÀ-Ü0-9][\wÀ-ÿ'&.\-]*)){0,4})/i,
  );
  if (baseUs?.[1]) return cleanAreaLabel(baseUs[1]);

  const sounds = raw.match(
    /\b([A-ZÀ-Ü][\wÀ-ÿ'&.\-]*(?:\s+(?:&|[A-ZÀ-Ü0-9][\wÀ-ÿ'&.\-]*)){0,4})\s+sounds right\b/i,
  );
  if (sounds?.[1]) return cleanAreaLabel(sounds[1]);

  const goWith = raw.match(
    /\b(?:go with|let'?s (?:do|go with|lock)|i'?ll take)\s+([A-ZÀ-Ü][\wÀ-ÿ'&.\-]*(?:\s+(?:&|[A-ZÀ-Ü0-9][\wÀ-ÿ'&.\-]*)){0,4})/i,
  );
  if (goWith?.[1]) return cleanAreaLabel(goWith[1]);

  // Well-known area names that show up alone or with light confirm language.
  const preferred = raw.match(
    /\bpreferred area\s+([A-ZÀ-Ü][\wÀ-ÿ'&.\-]*(?:\s+(?:&|[A-ZÀ-Ü0-9][\wÀ-ÿ'&.\-]*)){0,4})/i,
  );
  if (preferred?.[1]) return cleanAreaLabel(preferred[1]);

  const known =
    raw.match(
      /\b(Malasa[nñ]a|Chamber[ií]|Chueca|Retiro|Ipanema(?:\s*&\s*Leblon)?|Leblon|Copacabana|Santa Teresa|Lapa|Laureles|El Poblado|Provenza|Downtown Aspen|Ajax(?:\s*\/\s*Aspen Mountain)?|Snowmass|West End|East Aspen|Chiado|Baixa|Pr[ií]ncipe Real)\b/i,
    )?.[1];
  if (known && (signalsNeighborhoodOrStayConfirm(raw) || /\bpreferred area\b/i.test(raw))) {
    return cleanAreaLabel(known);
  }
  return null;
}

function cleanAreaLabel(label: string): string {
  return label
    .trim()
    .replace(/[.,!;:]+$/g, "")
    .replace(/\s+/g, " ");
}

/**
 * Soft propose: enough curated juice to offer the trip card, but user still decides.
 * Never auto-builds. Neighborhood confirm alone is not enough without juice.
 */
export function shouldSoftPropose(input: {
  profile: TripProfile;
  userTurnCount: number;
  userText?: string;
  refiningAreas?: boolean;
  messages?: IntakeChatMessageLike[];
}): boolean {
  if (!hasCloserEssentials(input.profile)) return false;
  if (input.refiningAreas) return false;
  // Never soft-propose from the first couple of messages - gather real context first.
  if (input.userTurnCount < SOFT_PROPOSE_MIN_USER_TURNS) return false;
  const messages = input.messages || [];
  if (hasEnoughCuratedJuice(input.profile, messages)) return true;
  // Soft path: people understanding + dest/dates even if spending/schedule estimated.
  return hasSoftProposeBasics(input.profile, messages);
}

/**
 * Hard close rules:
 * - forceApproval closes when essentials exist (user already saw the brief).
 * - Lead-take / build chips close only when the basics checklist + group dynamics exist.
 * - NEVER auto-close on hard-cap or neighborhood confirm alone.
 * - NEVER close from the first messages without rooming / crew understanding.
 * - Neighborhood refine turns do not close; they re-show a refined area guide first.
 */
export function shouldForceClose(input: {
  profile: TripProfile;
  userTurnCount: number;
  userText?: string;
  forceApproval?: boolean;
  refiningAreas?: boolean;
  messages?: IntakeChatMessageLike[];
}): boolean {
  if (!hasCloserEssentials(input.profile)) return false;
  if (input.forceApproval) return true;
  if (signalsTakeTheLead(input.userText || "")) {
    // User is in control, but still need basics + real crew/rooming understanding.
    return hasEnoughCuratedJuice(input.profile, input.messages || []);
  }
  return false;
}

/** Short offer when juice is ready but the traveler has not confirmed build yet. */
export function buildSoftProposeMessage(profile: TripProfile): string {
  const dest =
    profile.destination ||
    profile.destinations[0] ||
    "this trip";
  const base =
    preferredBaseLabel(profile) ||
    profile.stayStyle ||
    null;
  const stay = profile.stayDynamic
    ? String(profile.stayDynamic).replace(/_/g, " ")
    : null;
  const shape = [base, stay].filter(Boolean).join(", ");
  if (shape) {
    return `Ok, I think I've got a good read on this crew for ${dest} around ${shape}. Let's dive in, or tweak one piece first?`;
  }
  return `Ok, I think I've got a good read on this crew for ${dest}. Let's dive in, or tweak one piece first?`;
}

const TAKE_THE_LEAD =
  /\b(you take the lead|take the lead|build my trip|build it|lock it in|got it,? create|create (?:my )?trip|ship it|do it|let'?s (?:go|build|do it|dive in)|dive in|perfect,? build|i think i(?:'?ve| have) (?:got )?(?:enough|a good))\b/i;

const MICRO_LOGISTICS_BAN =
  /\b(cab|taxi|uber|lyft|ride[- ]?share|car service|same[- ]night transition|dedicated night|transfer between|lapa vs zona|bloco[- ]to[- ]club)\b/i;

export function signalsTakeTheLead(text: string): boolean {
  return TAKE_THE_LEAD.test(text.trim());
}

export function looksLikeMicroLogisticsQuestion(text: string): boolean {
  return MICRO_LOGISTICS_BAN.test(text);
}

/** Rewrite third-person Travis talk into first person. */
export function enforceFirstPersonVoice(text: string): string {
  return text
    .replace(/\bTravis will\b/gi, "I'll")
    .replace(/\bTravis can\b/gi, "I can")
    .replace(/\bTravis is going to\b/gi, "I'm going to")
    .replace(/\bTravis is\b/gi, "I'm")
    .replace(/\bLet Travis\b/gi, "Let me")
    .replace(/\bAsk Travis\b/gi, "Ask me");
}

/**
 * Local-heuristic closer only (when no LLM voice reply exists).
 * Concrete shape: base + anchor + vibe/budget. Always first person.
 */
export function buildCloserMessage(profile: TripProfile): string {
  const dest =
    profile.destination ||
    profile.destinations[0] ||
    "this trip";
  const base =
    profile.preferredArea ||
    profile.stayStyle ||
    "a solid home base";
  const anchor =
    profile.userRecommendations[0] ||
    profile.nonNegotiables[0] ||
    profile.activities[0] ||
    null;
  const vibe = profile.vibe || profile.purpose || profile.archetype || null;
  const budget =
    profile.budget?.perPerson
      ? `about $${profile.budget.perPerson}/person`
      : profile.budget?.total
        ? `about $${profile.budget.total} total`
        : profile.budget?.tier
          ? String(profile.budget.tier)
          : null;
  const stayDynamic = profile.stayDynamic
    ? String(profile.stayDynamic).replace(/_/g, " ")
    : null;
  const splurge = profile.splurgeFocus
    ? `splurge on ${String(profile.splurgeFocus).replace(/_/g, " ")}`
    : null;
  const rhythm = profile.dailyRhythm
    ? `${String(profile.dailyRhythm).replace(/_/g, " ")} rhythm`
    : null;
  const shapeBits = [
    `Base in ${base}`,
    stayDynamic,
    anchor ? `anchor around ${anchor}` : null,
    vibe ? `${String(vibe).replace(/_/g, " ")} energy` : null,
    splurge,
    rhythm,
    budget ? budget : null,
  ].filter(Boolean);
  const shape = shapeBits.join(", ");
  const hasOrigin = Boolean(profile.origin || profile.origins?.[0]);
  const logistics = hasOrigin
    ? "Locking stays, flights, and the day plan now."
    : profile.originFlexible
      ? "Locking stays and the day plan now. Flights stay flexible until you drop hubs."
      : "Locking stays and the day plan now. Drop your departure city whenever and I'll add flights.";
  return `I'll lock ${dest} around ${shape}. ${logistics}`;
}

/** Chosen neighborhood for chips / brief - never invent areas[0] defaults. */
export function preferredBaseLabel(profile?: TripProfile | null): string | null {
  if (!profile) return null;
  if (profile.preferredArea?.trim()) return profile.preferredArea.trim();
  const stay = String(profile.stayStyle || "").trim();
  if (
    stay &&
    !/^(boutique_hotel|airbnb_villa|resort|hostel|mix|slopeside|Stay TBD)$/i.test(
      stay,
    )
  ) {
    return stay;
  }
  return null;
}

function compareAreaChip(dest: string, base: string | null): string {
  if (/rio/i.test(dest)) {
    if (base && /ipanema/i.test(base)) return "Compare Leblon instead";
    if (base && /leblon/i.test(base)) return "Compare Ipanema instead";
    if (base && /santa teresa/i.test(base)) return "Compare Ipanema instead";
    return "Compare Ipanema instead";
  }
  if (/aspen/i.test(dest)) {
    if (base && /downtown/i.test(base)) return "Compare Ajax instead";
    if (base && /ajax|mountain/i.test(base)) return "Compare Downtown instead";
    return "Compare Downtown instead";
  }
  if (/medell/i.test(dest)) {
    if (base && /laureles/i.test(base)) return "Compare El Poblado instead";
    if (base && /poblado/i.test(base)) return "Compare Laureles instead";
    if (base && /provenza/i.test(base)) return "Compare Laureles instead";
    return "Compare El Poblado instead";
  }
  return "Refine the stay";
}

/** Contextual chips for the current closer state (not always the same 3). */
export function closerSuggestionChips(
  readyToBuild: boolean,
  profile?: TripProfile | null,
  opts?: { softPropose?: boolean },
): string[] {
  const dest =
    profile?.destination || profile?.destinations?.[0] || "";
  const base = preferredBaseLabel(profile);
  const hasOrigin = Boolean(profile?.origin || profile?.origins?.[0]);

  if (readyToBuild || opts?.softPropose) {
    const buildChip = base
      ? `Build my ${base} trip`
      : dest
        ? `Build my ${dest.split(",")[0]!.trim()} trip`
        : "Build my trip";
    const compareChip = compareAreaChip(dest, base);
    if (opts?.softPropose) {
      return ["Let's dive in", buildChip, compareChip];
    }
    const third = hasOrigin ? "Adjust dates" : "Add departure city";
    return [buildChip, compareChip, third];
  }

  const oriented = Boolean(profile?.orientedCity);
  if (oriented && dest) {
    return ["Let's dive in", "Show other areas", "Tweak the vibe"];
  }
  if (profile && hasCloserEssentials(profile)) {
    return ["Let's dive in", "Friends sharing rooms", "Tweak the vibe"];
  }
  if (dest) {
    return ["Friend's wedding", "Just the boys", "Birthday trip"];
  }
  return ["Just the boys", "Open to ideas", "Lock dates"];
}

/** Drop chips that are questions Travis would ask, or past-year date traps. */
export function isBadSuggestionChip(chip: string): boolean {
  const t = chip.trim();
  if (!t) return true;
  if (/\?$/.test(t)) return true;
  if (/^(what|where|when|how|why|which|do you|are you|can you|would you)\b/i.test(t)) {
    return true;
  }
  // Current date is Dec 2026 - never suggest 2025 (or earlier) Carnival/year chips.
  if (/\b20(0\d|1\d|2[0-5])\b/.test(t)) return true;
  if (/\bGot it\b|\bUnderstood\b/i.test(t)) return true;
  return false;
}
