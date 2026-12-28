/**
 * Guest / member attribution model.
 *
 * Web/App: Captain maps a guest roster; invitees claim a seat (Netflix-style).
 * WhatsApp: every inbound message carries the sender phone; Travis attributes
 * individual requests (room preference, traveler type, dietary, budget notes,
 * friend recs, votes) to that guest by phoneNumber / whatsappPhone with no form.
 *
 * Zero long em dashes.
 */

import type { GuestRosterEntry, TravelerType } from "@/lib/ai/traveler-mix";

export type MemberAttributionChannel = "web" | "app" | "whatsapp";

export type MemberAttributionKey =
  | { channel: "web" | "app"; memberId: string }
  | { channel: "whatsapp"; phoneNumber: string; whatsappPhone?: string };

/** Normalize to digits-only E.164-ish key for matching. */
export function normalizePhoneKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 8) return null;
  return digits.startsWith("00") ? digits.slice(2) : digits;
}

export type AttributableMember = {
  id: string;
  displayName: string;
  travelerType?: TravelerType | null;
  phoneNumber?: string | null;
  whatsappPhone?: string | null;
  claimedAt?: Date | string | null;
  userId?: string | null;
};

/**
 * Resolve which trip member a request belongs to.
 * WhatsApp: match phone first. Web/App: require an already-claimed profile seat.
 */
export function resolveMemberAttribution(
  members: AttributableMember[],
  key: MemberAttributionKey,
): AttributableMember | null {
  if (key.channel === "whatsapp") {
    const want =
      normalizePhoneKey(key.whatsappPhone) || normalizePhoneKey(key.phoneNumber);
    if (!want) return null;
    return (
      members.find((m) => {
        const a = normalizePhoneKey(m.whatsappPhone);
        const b = normalizePhoneKey(m.phoneNumber);
        return a === want || b === want;
      }) || null
    );
  }
  return members.find((m) => m.id === key.memberId) || null;
}

/** Individual request kinds attributed to a guest profile. */
export type GuestAttributedRequestKind =
  | "room_preference"
  | "traveler_type"
  | "dietary"
  | "budget_note"
  | "friend_recommendation"
  | "vote";

export type GuestAttributedRequest = {
  kind: GuestAttributedRequestKind;
  memberId: string;
  channel: MemberAttributionChannel;
  /** Phone used for WhatsApp attribution (when channel is whatsapp). */
  phoneNumber?: string;
  payload: Record<string, unknown>;
  createdAt: string;
};

/**
 * Build open claim seats from a mapped guest roster (web/app invite picker).
 * Couples show as one seat with both names; party size 2.
 */
export function openRosterSeats(
  roster: GuestRosterEntry[],
  claimedNames: Set<string> = new Set(),
): GuestRosterEntry[] {
  return roster.filter((g) => {
    if (g.claimStatus === "claimed" || g.claimStatus === "captain") return false;
    const key = g.name.toLowerCase();
    const partner = g.partnerName?.toLowerCase();
    if (claimedNames.has(key)) return false;
    if (partner && claimedNames.has(partner)) return false;
    return true;
  });
}
