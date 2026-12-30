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

/** Explicit dive-in / build handoff language after the AHA moment. */
export const DIVE_IN_HANDOFF =
  /\b(?:let'?s dive in|dive in|build (?:my |the )?(?:[\wÀ-ÿ'&.\-]+\s+){0,4}trip|i(?:'?ve| have) (?:got )?(?:enough|it)|i know (?:exactly )?what you need|ready to build)\b/i;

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
    (profile.dates.start && profile.dates.end) ||
      profile.dates.nights ||
      (profile.flightType === "one_way" && (profile.dates.start || profile.dates.label)),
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

/**
 * Minimum floor before an AHA / trip card: destination, rough dates,
 * real group understanding, and enough turns. Spending, schedule, and
 * goals may still be missing or unasked.
 */
export function hasAhaFloor(
  profile: TripProfile,
  userTurnCount: number,
  messages: IntakeChatMessageLike[] = [],
): boolean {
  const hasSpan =
    hasTripLength(profile) || userStatedTripSpan(messages);
  if ((profile.skippedCategories?.length || 0) >= 2) {
    return hasDestination(profile) && hasRoughDates(profile);
  }
  return (
    hasDestination(profile) &&
    hasRoughDates(profile) &&
    hasSpan &&
    hasGroupDynamics(profile) &&
    userTurnCount >= SOFT_PROPOSE_MIN_USER_TURNS
  );
}

/**
 * User is still expanding a topic (food, a place, a long dump of wishes).
 * Do not cut them off with the trip card on that turn.
 */
export function signalsExcitedExpansion(text?: string | null): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length >= 32) return true;
  const enthusiastic =
    /\b(?:love|obsessed|can'?t wait|cannot wait|dying to|must try|we have to|i(?:'?m| am) into|we(?:'?re| are) into)\b/i.test(
      t,
    );
  const topic =
    /\b(?:tapas|food|wine|nightlife|museum|hike|beach|restaurant|bar|concert|market|wine bars?)\b/i.test(
      t,
    );
  if (enthusiastic && topic && words.length >= 12) return true;
  if (words.length >= 20 && (t.match(/,/g) || []).length >= 2) return true;
  return false;
}

