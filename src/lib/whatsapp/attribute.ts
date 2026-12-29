/**
 * Attribute WhatsApp senders to trip_members by phone.
 * Uses guest-attribution + identity merge helpers. WhatsApp skips login.
 * Zero long em dashes.
 */

import { eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import {
  normalizeWhatsAppExternalId,
  upsertWhatsAppIdentityLink,
} from "@/lib/identity/whatsapp-merge";
import {
  normalizePhoneKey,
  resolveMemberAttribution,
  type AttributableMember,
} from "@/lib/trips/guest-attribution";

export type WhatsAppAttributionResult =
  | {
      ok: true;
      externalId: string;
      member: AttributableMember | null;
      /** Created a guest seat when no match existed. */
      createdMember: boolean;
    }
  | { ok: false; error: string };

/**
 * Resolve (or create) a trip member for an inbound WhatsApp phone.
 * Pure match when members are provided; DB path creates a guest seat.
 */
export function attributeWhatsAppSenderLocal(input: {
  phone: string;
  members: AttributableMember[];
}): {
  externalId: string | null;
  member: AttributableMember | null;
} {
  const externalId = normalizeWhatsAppExternalId(input.phone);
  if (!externalId) return { externalId: null, member: null };
  const member = resolveMemberAttribution(input.members, {
    channel: "whatsapp",
    phoneNumber: externalId,
    whatsappPhone: externalId,
  });
  return { externalId, member };
}

/**
 * Attribute inbound WhatsApp phone to a trip seat.
 * Creates a guest trip_members row when the phone is new on this trip.
 * Optionally upserts identity_links when userId is known for that phone.
 */
export async function attributeWhatsAppSender(input: {
  db: TravisDb;
  tripId: string;
  phone: string;
  profileName?: string | null;
}): Promise<WhatsAppAttributionResult> {
  const externalId = normalizeWhatsAppExternalId(input.phone);
  if (!externalId) {
    return { ok: false, error: "invalid-phone" };
  }

  const members = await input.db
    .select()
    .from(schema.tripMembers)
    .where(eq(schema.tripMembers.tripId, input.tripId));

  const attributable: AttributableMember[] = members.map((m) => ({
    id: m.id,
    displayName: m.displayName,
    travelerType: m.travelerType,
    phoneNumber: m.phoneNumber,
    whatsappPhone: m.whatsappPhone,
    claimedAt: m.claimedAt,
    userId: m.userId,
  }));

  const local = attributeWhatsAppSenderLocal({
    phone: externalId,
    members: attributable,
  });

  if (local.member) {
    // Refresh phone columns if missing.
    const seat = members.find((m) => m.id === local.member!.id);
    if (seat && (!seat.whatsappPhone || !seat.phoneNumber)) {
      await input.db
        .update(schema.tripMembers)
        .set({
          phoneNumber: seat.phoneNumber || externalId,
          whatsappPhone: seat.whatsappPhone || externalId,
          updatedAt: new Date(),
        })
        .where(eq(schema.tripMembers.id, seat.id));
    }
    if (seat?.userId) {
      await upsertWhatsAppIdentityLink(input.db, {
        userId: seat.userId,
        phone: externalId,
        metadata: { source: "whatsapp_inbound" },
      }).catch(() => null);
    }
    return {
      ok: true,
      externalId,
      member: local.member,
      createdMember: false,
    };
  }

  const displayName =
    (input.profileName || "").trim().slice(0, 80) ||
    `Guest ${externalId.slice(-4)}`;

  const [created] = await input.db
    .insert(schema.tripMembers)
    .values({
      tripId: input.tripId,
      displayName,
      role: "guest",
      phoneNumber: externalId,
      whatsappPhone: externalId,
      partySize: 1,
    })
    .returning();

  return {
    ok: true,
    externalId,
    member: created
      ? {
          id: created.id,
          displayName: created.displayName,
          travelerType: created.travelerType,
          phoneNumber: created.phoneNumber,
          whatsappPhone: created.whatsappPhone,
          claimedAt: created.claimedAt,
          userId: created.userId,
        }
      : null,
    createdMember: true,
  };
}

export { normalizePhoneKey, normalizeWhatsAppExternalId };
