/**
 * Guest join + account claim logic for Wave 2 multiplayer.
 */
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { TravisDb, TravisTx } from "@/db";
import { schema } from "@/db";
import {
  createGuestToken,
  hashGuestToken,
  resolveGuestIdentity,
  signGuestIdentity,
  signGuestSession,
  verifyGuestIdentity,
  verifyGuestSession,
  guestTokenMatches,
} from "@/lib/guest-session";
import { resolveTripBySlugOrId, findTripMembership, isUuid } from "@/lib/trips/access";
import { planGuestClaimMigrations } from "@/lib/trips/membership";
import { ensureGuestOwnerUser } from "@/lib/trips/persist";

export type JoinTripResult =
  | {
      ok: true;
      trip: typeof schema.trips.$inferSelect;
      member: typeof schema.tripMembers.$inferSelect;
      alreadyJoined: boolean;
      cookieValue: string | null;
      cookieKind: "identity" | "trip_join" | null;
    }
  | { ok: false; status: number; error: string };

function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/**
 * Join a trip with a display name (no sign-in wall).
 * Prefer Better Auth user when present; otherwise mint/reuse travis_guest identity.
 */
export async function joinTripBySlug(
  db: TravisDb,
  input: {
    slug: string;
    displayName: string;
    userId?: string | null;
    userDisplayName?: string | null;
    rawGuestCookie?: string | null;
  },
): Promise<JoinTripResult> {
  const displayName = input.displayName.trim();
  if (!displayName) {
    return { ok: false, status: 400, error: "displayName is required" };
  }

  const trip = await resolveTripBySlugOrId(db, input.slug);
  if (!trip) return { ok: false, status: 404, error: "Trip not found" };

  try {
    return await db.transaction(async (tx): Promise<JoinTripResult> => {
      if (input.userId) {
        const existing = await findTripMembership(tx, trip.id, input.userId);
        if (existing) {
          return {
            ok: true,
            trip,
            member: existing,
            alreadyJoined: true,
            cookieValue: null,
            cookieKind: null,
          };
        }
        const [member] = await tx
          .insert(schema.tripMembers)
          .values({
            tripId: trip.id,
            userId: input.userId,
            displayName,
            role: "member",
            partySize: 1,
            claimedAt: new Date(),
          })
          .returning();
        return {
          ok: true,
          trip,
          member,
          alreadyJoined: false,
          cookieValue: null,
          cookieKind: null,
        };
      }

      const resolved = resolveGuestIdentity(input.rawGuestCookie, displayName);
      await ensureGuestOwnerUser(tx, resolved.identity.guestId, displayName);

      const existing = await findTripMembership(tx, trip.id, resolved.identity.guestId);
      if (existing) {
        let member = existing;
        if (existing.displayName !== displayName) {
          const [updated] = await tx
            .update(schema.tripMembers)
            .set({ displayName, updatedAt: new Date() })
            .where(eq(schema.tripMembers.id, existing.id))
            .returning();
          member = updated ?? existing;
        }
        return {
          ok: true,
          trip,
          member,
          alreadyJoined: true,
          cookieValue: resolved.cookieValue,
          cookieKind: "identity",
        };
      }

      const [member] = await tx
        .insert(schema.tripMembers)
        .values({
          tripId: trip.id,
          userId: resolved.identity.guestId,
          displayName,
          role: "member",
          partySize: 1,
          claimedAt: null,
        })
        .returning();

      return {
        ok: true,
        trip,
        member,
        alreadyJoined: false,
        cookieValue: resolved.cookieValue,
        cookieKind: "identity",
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      // Race: membership already exists for this actor.
      const actorId = input.userId || verifyGuestIdentity(input.rawGuestCookie)?.guestId;
      if (actorId) {
        const existing = await findTripMembership(db, trip.id, actorId);
        if (existing) {
          return {
            ok: true,
            trip,
            member: existing,
            alreadyJoined: true,
            cookieValue: null,
            cookieKind: null,
          };
        }
      }
      return { ok: false, status: 409, error: "Already a member of this trip" };
    }
    throw error;
  }
}

export type ClaimTripsResult =
  | {
      ok: true;
      claimed: Array<{
        tripId: string;
        memberId: string;
        role: "captain" | "member";
      }>;
      skipped: Array<{ tripId: string; memberId: string; reason: string }>;
      clearGuestCookie: boolean;
    }
  | { ok: false; status: number; error: string };

/**
 * Migrate trip_members bound to the current travis_guest cookie onto a real userId.
 * Handles Wave 1 identity cookies (userId = guestId) and trip-join cookies.
 */
export async function claimGuestTrips(
  db: TravisDb,
  input: { userId: string; rawGuestCookie: string | null },
): Promise<ClaimTripsResult> {
  const userId = input.userId;
  if (!userId) return { ok: false, status: 401, error: "Sign in required" };

  const identity = verifyGuestIdentity(input.rawGuestCookie);
  const tripJoin = verifyGuestSession(input.rawGuestCookie);

  if (!identity && !tripJoin) {
    return {
      ok: true,
      claimed: [],
      skipped: [],
      clearGuestCookie: false,
    };
  }

  return db.transaction(async (tx): Promise<ClaimTripsResult> => {
    const claimed: Array<{
      tripId: string;
      memberId: string;
      role: "captain" | "member";
    }> = [];
    const skipped: Array<{ tripId: string; memberId: string; reason: string }> = [];

    if (identity) {
      const guestMembers = await tx
        .select()
        .from(schema.tripMembers)
        .where(eq(schema.tripMembers.userId, identity.guestId));

      if (guestMembers.length) {
        const tripIds = [...new Set(guestMembers.map((m) => m.tripId))];
        const existingUserRows = await tx
          .select()
          .from(schema.tripMembers)
          .where(
            and(
              inArray(schema.tripMembers.tripId, tripIds),
              eq(schema.tripMembers.userId, userId),
            ),
          );
        const existingByTrip = new Map(existingUserRows.map((m) => [m.tripId, m.id]));
        const plan = planGuestClaimMigrations(guestMembers, existingByTrip, userId);

        for (const step of plan) {
          if (step.skip) {
            skipped.push({
              tripId: step.tripId,
              memberId: step.memberId,
              reason: "already_member",
            });
            continue;
          }
          const now = new Date();
          const [updated] = await tx
            .update(schema.tripMembers)
            .set({
              userId,
              role: step.nextRole,
              claimedAt: now,
              guestTokenHash: null,
              updatedAt: now,
            })
            .where(
              and(
                eq(schema.tripMembers.id, step.memberId),
                eq(schema.tripMembers.userId, identity.guestId),
              ),
            )
            .returning();
          if (updated) {
            claimed.push({
              tripId: updated.tripId,
              memberId: updated.id,
              role: step.nextRole,
            });
          }
        }

        // Also migrate trip ownership from shadow guest user when applicable.
        await tx
          .update(schema.trips)
          .set({ ownerUserId: userId, updatedAt: new Date() })
          .where(eq(schema.trips.ownerUserId, identity.guestId));
      }
    }

    if (tripJoin && isUuid(tripJoin.tripId) && isUuid(tripJoin.memberId)) {
      const [member] = await tx
        .select()
        .from(schema.tripMembers)
        .where(
          and(
            eq(schema.tripMembers.tripId, tripJoin.tripId),
            eq(schema.tripMembers.id, tripJoin.memberId),
          ),
        )
        .for("update");

      if (!member) {
        skipped.push({
          tripId: tripJoin.tripId,
          memberId: tripJoin.memberId,
          reason: "member_not_found",
        });
      } else if (member.userId === userId) {
        skipped.push({
          tripId: member.tripId,
          memberId: member.id,
          reason: "already_claimed",
        });
      } else if (member.userId) {
        skipped.push({
          tripId: member.tripId,
          memberId: member.id,
          reason: "claimed_by_other",
        });
      } else if (!guestTokenMatches(tripJoin.token, member.guestTokenHash)) {
        skipped.push({
          tripId: member.tripId,
          memberId: member.id,
          reason: "invalid_guest_session",
        });
      } else {
        const [existing] = await tx
          .select({ id: schema.tripMembers.id })
          .from(schema.tripMembers)
          .where(
            and(
              eq(schema.tripMembers.tripId, member.tripId),
              eq(schema.tripMembers.userId, userId),
            ),
          )
          .limit(1);
        if (existing) {
          skipped.push({
            tripId: member.tripId,
            memberId: member.id,
            reason: "already_member",
          });
        } else {
          const now = new Date();
          const nextRole: "captain" | "member" =
            member.role === "captain" ? "captain" : "member";
          const [updated] = await tx
            .update(schema.tripMembers)
            .set({
              userId,
              role: nextRole,
              claimedAt: now,
              guestTokenHash: null,
              updatedAt: now,
            })
            .where(and(eq(schema.tripMembers.id, member.id), isNull(schema.tripMembers.userId)))
            .returning();
          if (updated) {
            claimed.push({
              tripId: updated.tripId,
              memberId: updated.id,
              role: nextRole,
            });
          }
        }
      }
    }

    return {
      ok: true,
      claimed,
      skipped,
      clearGuestCookie: Boolean(identity || tripJoin),
    };
  });
}

/** Test helper: build a trip-join cookie value after a guest member insert. */
export function mintTripJoinCookie(input: {
  tripId: string;
  memberId: string;
  token?: string;
}): { token: string; cookieValue: string; tokenHash: string } {
  const token = input.token || createGuestToken();
  return {
    token,
    tokenHash: hashGuestToken(token),
    cookieValue: signGuestSession({
      tripId: input.tripId,
      memberId: input.memberId,
      token,
    }),
  };
}

export function mintIdentityCookie(guestId: string, displayName?: string): string {
  return signGuestIdentity({ guestId, displayName });
}

/** Expose tx type for tests that need to mock transactions. */
export type JoinClaimTx = TravisTx;