/** True when a voice reply is a group-specific AHA synthesis with a build offer. */
export function looksLikeAhaSynthesis(reply?: string | null): boolean {
  const t = String(reply || "").trim();
  if (t.length < 40) return false;
  // Pure echo / recap with no Travis take or offer is not an AHA.
  if (
    /^(?:i hear you|got it|got that|sounds (?:right|good)|that (?:sounds|works))/i.test(
      t,
    )
  ) {
    return false;
  }
  const hasOffer =
    /\b(?:want me to build|shall i build|want me to lock|should i build|i can (?:definitely )?build|here(?:'?s| is) (?:the|your) trip)\b/i.test(
      t,
    );
  if (!hasOffer) return false;
  if (
    /\?/.test(t) &&
    !/\b(?:want me to build|shall i build|want me to lock|should i build)\b/i.test(t)
  ) {
    return false;
  }
  // Prefer a Travis take (base / rhythm / concrete idea), not a bare recap.
  const hasTake =
    /\b(?:i(?:'?d| would) (?:base|lock|build|keep|put|lean)|based (?:around|in)|i know what you need|food-led|walkable|long weekend|rhythm)\b/i.test(
      t,
    ) || t.length >= 70;
  return hasTake;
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
 * Minimal local fallback when the voice LLM has no reply.
 * One open people-first question. Never a questionnaire or preset multiple choice.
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
  const asks = prioritizeJuiceAsks(missing, 1);
  const top = asks[0];

  if (top === "travelers" || top === "occasion") {
    if (count >= 3) {
      return `${count} for ${place}, love it. Who's the crew, and what's the trip for?`;
    }
    return `Love a ${place} run. Who's coming, and what's the occasion?`;
  }
  if (top === "group_dynamics" || top === "stay_dynamic") {
    return count >= 3
      ? `I'm guessing a mix for ${place}. How are you sleeping, own rooms or sharing under one roof?`
      : `I'm guessing one solid base beats hopping hotels. How are you rooming?`;
  }
  if (top === "taste" || top === "goals" || top === "trip_type") {
    return `What's lighting you up for ${place} right now?`;
  }
  if (top === "departure") {
    return `Where's everyone flying from?`;
  }
  if (top === "length") {
    return `Roughly how long are you thinking?`;
  }
  void destinationInsiderHook(profile);
  return `What else should I know about this crew before I shape ${place}?`;
}

/**
 * Field chips are retired. Mid-conversation chips come from the LLM or geo
 * departure only. Soft-propose / ready chips live in closerSuggestionChips.
 */
export function coreJuiceSuggestionChips(
  _missing: CoreJuiceKey[],
): string[] {
  return [];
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
  if (baseUs?.[1]) {
    const cleaned = cleanAreaLabel(baseUs[1]);
    if (cleaned) return cleaned;
  }

  const sounds = raw.match(
    /\b([A-ZÀ-Ü][\wÀ-ÿ'&.\-]*(?:\s+(?:&|[A-ZÀ-Ü0-9][\wÀ-ÿ'&.\-]*)){0,4})\s+sounds right\b/i,
  );
  if (sounds?.[1]) {
    const cleaned = cleanAreaLabel(sounds[1]);
    if (cleaned) return cleaned;
  }

  const goWith = raw.match(
    /\b(?:go with|let'?s (?:do|go with|lock)|i'?ll take)\s+([A-ZÀ-Ü][\wÀ-ÿ'&.\-]*(?:\s+(?:&|[A-ZÀ-Ü0-9][\wÀ-ÿ'&.\-]*)){0,4})/i,
  );
  if (goWith?.[1]) {
    const cleaned = cleanAreaLabel(goWith[1]);
    if (cleaned) return cleaned;
  }

  // Well-known area names that show up alone or with light confirm language.
  const preferred = raw.match(
    /\bpreferred area\s+([A-ZÀ-Ü][\wÀ-ÿ'&.\-]*(?:\s+(?:&|[A-ZÀ-Ü0-9][\wÀ-ÿ'&.\-]*)){0,4})/i,
  );
  if (preferred?.[1]) {
    const cleaned = cleanAreaLabel(preferred[1]);
    if (cleaned) return cleaned;
  }

  const known =
    raw.match(
      /\b(Malasa[nñ]a|Chamber[ií]|Chueca|Retiro|Ipanema(?:\s*&\s*Leblon)?|Leblon|Copacabana|Santa Teresa|Lapa|Laureles|El Poblado|Provenza|Downtown Aspen|Ajax(?:\s*\/\s*Aspen Mountain)?|Snowmass|West End|East Aspen|Chiado|Baixa|Pr[ií]ncipe Real)\b/i,
    )?.[1];
  if (known && (signalsNeighborhoodOrStayConfirm(raw) || /\bpreferred area\b/i.test(raw))) {
    return cleanAreaLabel(known);
  }
  return null;
}

const AREA_STOPWORDS = new Set([
  "that",
  "this",
  "it",
  "there",
  "here",
  "yeah",
  "yes",
  "ok",
  "okay",
  "sure",
  "right",
  "sounds",
  "maybe",
  "something",
  "anything",
  "nothing",
  "one",
  "the",
  "a",
  "an",
  "we",
  "you",
  "i",
  "me",
  "us",
  "them",
  "they",
  "food",
  "stay",
  "hotel",
  "trip",
  "wedding",
]);

/** True when a preferred-area label is a real place, not a pronoun or filler. */
export function isPlausiblePreferredArea(label?: string | null): boolean {
  return Boolean(cleanAreaLabel(String(label || "")));
}

