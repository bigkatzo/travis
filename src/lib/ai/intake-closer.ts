/**
 * Hard closing state machine for Travis intake.
 * Savvy trip juice (length, departure, stay dynamic, splurge, rhythm, taste)
 * gates auto-close — never a dry form or micro-logistics loop.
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
 * Ask 2-3 of the highest-signal missing ones per turn — never a 5-bullet form.
 */
export type CoreJuiceKey =
  | "length"
  | "departure"
  | "stay_dynamic"
  | "splurge_focus"
  | "daily_rhythm"
  | "taste";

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

/** Concrete trip length (nights or start/end) — a bare month label is not enough. */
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

/** Essentials actually required to build a great trip. */
export function hasCloserEssentials(profile: TripProfile): boolean {
  return (
    hasDestination(profile) &&
    hasRoughDates(profile) &&
    hasGroupVibe(profile)
  );
}

/**
 * Enough curated juice for a tailored trip:
 * destination + nights/dates + departure (or flexible) + stay dynamic + vibe/spend.
 */
export function hasEnoughCuratedJuice(profile: TripProfile): boolean {
  return (
    hasDestination(profile) &&
    hasTripLength(profile) &&
    hasDeparture(profile) &&
    hasStayDynamic(profile) &&
    (hasSplurgeFocus(profile) || hasTasteAngle(profile))
  );
}

