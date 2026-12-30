/**
 * Guest join and account claim logic for multiplayer trips.
 */
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { TravisDb, TravisTx } from "@/db";
import { schema } from "@/db";
import {
  guestTokenMatches,
  resolveGuestIdentity,
  verifyGuestIdentity,
  verifyGuestSession,
} from "@/lib/guest-session";
import { findTripMembership, isUuid, resolveTripBySlugOrId } from "@/lib/trips/access";
import { ensureGuestOwnerUser } from "@/lib/trips/persist";
import { isUniqueViolation } from "@/lib/webhooks/verify";
import { isPlaceholderGuestName, type GuestRosterEntry } from "@/lib/ai/traveler-mix";

type Trip = typeof schema.trips.$inferSelect;
type Member = typeof schema.tripMembers.$inferSelect;
type ClaimedRole = "captain" | "member";

export const DISPLAY_NAME_MAX = 48;

export function normalizeDisplayName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, DISPLAY_NAME_MAX);
}

function claimedRole(role: string): ClaimedRole {
  return role === "captain" ? "captain" : "member";
}

export type JoinTripResult =
  | {
      ok: true;
      trip: Trip;
      member: Member;
      alreadyJoined: boolean;
      cookieValue: string | null;
    }
  | { ok: false; status: number; error: string };

/**
 * Join a trip with a display name (no sign-in wall).
 * Signed-in users join as themselves; guests reuse or mint a travis_guest identity.
 */