function cleanAreaLabel(label: string): string | null {
  const cleaned = label
    .trim()
    .replace(/[.,!;:]+$/g, "")
    .replace(/\s+/g, " ");
  if (!cleaned) return null;
  if (AREA_STOPWORDS.has(cleaned.toLowerCase())) return null;
  const first = cleaned.split(/\s+/)[0]?.toLowerCase() || "";
  if (AREA_STOPWORDS.has(first)) return null;
  if (cleaned.length < 3) return null;
  return cleaned;
}

/**
 * Group synthesis with a real build proposal.
 * Naming the city + "trip" alone is not enough (that was auto-AHA on echoes).
 */
export function looksLikeGroupSynthesis(
  reply: string | null | undefined,
  profile: { destination?: string; destinations?: string[]; occasion?: string; purpose?: string },
): boolean {
  void profile;
  return looksLikeAhaSynthesis(reply);
}

/**
 * True when the traveler stated a stay span, not just a wedding day or month.
 * Used so extract cannot invent nights or an end date.
 */
export function userStatedTripSpan(
  messages: IntakeChatMessageLike[] = [],
): boolean {
  const blob = messages
    .filter((m) => m.role === "user" && m.content.trim())
    .map((m) => m.content)
    .join("\n");
  if (!blob.trim()) return false;
  if (/\b\d{1,2}\s*(?:nights?|days?|weeks?)\b/i.test(blob)) return true;
  if (/\b(?:long weekend|full week|about a week|a week)\b/i.test(blob)) return true;
  if (
    /\b(?:fly(?:ing)? in|arriv(?:e|ing)|leav(?:e|ing)|depart(?:ing)?|return(?:ing)?)\b/i.test(
      blob,
    )
  ) {
    return true;
  }
  if (/\b\d{1,2}\s*(?:-|to|through)\s*\d{1,2}\b/i.test(blob)) return true;
  if (
    /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b[\s\S]{0,48}\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(
      blob,
    )
  ) {
    return true;
  }
  return false;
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
  /** Voice model signaled the AHA moment this turn. */
  voiceAha?: boolean;
}): boolean {
  if (input.refiningAreas) return false;
  if (signalsExcitedExpansion(input.userText)) return false;
  // Floor: destination, rough dates, trip span, real group understanding, min turns.
  // Missing spending / schedule / goals must not block AHA.
  if (
    !hasAhaFloor(
      input.profile,
      input.userTurnCount,
      input.messages || [],
    )
  ) {
    return false;
  }
  // Card only when the voice model flagged aha (or local fallback has no voice).
  // Never auto-AHA on an echo / city+"trip" heuristic alone.
  return Boolean(input.voiceAha);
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
  if (input.forceApproval) return hasCloserEssentials(input.profile) || hasDestination(input.profile);
  const text = input.userText || "";
  const hasDest = hasDestination(input.profile);
  // An explicit "build the trip" request closes as soon as a destination exists.
  if (userSignalsExplicitBuild(text)) return hasDest;
  // A confirmation ("yes", "yes build it", "go ahead") closes once Travis offered
  // to build or move forward, tracked in state or read from the last offer.
  if (signalsBuildOfferConfirm(text) && buildOfferPending(input.profile, input.messages)) {
    return hasDest;
  }
  // Travis stated the trip without asking anything, and the user agreed.
  if (signalsBuildOfferConfirm(text) && hasDest && hasRoughDates(input.profile)) {
    const prev = previousAssistantText(input.messages);
    if (prev && !prev.includes("?")) return true;
  }
  return false;
}

/** True when Travis already offered to build / move forward and the user has not declined. */
export function buildOfferPending(
  profile: TripProfile,
  messages?: IntakeChatMessageLike[],
): boolean {
  if (previousAssistantOfferedBuild(messages)) return true;
  return Boolean(profile.buildOffered);
}

