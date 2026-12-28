/**
 * WhatsApp zero-login → authenticated web/app account merge helpers.
 *
 * WhatsApp already provides a verified phone identifier, so chat-origin trips
 * need no signup step. When the same phone later signs into travis.run, merge
 * that WhatsApp-originated identity (trip seats, roster, preferences, votes)
 * into the authenticated account so profiles never duplicate.
 *
 * Schema readiness: `identity_links` (migration 0005). Seat merge reuses the
 * same fold rules as guest cookie claim (`claimGuestTrips` / mergeGuestSeat).
 */

import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { TravisDb, TravisTx } from "@/db";
import { schema } from "@/db";
import { normalizePhoneKey } from "@/lib/trips/guest-attribution";

export type IdentityChannel = (typeof schema.identityChannel.enumValues)[number];

export type WhatsAppIdentityLinkInput = {
  userId: string;
  /** Raw phone from WhatsApp Cloud API or user profile (any common format). */
  phone: string;
  metadata?: Record<string, unknown>;
};

export type WhatsAppSeatMergePlan = {
  /** Digits-only external id used in identity_links.external_id. */
  externalId: string;
  /** Seats matched by phone that should bind to userId. */
  claimMemberIds: string[];
  /** Seats matched by phone that collide with an existing user seat on the same trip. */
  mergeMemberIds: string[];
};

export type MergeWhatsAppIdentityResult =
  | {
      ok: true;
      externalId: string;
      linkId: string;
      claimed: Array<{ tripId: string; memberId: string }>;
      merged: Array<{ tripId: string; memberId: string }>;
    }
  | { ok: false; status: number; error: string };

/** Digits-only WhatsApp external id, or null when the phone is unusable. */
export function normalizeWhatsAppExternalId(
  phone: string | null | undefined,
): string | null {
  return normalizePhoneKey(phone);
}

/**
 * Plan which trip_members rows to claim vs fold when linking a WhatsApp phone
 * to an authenticated user. Pure: no DB writes.
 */
export function planWhatsAppSeatMerge(input: {
  externalId: string;
  userId: string;
  /** Candidate seats that match the phone (any trip). */
  phoneMatchedSeats: Array<{
    id: string;
    tripId: string;
    userId: string | null;
  }>;
  /** Existing seats already owned by userId (any trip). */
  userSeats: Array<{ id: string; tripId: string }>;
}): WhatsAppSeatMergePlan {
  const userTripIds = new Set(input.userSeats.map((s) => s.tripId));
  const claimMemberIds: string[] = [];
  const mergeMemberIds: string[] = [];

  for (const seat of input.phoneMatchedSeats) {
    // Already this user: nothing to do.
    if (seat.userId === input.userId) continue;
    if (userTripIds.has(seat.tripId)) {
      mergeMemberIds.push(seat.id);
    } else {
      claimMemberIds.push(seat.id);
    }
  }

  return {
    externalId: input.externalId,
    claimMemberIds,
    mergeMemberIds,
  };
}

/**
 * Upsert a verified WhatsApp identity_links row for the user.
 * If the phone is already linked to another user, returns a conflict.
 */
export async function upsertWhatsAppIdentityLink(
  db: TravisDb | TravisTx,
  input: WhatsAppIdentityLinkInput,
): Promise<
  | { ok: true; link: typeof schema.identityLinks.$inferSelect; created: boolean }
  | { ok: false; status: number; error: string }
> {
  const externalId = normalizeWhatsAppExternalId(input.phone);
  if (!externalId) {
    return { ok: false, status: 400, error: "Valid WhatsApp phone required" };
  }
  if (!input.userId) {
    return { ok: false, status: 401, error: "Sign in required" };
  }

  const [existing] = await db
    .select()
    .from(schema.identityLinks)
    .where(
      and(
        eq(schema.identityLinks.channel, "whatsapp"),
        eq(schema.identityLinks.externalId, externalId),
      ),
    )
    .limit(1);

  if (existing) {
    if (existing.userId !== input.userId) {
      return {
        ok: false,
        status: 409,
        error: "WhatsApp phone already linked to another account",
      };
    }
    const [updated] = await db
      .update(schema.identityLinks)
      .set({
        verifiedAt: new Date(),
        metadata: {
          ...(existing.metadata || {}),
          ...(input.metadata || {}),
        },
        updatedAt: new Date(),
      })
      .where(eq(schema.identityLinks.id, existing.id))
      .returning();
    return { ok: true, link: updated ?? existing, created: false };
  }

  const [created] = await db
    .insert(schema.identityLinks)
    .values({
      userId: input.userId,
      channel: "whatsapp",
      externalId,
      verifiedAt: new Date(),
      metadata: input.metadata || {},
    })
    .returning();

  return { ok: true, link: created!, created: true };
}

/**
 * Find trip_members whose phone_number or whatsapp_phone normalize to externalId.
 * Uses digit-stripped SQL so stored formatting variants still match.
 */
