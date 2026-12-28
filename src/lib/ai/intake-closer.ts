/**
 * Hard closing state machine for Travis intake.
 * Destination + rough dates + group vibe are enough to close by Turn 2/3.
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
 * Hard close rules:
 * - Once essentials exist, close by Turn 2 when possible.
 * - HARD CAP at Turn 3: if essentials exist, must close.
 * - Lead-take / build chips always close when essentials exist.
 * - Neighborhood refine turns ("closer to nightlife", "what about X?") do not close;
 *   they re-show a refined area guide first.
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
  if (input.userTurnCount >= 2) return true;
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
 * Natural and honest: never force slang, never claim flights without origin.
 */
export function buildCloserMessage(profile: TripProfile): string {
  const dest =
    profile.destination ||
    profile.destinations[0] ||
    "this trip";
  const count =
    profile.travelerMix?.travelerCount ||
    profile.attendees.travelerCount ||
    (profile.attendees.couples || 0) * 2 +
      (profile.attendees.solos || 0) +
      (profile.attendees.shared || 0) ||
    0;
  const crew =
    count > 0
      ? `the crew of ${count}`
      : "the crew";
  const home =
    profile.stayStyle ||
    profile.orientedCity ||
    "a solid home base";
  const hasOrigin = Boolean(profile.origin || profile.origins?.[0]);
  const logistics = hasOrigin
    ? "Locking stays, flights, and the day plan now."
    : "Locking stays and the day plan now. Drop your departure city whenever and I'll add flights.";
  return `Got the shape for ${crew} in ${dest}. I'll lock ${home} and sequence the days so nobody wastes half a day on bad logistics. ${logistics}`;
}

/** Contextual chips for the current closer state (not always the same 3). */
export function closerSuggestionChips(
  readyToBuild: boolean,
  profile?: TripProfile | null,
): string[] {
  if (readyToBuild) {
    return ["Build my trip", "Refine the stay", "Adjust dates"];
  }
  const dest =
    profile?.destination || profile?.destinations?.[0] || "";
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
