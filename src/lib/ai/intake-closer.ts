/**
 * Hard closing state machine for Travis intake.
 * Destination + rough dates + group vibe are enough to close by Turn 3.
 * Origin and budget help but never block a 6-turn interrogation.
 * Zero long em dashes.
 */

import type { TripProfile } from "@/lib/ai/trip-profile";

export const CLOSER_HARD_CAP_TURN = 3;

export type IntakeChatMessageLike = {
  role: "user" | "assistant";
  content: string;
};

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
 * User confirmed a neighborhood / stay style (not just refining the map).
 * e.g. "Ipanema sounds right, keep it boutique"
 */
export function signalsNeighborhoodOrStayConfirm(text?: string | null): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  return /\b(?:sounds right|keep it|love (?:it|that)|that works|works for me|perfect|yes,? (?:that|let'?s)|solid|let'?s (?:do|go with|lock)|go with|i'?ll take|lock (?:it|that|in)|boutique|slopeside)\b/i.test(
    t,
  );
}

/**
 * Hard close rules:
 * - Lead-take / build chips always close when essentials exist.
 * - Neighborhood confirm / stay confirm closes on Turn 2+.
 * - HARD CAP at Turn 3: if essentials exist, must close.
 * - Do NOT auto-close Turn 2 just because essentials exist (wait for confirm/build).
 * - Neighborhood refine turns do not close; they re-show a refined area guide first.
 */
export function shouldForceClose(input: {
  profile: TripProfile;
  userTurnCount: number;
  userText?: string;
  forceApproval?: boolean;
  refiningAreas?: boolean;
}): boolean {
  if (input.forceApproval) return true;
  if (!hasCloserEssentials(input.profile)) return false;
  if (signalsTakeTheLead(input.userText || "")) return true;
  // Let the user refine the map before we slam the close.
  if (input.refiningAreas) return false;
  if (input.userTurnCount >= CLOSER_HARD_CAP_TURN) return true;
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

/**
 * Local-heuristic closer only (when no LLM voice reply exists).
 * Natural and honest: never force slang, never claim flights without origin,
 * never call a couple "the crew of 2".
 */
export function buildCloserMessage(profile: TripProfile): string {
  const dest =
    profile.destination ||
    profile.destinations[0] ||
    "this trip";
  const home =
    profile.stayStyle ||
    profile.orientedCity ||
    "a solid home base";
  const hasOrigin = Boolean(profile.origin || profile.origins?.[0]);
  const logistics = hasOrigin
    ? "Locking stays, flights, and the day plan now."
    : "Locking stays and the day plan now. Drop your departure city whenever and I'll add flights.";
  return `I've got the shape for ${dest}. I'll lock ${home} and sequence the days so nobody wastes half a day on bad logistics. ${logistics}`;
}

function preferredBaseLabel(profile?: TripProfile | null): string | null {
  if (!profile) return null;
  const stay = String(profile.stayStyle || "").toLowerCase();
  const dest = String(profile.destination || profile.destinations?.[0] || "");
  if (/ipanema|leblon/i.test(stay) || /ipanema/i.test(dest)) return "Ipanema";
  if (/leblon/i.test(stay)) return "Leblon";
  if (/santa teresa/i.test(stay)) return "Santa Teresa";
  if (/slopeside|ajax/i.test(stay)) return "Ajax";
  if (/el poblado|poblado/i.test(stay)) return "El Poblado";
  if (profile.orientedCity && /rio/i.test(dest)) return "Ipanema";
  if (profile.orientedCity && /aspen/i.test(dest)) return "Ajax";
  if (profile.orientedCity && /medell/i.test(dest)) return "El Poblado";
  return null;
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
    const compareChip = /rio/i.test(dest)
      ? base && /ipanema/i.test(base)
        ? "Compare Leblon instead"
        : "Compare Ipanema instead"
      : /aspen/i.test(dest)
        ? "Compare Downtown instead"
        : /medell/i.test(dest)
          ? "Compare Laureles instead"
          : "Refine the stay";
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