export async function findTripMembersByWhatsAppPhone(
  db: TravisDb | TravisTx,
  externalId: string,
): Promise<(typeof schema.tripMembers.$inferSelect)[]> {
  const digits = externalId.replace(/\D/g, "");
  if (digits.length < 8) return [];

  // Strip non-digits in SQL for both columns (Postgres regexp_replace).
  return db
    .select()
    .from(schema.tripMembers)
    .where(
      or(
        sql`regexp_replace(coalesce(${schema.tripMembers.whatsappPhone}, ''), '\\D', '', 'g') = ${digits}`,
        sql`regexp_replace(coalesce(${schema.tripMembers.phoneNumber}, ''), '\\D', '', 'g') = ${digits}`,
      ),
    );
}

/**
 * Link WhatsApp phone to the authenticated user and merge matching trip seats.
 * Call from sign-in / claim flows once a verified phone is available.
 *
 * Does not invent duplicate profiles: phone-matched seats either bind to userId
 * or fold into the user's existing seat on that trip (votes + ledger).
 */
export async function mergeWhatsAppIdentityIntoUser(
  db: TravisDb,
  input: WhatsAppIdentityLinkInput,
): Promise<MergeWhatsAppIdentityResult> {
  const externalId = normalizeWhatsAppExternalId(input.phone);
  if (!externalId) {
    return { ok: false, status: 400, error: "Valid WhatsApp phone required" };
  }
  if (!input.userId) {
    return { ok: false, status: 401, error: "Sign in required" };
  }

  return db.transaction(async (tx): Promise<MergeWhatsAppIdentityResult> => {
    const linkResult = await upsertWhatsAppIdentityLink(tx, {
      ...input,
      phone: externalId,
    });
    if (!linkResult.ok) {
      return {
        ok: false,
        status: linkResult.status,
        error: linkResult.error,
      };
    }

    const phoneSeats = await findTripMembersByWhatsAppPhone(tx, externalId);
    const userSeats = await tx
      .select()
      .from(schema.tripMembers)
      .where(eq(schema.tripMembers.userId, input.userId));

    const plan = planWhatsAppSeatMerge({
      externalId,
      userId: input.userId,
      phoneMatchedSeats: phoneSeats.map((s) => ({
        id: s.id,
        tripId: s.tripId,
        userId: s.userId,
      })),
      userSeats: userSeats.map((s) => ({ id: s.id, tripId: s.tripId })),
    });

    const claimed: Array<{ tripId: string; memberId: string }> = [];
    const merged: Array<{ tripId: string; memberId: string }> = [];
    const now = new Date();

    for (const memberId of plan.claimMemberIds) {
      const seat = phoneSeats.find((s) => s.id === memberId);
      const nextRole = seat?.role === "captain" ? "captain" : "member";
      const [updated] = await tx
        .update(schema.tripMembers)
        .set({
          userId: input.userId,
          claimedAt: now,
          role: nextRole,
          updatedAt: now,
        })
        .where(eq(schema.tripMembers.id, memberId))
        .returning();
      if (updated) {
        claimed.push({ tripId: updated.tripId, memberId: updated.id });
      }
    }

    for (const memberId of plan.mergeMemberIds) {
      const guestSeat = phoneSeats.find((s) => s.id === memberId);
      if (!guestSeat) continue;
      const userSeat = userSeats.find((s) => s.tripId === guestSeat.tripId);
      if (!userSeat) continue;

      // Fold phone seat into the user's existing seat (votes move + delete guest).
      const userVotes = await tx
        .select({ exploreItemId: schema.votes.exploreItemId })
        .from(schema.votes)
        .where(
          and(
            eq(schema.votes.tripId, guestSeat.tripId),
            eq(schema.votes.memberId, userSeat.id),
          ),
        );
      const taken = new Set(userVotes.map((v) => v.exploreItemId));
      const guestVotes = await tx
        .select()
        .from(schema.votes)
        .where(
          and(
            eq(schema.votes.tripId, guestSeat.tripId),
            eq(schema.votes.memberId, guestSeat.id),
          ),
        );
      const movable = guestVotes
        .filter((v) => !taken.has(v.exploreItemId))
        .map((v) => v.id);
      if (movable.length) {
        await tx
          .update(schema.votes)
          .set({ memberId: userSeat.id })
          .where(
            and(
              eq(schema.votes.tripId, guestSeat.tripId),
              inArray(schema.votes.id, movable),
            ),
          );
      }

      // Preserve phone + traveler metadata onto the kept seat when missing.
      await tx
        .update(schema.tripMembers)
        .set({
          phoneNumber: userSeat.phoneNumber || guestSeat.phoneNumber,
          whatsappPhone: userSeat.whatsappPhone || guestSeat.whatsappPhone,
          travelerType: userSeat.travelerType || guestSeat.travelerType,
          updatedAt: now,
        })
        .where(eq(schema.tripMembers.id, userSeat.id));

      await tx
        .delete(schema.tripMembers)
        .where(eq(schema.tripMembers.id, guestSeat.id));

      merged.push({ tripId: userSeat.tripId, memberId: userSeat.id });
    }

    return {
      ok: true,
      externalId,
      linkId: linkResult.link.id,
      claimed,
      merged,
    };
  });
}
