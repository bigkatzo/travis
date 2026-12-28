/**
 * Hard closing state machine for Travis intake.
 * Destination + rough dates + group vibe are enough to close by Turn 2/3.
 * Origin and budget help but never block a 6-turn interrogation.
 * Zero long em dashes.
 */

import type { TripProfile } from "@/lib/ai/trip-profile";
import { buildTripBrief } from "@/lib/ai/trip-profile";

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
      profile.destinations[0] ||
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

/** Expert closer copy when Travis takes the wheel. */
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
      ? `${count} ${/friend|boys|girls|guys|crew/i.test(String(profile.audience || profile.purpose || "")) ? "of you" : "travelers"}`
      : "the crew";
  const destLower = dest.toLowerCase();

  if (/rio|carnival|brazil|brasil/.test(destLower)) {
    return `Say less, I've got the blueprint. I'll anchor the crew in Ipanema so you're walking to beach blocos and 10 minutes from Zona Sul clubs, plus I'll slot a Santa Teresa and Lapa day so you hit it all without fighting traffic. Pulling your stays and flights now.`;
  }
  if (/lisbon|lisboa/.test(destLower)) {
    return `Say less, I've got the blueprint. I'll base ${crew} in Príncipe Real for walkable nights, keep Chiado in the mix, and sequence the hills so nobody wastes a day on bad logistics. Pulling your stays and flights now.`;
  }
  if (/madrid/.test(destLower)) {
    return `Say less, I've got the blueprint. I'll keep ${crew} walkable in Chamberí/Malasaña, skip Sol as a home base, and sequence dinners and day trips cleanly. Pulling your stays and flights now.`;
  }
  if (/tokyo/.test(destLower)) {
    return `Say less, I've got the blueprint. I'll park ${crew} in Shinjuku or Shibuya as the hub and day-trip from there so the nights stay easy. Pulling your stays and flights now.`;
  }
  if (/aspen|snowmass/.test(destLower)) {
    return `Say less, I've got the blueprint. For ${crew} in Aspen I'll prioritize lift-close lodging if powder is the point and keep apres walkable. Pulling your stays and flights now.`;
  }

  const brief = buildTripBrief(profile);
  return `Say less, I've got the blueprint. For ${brief.travelersLabel} in ${dest}, I'll lock the home base, sequence the days, and handle the logistics so you get the full run. Pulling your stays and flights now.`;
}

export function closerSuggestionChips(readyToBuild: boolean): string[] {
  if (readyToBuild) {
    return ["Build my trip", "Refine the stay", "Adjust dates"];
  }
  return ["You take the lead", "Build my trip", "Open to ideas"];
}