export async function joinTripBySlug(
  db: TravisDb,
  input: {
    slug: string;
    displayName: string;
    userId?: string | null;
    rawGuestCookie?: string | null;
    /** Claim a pre-mapped roster seat (Netflix-style profile picker). */
    memberId?: string | null;
  },
): Promise<JoinTripResult> {
  const displayName = normalizeDisplayName(input.displayName);
  if (!displayName && !input.memberId) {
    return { ok: false, status: 400, error: "displayName is required" };
  }

  const trip = await resolveTripBySlugOrId(db, input.slug);
  if (!trip) return { ok: false, status: 404, error: "Trip not found" };

  const userId = input.userId || null;
  const existingGuest = verifyGuestIdentity(input.rawGuestCookie);

  if ((trip.metadata as Record<string, unknown> | null)?.crewProfiles === true) {
    try {
      return await db.transaction(async (tx): Promise<JoinTripResult> => {
        const [locked] = await tx.select().from(schema.trips)
          .where(eq(schema.trips.id, trip.id)).for("update");
        if (!locked) return { ok: false, status: 404, error: "Trip not found" };
        const meta = { ...((locked.metadata || {}) as Record<string, unknown>) };
        const roster = Array.isArray(meta.guestRoster) ? meta.guestRoster as GuestRosterEntry[] : [];

        for (const id of [userId, existingGuest?.guestId]) {
          if (!id) continue;
          const existing = await findTripMembership(tx, trip.id, id);
          if (existing) return { ok: true, trip: locked, member: existing, alreadyJoined: true, cookieValue: null };
        }
        const legacy = verifyGuestSession(input.rawGuestCookie);
        if (!userId && legacy && legacy.tripId === trip.id && isUuid(legacy.memberId)) {
          const [seat] = await tx.select().from(schema.tripMembers)
            .where(and(eq(schema.tripMembers.tripId, trip.id), eq(schema.tripMembers.id, legacy.memberId))).limit(1);
          if (seat && !seat.userId && guestTokenMatches(legacy.token, seat.guestTokenHash)) {
            return { ok: true, trip: locked, member: seat, alreadyJoined: true, cookieValue: null };
          }
        }

        const members = await tx.select().from(schema.tripMembers)
          .where(eq(schema.tripMembers.tripId, trip.id));
        const open = members.filter((m) => m.role === "guest" && !m.userId && !m.claimedAt);
        let seat: Member | undefined;
        if (input.memberId) {
          const requested = members.find((m) => m.id === input.memberId);
          if (!requested || requested.role === "captain") {
            return { ok: false, status: 404, error: "Roster seat not found" };
          }
          if (!open.includes(requested)) {
            return { ok: false, status: 409, error: "That profile is already claimed" };
          }
          seat = requested;
        } else {
          // "I'm someone else": match the entered name, then use an unnamed profile if one remains.
          const key = displayName.toLocaleLowerCase();
          seat = open.find((m) => {
            const g = roster.find((r) => r.memberId === m.id);
            return !g?.placeholder && m.displayName.trim().toLocaleLowerCase() === key;
          }) || open.find((m) => roster.some((r) => r.memberId === m.id && r.placeholder));
        }

        const entry = seat ? roster.find((r) => r.memberId === seat!.id) : undefined;
        const placeholder = Boolean(entry?.placeholder || (seat && isPlaceholderGuestName(seat.displayName)));
        let chosenName = displayName;
        if (seat && entry && !placeholder) chosenName = seat.displayName;
        else if (seat && !chosenName) chosenName = seat.displayName;
        if (placeholder && input.memberId && (!displayName || isPlaceholderGuestName(displayName))) {
          return { ok: false, status: 400, error: "Enter your name to continue" };
        }

        const guest = userId ? null : resolveGuestIdentity(input.rawGuestCookie, chosenName);
        const actorId = userId ?? guest!.identity.guestId;
        const cookieValue = guest?.cookieValue ?? null;
        if (guest) await ensureGuestOwnerUser(tx, actorId, chosenName);

        let member: Member | undefined;
        if (seat) {
          [member] = await tx.update(schema.tripMembers)
            .set({ userId: actorId, displayName: chosenName, claimedAt: new Date(), role: "member" })
            .where(and(
              eq(schema.tripMembers.id, seat.id),
              eq(schema.tripMembers.tripId, trip.id),
              isNull(schema.tripMembers.userId),
              isNull(schema.tripMembers.claimedAt),
            ))
            .returning();
          if (!member) throw new Error("That profile is already claimed");
        } else {
          [member] = await tx.insert(schema.tripMembers).values({
            tripId: trip.id,
            userId: actorId,
            displayName: chosenName,
            role: "member",
            partySize: 1,
            claimedAt: new Date(),
          }).returning();
        }
        if (!member) throw new Error("Could not join this trip");
        const joined = member;
        if (seat) {
          meta.guestRoster = roster.map((g) => {
            if (g.memberId !== seat!.id) return g;
            const next: GuestRosterEntry = { ...g, claimStatus: "claimed" };
            if (placeholder) {
              next.name = joined.displayName;
              delete next.placeholder;
              delete next.shortLabel;
            }
            return next;
          });
          await tx.update(schema.trips).set({ metadata: meta }).where(eq(schema.trips.id, trip.id));
        }
        return { ok: true, trip: { ...locked, metadata: meta }, member: joined, alreadyJoined: false, cookieValue };
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const id = userId || existingGuest?.guestId;
      const existing = id ? await findTripMembership(db, trip.id, id) : null;
      if (existing) return { ok: true, trip, member: existing, alreadyJoined: true, cookieValue: null };
      return { ok: false, status: 409, error: "Already a member of this trip" };
    }
  }

  // Claim an open roster seat by id (Captain-mapped guest).
  if (input.memberId && isUuid(input.memberId)) {
    const [seat] = await db
      .select()
      .from(schema.tripMembers)
      .where(
        and(
          eq(schema.tripMembers.tripId, trip.id),
          eq(schema.tripMembers.id, input.memberId),
        ),
      )
      .limit(1);
    if (!seat) return { ok: false, status: 404, error: "Roster seat not found" };
    if (seat.userId && seat.claimedAt) {
      if (userId && seat.userId === userId) {
        return { ok: true, trip, member: seat, alreadyJoined: true, cookieValue: null };
      }
      return { ok: false, status: 409, error: "That profile is already claimed" };
    }

    const guest = userId ? null : resolveGuestIdentity(input.rawGuestCookie, displayName || seat.displayName);
    const actorId = userId ?? guest!.identity.guestId;
    const cookieValue = guest?.cookieValue ?? null;

    return db.transaction(async (tx): Promise<JoinTripResult> => {
      if (guest) await ensureGuestOwnerUser(tx, actorId, displayName || seat.displayName);
      const [updated] = await tx
        .update(schema.tripMembers)
        .set({
          userId: actorId,
          displayName: displayName || seat.displayName,
          claimedAt: new Date(),
          role: seat.role === "captain" ? "captain" : "member",
        })
        .where(eq(schema.tripMembers.id, seat.id))
        .returning();

      // Mark roster entry claimed in metadata when present.
      const meta = { ...((trip.metadata || {}) as Record<string, unknown>) };
      if (Array.isArray(meta.guestRoster)) {
        meta.guestRoster = (meta.guestRoster as Array<Record<string, unknown>>).map(
          (g) =>
            g.memberId === seat.id ||
            String(g.name || "").toLowerCase() ===
              seat.displayName.toLowerCase().split("&")[0]!.trim()
              ? { ...g, claimStatus: "claimed", memberId: seat.id }
              : g,
        );
        await tx
          .update(schema.trips)
          .set({ metadata: meta })
          .where(eq(schema.trips.id, trip.id));
      }

      return {
        ok: true,
        trip: { ...trip, metadata: meta },
        member: updated!,
        alreadyJoined: false,
        cookieValue,
      };
    });
  }

  if (userId) {
    const existing = await findTripMembership(db, trip.id, userId);
    if (existing) {
      return { ok: true, trip, member: existing, alreadyJoined: true, cookieValue: null };
    }
    if (existingGuest) {
      const guestSeat = await findTripMembership(db, trip.id, existingGuest.guestId);
      if (guestSeat) {
        return { ok: true, trip, member: guestSeat, alreadyJoined: true, cookieValue: null };
      }
    }
  }

  const legacy = verifyGuestSession(input.rawGuestCookie);
  if (!userId && legacy && legacy.tripId === trip.id && isUuid(legacy.memberId)) {
    const [seat] = await db
      .select()
      .from(schema.tripMembers)
      .where(and(eq(schema.tripMembers.tripId, trip.id), eq(schema.tripMembers.id, legacy.memberId)))
      .limit(1);
    if (seat && !seat.userId && guestTokenMatches(legacy.token, seat.guestTokenHash)) {
      return { ok: true, trip, member: seat, alreadyJoined: true, cookieValue: null };
    }
  }

  const guest = userId ? null : resolveGuestIdentity(input.rawGuestCookie, displayName);
  const actorId = userId ?? guest!.identity.guestId;
  const cookieValue = guest?.cookieValue ?? null;

  try {
    return await db.transaction(async (tx): Promise<JoinTripResult> => {
      if (guest) await ensureGuestOwnerUser(tx, actorId, displayName);

      const existing = await findTripMembership(tx, trip.id, actorId);
      if (existing) {
        return { ok: true, trip, member: existing, alreadyJoined: true, cookieValue };
      }

      const [member] = await tx
        .insert(schema.tripMembers)
        .values({
          tripId: trip.id,
          userId: actorId,
          displayName,
          role: "member",
          partySize: 1,
          claimedAt: userId ? new Date() : null,
        })
        .returning();

      return { ok: true, trip, member, alreadyJoined: false, cookieValue };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await findTripMembership(db, trip.id, actorId);
    if (!existing) return { ok: false, status: 409, error: "Already a member of this trip" };
    return { ok: true, trip, member: existing, alreadyJoined: true, cookieValue };
  }
}

export type ClaimTripsResult =
  | {
      ok: true;
      claimed: Array<{ tripId: string; memberId: string; role: ClaimedRole }>;
      merged: Array<{ tripId: string; memberId: string; role: ClaimedRole }>;
      clearGuestCookie: boolean;
    }
  | { ok: false; status: number; error: string };

/** Fold a duplicate guest seat into the user's existing seat on the same trip. */
async function mergeGuestSeat(tx: TravisTx, guestSeat: Member, userSeat: Member): Promise<Member> {
  const tripId = guestSeat.tripId;
  const userVotes = await tx
    .select({ exploreItemId: schema.votes.exploreItemId })
    .from(schema.votes)
    .where(and(eq(schema.votes.tripId, tripId), eq(schema.votes.memberId, userSeat.id)));
  const taken = new Set(userVotes.map((v) => v.exploreItemId));

  const guestVotes = await tx
    .select()
    .from(schema.votes)
    .where(and(eq(schema.votes.tripId, tripId), eq(schema.votes.memberId, guestSeat.id)));
  const movable = guestVotes.filter((v) => !taken.has(v.exploreItemId)).map((v) => v.id);
  if (movable.length) {
    await tx
      .update(schema.votes)
      .set({ memberId: userSeat.id })
      .where(and(eq(schema.votes.tripId, tripId), inArray(schema.votes.id, movable)));
  }

  const entries = await tx
    .select()
    .from(schema.ledgerEntries)
    .where(eq(schema.ledgerEntries.tripId, tripId));
  for (const entry of entries) {
    const splits = entry.splitsJson || [];
    const touches =
      entry.payerMemberId === guestSeat.id || splits.some((s) => s.memberId === guestSeat.id);
    if (!touches) continue;
    const byMember = new Map<string, number>();
    for (const split of splits) {
      const id = split.memberId === guestSeat.id ? userSeat.id : split.memberId;
      byMember.set(id, (byMember.get(id) ?? 0) + split.amountCents);
    }
    await tx
      .update(schema.ledgerEntries)
      .set({
        payerMemberId: entry.payerMemberId === guestSeat.id ? userSeat.id : entry.payerMemberId,
        splitsJson: [...byMember].map(([memberId, amountCents]) => ({ memberId, amountCents })),
      })
      .where(eq(schema.ledgerEntries.id, entry.id));
  }

  await tx.delete(schema.tripMembers).where(eq(schema.tripMembers.id, guestSeat.id));

  const role: ClaimedRole =
    guestSeat.role === "captain" || userSeat.role === "captain" ? "captain" : "member";
  const [updated] = await tx
    .update(schema.tripMembers)
    .set({ role, updatedAt: new Date() })
    .where(eq(schema.tripMembers.id, userSeat.id))
    .returning();
  return updated ?? { ...userSeat, role };
}

/**
 * Migrate trip_members bound to the current travis_guest cookie onto a real userId.
 * Handles identity cookies (userId = guestId) and legacy trip-join cookies.
 */
export async function claimGuestTrips(
  db: TravisDb,
  input: { userId: string; rawGuestCookie: string | null },
): Promise<ClaimTripsResult> {
  const userId = input.userId;
  if (!userId) return { ok: false, status: 401, error: "Sign in required" };

  const identity = verifyGuestIdentity(input.rawGuestCookie);
  const legacy = verifyGuestSession(input.rawGuestCookie);
  if (!identity && !legacy) {
    return { ok: true, claimed: [], merged: [], clearGuestCookie: false };
  }

  return db.transaction(async (tx): Promise<ClaimTripsResult> => {
    const claimed: Array<{ tripId: string; memberId: string; role: ClaimedRole }> = [];
    const merged: Array<{ tripId: string; memberId: string; role: ClaimedRole }> = [];

    let seats: Member[] = [];
    if (identity) {
      if (identity.guestId !== userId) {
        seats = await tx
          .select()
          .from(schema.tripMembers)
          .where(eq(schema.tripMembers.userId, identity.guestId))
          .for("update");
      }
    } else if (legacy && isUuid(legacy.tripId) && isUuid(legacy.memberId)) {
      const [seat] = await tx
        .select()
        .from(schema.tripMembers)
        .where(
          and(
            eq(schema.tripMembers.tripId, legacy.tripId),
            eq(schema.tripMembers.id, legacy.memberId),
          ),
        )
        .for("update");
      if (seat && !seat.userId && guestTokenMatches(legacy.token, seat.guestTokenHash)) {
        seats = [seat];
      }
    }

    for (const seat of seats) {
      const [existing] = await tx
        .select()
        .from(schema.tripMembers)
        .where(and(eq(schema.tripMembers.tripId, seat.tripId), eq(schema.tripMembers.userId, userId)))
        .limit(1);
      if (existing) {
        const kept = await mergeGuestSeat(tx, seat, existing);
        merged.push({ tripId: kept.tripId, memberId: kept.id, role: claimedRole(kept.role) });
        continue;
      }

      const now = new Date();
      const role = claimedRole(seat.role);
      const [updated] = await tx
        .update(schema.tripMembers)
        .set({ userId, role, claimedAt: now, guestTokenHash: null, updatedAt: now })
        .where(
          and(
            eq(schema.tripMembers.id, seat.id),
            identity
              ? eq(schema.tripMembers.userId, identity.guestId)
              : isNull(schema.tripMembers.userId),
          ),
        )
        .returning();
      if (updated) claimed.push({ tripId: updated.tripId, memberId: updated.id, role });
    }

    if (identity && identity.guestId !== userId) {
      await tx
        .update(schema.trips)
        .set({ ownerUserId: userId, updatedAt: new Date() })
        .where(eq(schema.trips.ownerUserId, identity.guestId));
    }

    return { ok: true, claimed, merged, clearGuestCookie: true };
  });
}