/** Core juice still missing from the profile (priority order). */
export function missingCoreJuice(profile: TripProfile): CoreJuiceKey[] {
  const missing: CoreJuiceKey[] = [];
  if (!hasTripLength(profile)) missing.push("length");
  if (!hasDeparture(profile)) missing.push("departure");
  if (!hasStayDynamic(profile)) missing.push("stay_dynamic");
  if (!hasSplurgeFocus(profile)) missing.push("splurge_focus");
  if (!hasDailyRhythm(profile)) missing.push("daily_rhythm");
  if (!hasTasteAngle(profile)) missing.push("taste");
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
      /\b(?:how long|how many (?:days|nights)|roughly how long|trip length|\d+\s*nights?|long weekend|full week)\b/i.test(
        assistant,
      ),
    departure:
      /\b(?:flying from|fly from|departure(?: (?:city|hub))?|same hub|different cities|where (?:is|are) (?:everyone|you|y'?all) flying|where (?:are )?you (?:all )?coming from|flexible on flights)\b/i.test(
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
  return missingCoreJuice(profile).filter((key) => !asked[key]);
}

/** Highest-signal missing juice to ask this turn (cap at 2 for short texts). */
export function prioritizeJuiceAsks(
  missing: CoreJuiceKey[],
  limit = 2,
): CoreJuiceKey[] {
  const order: CoreJuiceKey[] = [
    "length",
    "departure",
    "stay_dynamic",
    "splurge_focus",
    "daily_rhythm",
    "taste",
  ];
  return order.filter((k) => missing.includes(k)).slice(0, limit);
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

/** Sharp insider take + 2-3 highest-signal juice questions in 1-2 punchy sentences. */
export function buildCoreJuiceAskMessage(
  profile: TripProfile,
  missing: CoreJuiceKey[],
): string {
  const dest =
    profile.destination ||
    profile.destinations[0] ||
    "this trip";
  const place = String(dest).split(",")[0]!.trim();
  const base =
    profile.preferredArea ||
    profile.stayStyle ||
    null;
  const hook = destinationInsiderHook(profile);
  const opinion =
    hook ||
    (base
      ? `I'd lock ${place} around ${base}`
      : `I'd shape ${place} around a walkable home base with a clear energy arc`);

  const asks = prioritizeJuiceAsks(missing, 2);
  const parts: string[] = [];

  for (const key of asks) {
    switch (key) {
      case "length":
        parts.push("how many nights");
        break;
      case "departure":
        parts.push(
          "one hub or different cities",
        );
        break;
      case "stay_dynamic":
        parts.push(
          "shared villa vs separate boutique rooms",
        );
        break;
      case "splurge_focus":
        parts.push(
          "splurge on the stay or go big on dinners and nights out",
        );
        break;
      case "daily_rhythm":
        parts.push(
          "early mornings or late-night slow starts",
        );
        break;
      case "taste":
        parts.push(
          "sceney rooftops vs local gems",
        );
        break;
      default:
        break;
    }
  }

  if (parts.length === 0) {
    return `${opinion}. Want me to take the lead, or tweak one piece first?`;
  }
  if (parts.length === 1) {
    return `${opinion}. Quick one: ${parts[0]}?`;
  }
  return `${opinion}. Two that change the trip: ${parts[0]}, and ${parts[1]}?`;
}

export function coreJuiceSuggestionChips(
  missing: CoreJuiceKey[],
): string[] {
  const asks = prioritizeJuiceAsks(missing, 2);
  const chips: string[] = [];
  for (const key of asks) {
    switch (key) {
      case "length":
        chips.push("4 nights", "Long weekend", "About a week");
        break;
      case "departure":
        chips.push("Flying from NYC", "Different cities", "Flights flexible");
        break;
      case "stay_dynamic":
        chips.push("Shared villa with pool", "Separate boutique rooms", "Mix of both");
        break;
      case "splurge_focus":
        chips.push("Splurge on stay", "Go big on dinners", "Private boat day");
        break;
      case "daily_rhythm":
        chips.push("Late-night crew", "Early risers", "One strong anchor/day");
        break;
      case "taste":
        chips.push("Local gems over sceney", "Sceney high-energy", "Kosher needs");
        break;
      default:
        break;
    }
  }
  chips.push("You take the lead", "Build it");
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
  const known =
    raw.match(
      /\b(Ipanema(?:\s*&\s*Leblon)?|Leblon|Copacabana|Santa Teresa|Lapa|Laureles|El Poblado|Provenza|Downtown Aspen|Ajax(?:\s*\/\s*Aspen Mountain)?|Snowmass|West End|East Aspen|Chiado|Baixa|Pr[ií]ncipe Real)\b/i,
    )?.[1];
  if (known && signalsNeighborhoodOrStayConfirm(raw)) {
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
  if (!hasEnoughCuratedJuice(input.profile)) return false;
  // Give at least a couple user turns so the chat does not feel rushed.
  if (input.userTurnCount < 2) return false;
  // Soft propose once juice is in, or at the hard-cap beat.
  if (input.userTurnCount >= CLOSER_HARD_CAP_TURN) return true;
  if (signalsNeighborhoodOrStayConfirm(input.userText)) return true;
  // Juice complete after 2+ turns: offer to build (user still confirms).
  return true;
}

/**
 * Hard close rules:
 * - Lead-take / build chips / forceApproval close when essentials exist.
 * - NEVER auto-close just because juice + hard-cap or neighborhood confirm exist.
 *   Those only soft-propose so the traveler stays in control of card creation.
 * - Do NOT auto-close on Turn 1/2 just because destination+month+crew exist.
 * - Neighborhood refine turns do not close; they re-show a refined area guide first.
 * - Micro-logistics A/B loops stay banned; this is only real trip juice.
 */
export function shouldForceClose(input: {
  profile: TripProfile;
  userTurnCount: number;
  userText?: string;
  forceApproval?: boolean;
  refiningAreas?: boolean;
  messages?: IntakeChatMessageLike[];
}): boolean {
  if (input.forceApproval) return true;
  if (!hasCloserEssentials(input.profile)) return false;
  if (signalsTakeTheLead(input.userText || "")) return true;
  // User confirmation only. Soft propose handles juice-complete beats.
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
    return `I'd lock ${dest} around ${shape}. Want me to build the trip card, or tweak one piece first?`;
  }
  return `I've got enough to shape ${dest}. Want me to build the trip card, or tweak one piece first?`;
}

const TAKE_THE_LEAD =
  /\b(you take the lead|take the lead|build my trip|build it|lock it in|got it,? create|create (?:my )?trip|ship it|do it|let'?s (?:go|build|do it)|perfect,? build)\b/i;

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

/** Chosen neighborhood for chips / brief — never invent areas[0] defaults. */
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
    const third = hasOrigin ? "Adjust dates" : "Add departure city";
    return [buildChip, compareChip, third];
  }

  const oriented = Boolean(profile?.orientedCity);
  if (oriented && dest) {
    return ["You take the lead", "Build my trip", "Show other areas"];
  }
  if (profile && hasCloserEssentials(profile)) {
    return ["You take the lead", "Build my trip", "Tweak the vibe"];
  }
  if (dest) {
    return ["You take the lead", "Build my trip", "Adjust dates"];
  }
  return ["You take the lead", "Open to ideas", "Lock dates"];
}

/** Drop chips that are questions Travis would ask, or past-year date traps. */
export function isBadSuggestionChip(chip: string): boolean {
  const t = chip.trim();
  if (!t) return true;
  if (/\?$/.test(t)) return true;
  if (/^(what|where|when|how|why|which|do you|are you|can you|would you)\b/i.test(t)) {
    return true;
  }
  // Current date is Dec 2026 — never suggest 2025 (or earlier) Carnival/year chips.
  if (/\b20(0\d|1\d|2[0-5])\b/.test(t)) return true;
  if (/\bGot it\b|\bUnderstood\b/i.test(t)) return true;
  return false;
}
