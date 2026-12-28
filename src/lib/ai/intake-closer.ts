/**
 * Hard closing state machine for Travis intake.
 * Destination + rough dates + group vibe are enough to close by Turn 3.
 * Before Turn 3, still gather core trip juice (length, departure, budget/vibe)
 * in one warm friend-style beat — never a dry form or micro-logistics loop.
 * Zero long em dashes.
 */

import type { TripProfile } from "@/lib/ai/trip-profile";

export const CLOSER_HARD_CAP_TURN = 3;

export type IntakeChatMessageLike = {
  role: "user" | "assistant";
  content: string;
};

export type CoreJuiceKey = "length" | "departure" | "budget_vibe";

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
  return Boolean(profile.origin || profile.origins?.[0]);
}

export function hasBudgetOrVibe(profile: TripProfile): boolean {
  return Boolean(
    profile.budget?.tier ||
      profile.budget?.perPerson ||
      profile.budget?.total ||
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

/** Core juice still missing from the profile. */
export function missingCoreJuice(profile: TripProfile): CoreJuiceKey[] {
  const missing: CoreJuiceKey[] = [];
  if (!hasTripLength(profile)) missing.push("length");
  if (!hasDeparture(profile)) missing.push("departure");
  if (!hasBudgetOrVibe(profile)) missing.push("budget_vibe");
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
      /\b(?:how long|how many (?:days|nights)|roughly how long|trip length|\d+\s*nights?)\b/i.test(
        assistant,
      ),
    departure:
      /\b(?:flying from|fly from|departure(?: city)?|where (?:is|are) (?:everyone|you|y'?all) flying|where (?:are )?you (?:all )?coming from)\b/i.test(
        assistant,
      ),
    budget_vibe:
      /\b(?:budget|spend comfort|smart spend|splurge|what pace|stay vibe|boutique|villa|hostel|livelier nights|food-forward)\b/i.test(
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

/** One punchy friend-style beat for missing core juice (never a dry form). */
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
  const opinion = base
    ? `I'd lock ${place} around ${base}`
    : `I'd shape ${place} around a walkable home base`;

  const needsLength = missing.includes("length");
  const needsDeparture = missing.includes("departure");
  const needsBudget = missing.includes("budget_vibe");

  if (needsLength && needsDeparture && needsBudget) {
    return `${opinion}. How many nights, where is everyone flying from, and are we keeping the stay smart, balanced, or a little splurge?`;
  }
  if (needsLength && needsDeparture) {
    return `${opinion}. How many nights are we talking, and where is everyone flying from?`;
  }
  if (needsLength && needsBudget) {
    return `${opinion}. How many nights, and what stay vibe feels right: smart spend, balanced, or a little splurge?`;
  }
  if (needsDeparture && needsBudget) {
    return `${opinion}. Where is everyone flying from, and what budget comfort feels right?`;
  }
  if (needsLength) {
    return `${opinion}. How long are we staying: long weekend, 4 nights, or a full week?`;
  }
  if (needsDeparture) {
    return `${opinion}. Where is everyone flying from so I can line up the right arrivals?`;
  }
  return `${opinion}. What budget or stay vibe feels right: smart spend, balanced, or a little splurge?`;
}

export function coreJuiceSuggestionChips(
  missing: CoreJuiceKey[],
): string[] {
  const chips: string[] = [];
  if (missing.includes("length")) {
    chips.push("4 nights", "Long weekend", "About a week");
  }
  if (missing.includes("departure")) {
    chips.push("Flying from NYC", "Flying from London", "Add departure city");
  }
  if (missing.includes("budget_vibe")) {
    chips.push("Balanced spend", "Keep it boutique", "Smart budget");
  }
  chips.push("You take the lead", "Build it");
  const seen = new Set<string>();
  return chips.filter((c) => {
    const key = c.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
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
 * Hard close rules:
 * - Lead-take / build chips always close when essentials exist.
 * - Neighborhood confirm / stay confirm closes on Turn 2+ only after core juice
 *   (length / departure) has been asked at least once — unless user says build it.
 * - HARD CAP at Turn 3: if essentials exist, must close.
 * - Do NOT auto-close Turn 1/2 just because essentials exist (wait for confirm/build).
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
  // Let the user refine the map before we slam the close.
  if (input.refiningAreas) return false;
  if (input.userTurnCount >= CLOSER_HARD_CAP_TURN) return true;

  const unasked = unaskedMissingCoreJuice(
    input.profile,
    input.messages || [],
  );
  // Turn 1/2: never close if length or departure have not even been asked once.
  const blockingJuice = unasked.filter(
    (k) => k === "length" || k === "departure",
  );
  if (
    input.userTurnCount < CLOSER_HARD_CAP_TURN &&
    blockingJuice.length > 0
  ) {
    return false;
  }

  if (
    input.userTurnCount >= 2 &&
    signalsNeighborhoodOrStayConfirm(input.userText)
  ) {
    return true;
  }
  return false;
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
  const shapeBits = [
    `Base in ${base}`,
    anchor ? `anchor around ${anchor}` : null,
    vibe ? `${String(vibe).replace(/_/g, " ")} energy` : null,
    budget ? budget : null,
  ].filter(Boolean);
  const shape = shapeBits.join(", ");
  const hasOrigin = Boolean(profile.origin || profile.origins?.[0]);
  const logistics = hasOrigin
    ? "Locking stays, flights, and the day plan now."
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
): string[] {
  const dest =
    profile?.destination || profile?.destinations?.[0] || "";
  const base = preferredBaseLabel(profile);
  const hasOrigin = Boolean(profile?.origin || profile?.origins?.[0]);

  if (readyToBuild) {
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