/** Assistant reply offers to build, move forward, or asks to confirm the trip. */
export function assistantOffersBuild(text?: string | null): boolean {
  const t = String(text || "");
  if (!t) return false;
  return /\b(?:want me to (?:build|move forward|go ahead|start|put (?:it|this) together)|shall i (?:build|lock|move forward|go ahead|start)|should i (?:build|move forward|go ahead|start)|do i move forward|move forward with (?:the |this |your )?(?:[\wÀ-ÿ'&.\-]+\s+){0,3}(?:trip|plan)|ready (?:for me )?to build|ready to (?:build|move forward)|build (?:my|the|this|our|your) (?:[\wÀ-ÿ'&.\-]+\s+){0,4}trip|let'?s (?:build|dive in)|lock (?:it in|the brief)|want me to put)|\bmove forward\b[^?]*\?/i.test(t);
}

/** User declined an offer to build. */
export function userDeclinesBuild(text?: string | null): boolean {
  return /^(?:no|nope|not yet|wait|hold on|keep (?:going|chatting)|not now)\b/i.test(String(text || "").trim());
}

/** Explicit request to build now: "Build my Malasana trip", "build the trip", "yes build it". */
export function userSignalsExplicitBuild(text: string): boolean {
  const t = String(text || "").trim();
  if (!t || /\btake the lead\b/i.test(t)) return false;
  if (userSignalsBuildChip(t)) return true;
  if (/^(?:(?:yes|yeah|yep|ok(?:ay)?|sure|please)[,!. ]+)?(?:just )?(?:create it|create (?:the|my|this) trip|move forward|proceed)(?: now| please)?[.!]*$/i.test(t)) return true;
  if (/\bbuild (?:my|the|this|our|your) (?:[\wÀ-ÿ'&.\-]+\s+){0,4}trip\b/i.test(t)) return true;
  // "yes build it", "ok build it", "please build the trip", "build it now"
  return /^(?:(?:yes|yeah|yep|ok(?:ay)?|sure|please)[,!. ]+)?(?:let'?s )?build (?:it|this|that|the trip|my trip|our trip)(?: now| please)?[.!]*$/i.test(t);
}

/** Short confirmations of an offer to build. Not a build request on their own. */
export function signalsBuildOfferConfirm(text: string): boolean {
  const t = String(text || "").trim();
  if (!t || /\btake the lead\b/i.test(t)) return false;
  if (userSignalsExplicitBuild(t)) return true;
  if (/^(?:(?:yes|yeah|yep|ok(?:ay)?|sure|please)[,!. ]+)?(?:just )?(?:do it|go ahead|go for it|make it|let'?s do it|let'?s go|sounds good)(?: now| please)?[.!]*$/i.test(t)) return true;
  return /^(?:(?:yes|yeah|yep|yup|ok(?:ay)?|sure|please|absolutely|definitely)[,!. ]*)+(?:(?:let'?s )?(?:go|do it|build(?: it)?|move forward|go ahead|go for it|dive in|start))?[.!]*$/i.test(t)
    || /^(?:(?:yes|yeah|yep|ok(?:ay)?|sure)[,!. ]*)?(?:let'?s (?:go|build(?: it)?|do it|dive in|move forward)|dive in|do it|go for it|go ahead|move forward|sounds good|perfect|lock it in|ship it|dale|vamos|s[ií])(?: please| now)?[.!]*$/i.test(t);
}

function previousAssistantText(messages?: IntakeChatMessageLike[]): string {
  if (!messages?.length) return "";
  let index = messages.length - 1;
  while (index >= 0 && messages[index]!.role !== "user") index -= 1;
  for (let i = index - 1; i >= 0; i -= 1) {
    const m = messages[i]!;
    if (m.role === "assistant") return String(m.content || "").trim();
  }
  return "";
}

/** True when the assistant turn right before the latest user message offered to build. */
export function previousAssistantOfferedBuild(
  messages?: IntakeChatMessageLike[],
): boolean {
  if (!messages?.length) return false;
  let index = messages.length - 1;
  while (index >= 0 && messages[index]!.role !== "user") index -= 1;
  for (let i = index - 1; i >= 0; i -= 1) {
    const m = messages[i]!;
    if (m.role !== "assistant") continue;
    return assistantOffersBuild(m.content || "");
  }
  return false;
}

/** Build / dive-in chips belong only on the AHA offer or the close. */
export function isBuildSuggestionChip(chip: string): boolean {
  return /\b(?:build|dive in)\b/i.test(String(chip || ""));
}

/** "Build my Madrid trip" / "Build my Malasaña trip" from the AHA chips. */
export function userSignalsBuildChip(text: string): boolean {
  return /\bbuild my .{1,40} trip\b/i.test(text.trim());
}

/**
 * AHA moment: synthesize THIS group's trip specifically from what the chat
 * already knows. Never a generic "good read on this crew" line.
 */
export function buildSoftProposeMessage(profile: TripProfile): string {
  const destRaw =
    profile.destination ||
    profile.destinations[0] ||
    "this trip";
  const place = String(destRaw).split(",")[0]!.trim();
  const count =
    profile.travelerMix?.travelerCount ||
    profile.attendees.travelerCount ||
    0;
  const couples =
    profile.travelerMix?.couples || profile.attendees.couples || 0;
  const occasion = String(
    profile.occasion || profile.purpose || profile.vibe || "",
  )
    .replace(/_/g, " ")
    .trim();
  const base = preferredBaseLabel(profile);
  const stay = profile.stayDynamic
    ? String(profile.stayDynamic).replace(/_/g, " ")
    : null;
  const concrete =
    profile.mustHaves[0] ||
    profile.userRecommendations[0] ||
    profile.wishList?.[0]?.title ||
    profile.activities[0] ||
    (profile.dietary?.notes ? String(profile.dietary.notes) : null) ||
    null;

  const whoBits: string[] = [];
  if (count > 0) whoBits.push(`${count}`);
  if (couples >= 1) whoBits.push(couples === 1 ? "you plus your partner" : "couples in the mix");
  else if (count >= 3) whoBits.push("friends");
  const who = whoBits.length
    ? whoBits.join(", ")
    : "this crew";

  const tripBits = [
    occasion ? `${occasion}` : null,
    base ? `based around ${base}` : null,
    stay || null,
    concrete ? concrete : null,
  ].filter(Boolean);

  const tripShape = tripBits.length
    ? tripBits.join(", ")
    : `a ${place} trip that fits how you travel`;

  const nights = profile.dates.nights;
  const span =
    nights && nights >= 2
      ? `${nights}-night`
      : profile.dates.start && profile.dates.end
        ? "dated"
        : null;
  const take = [
    base ? `I'd base you around ${base}` : `I'd keep you walkable in ${place}`,
    span ? `for a ${span} stretch` : null,
    concrete ? `with ${concrete} in the mix` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return `${take}. ${who} for ${place}${occasion ? `, ${occasion}` : ""}: ${tripShape}. Want me to build it?`;
}

const TAKE_THE_LEAD =
  /\b(you take the lead|take the lead|build my (?:[\wÀ-ÿ'&.\-]+\s+){0,4}trip|build my trip|build it|lock it in|got it,? create|create (?:my )?trip|ship it|do it|let'?s (?:go|build|do it|dive in)|dive in|perfect,? build|i think i(?:'?ve| have) (?:got )?(?:enough|a good))\b/i;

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
  const area = profile.preferredArea?.trim() || "";
  if (area && isPlausiblePreferredArea(area)) return area;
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

/**
 * Chips only at real choice moments (AHA / ready to build).
 * Mid-conversation stays chip-less unless the LLM or geo departure adds one.
 */
export function closerSuggestionChips(
  readyToBuild: boolean,
  profile?: TripProfile | null,
  opts?: { softPropose?: boolean },
): string[] {
  const dest =
    profile?.orientedCity ||
    profile?.destination ||
    profile?.destinations?.[0] ||
    "";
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

  // Open chat turns: no preset field chips (wedding / ski / budget walls).
  return [];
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
