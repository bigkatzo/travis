/**
 * Resolve the current traveler for multiplayer trip APIs:
 * Better Auth session and/or signed travis_guest identity cookie.
 */
import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  GUEST_COOKIE_NAME,
  guestTokenMatches,
  verifyGuestIdentity,
  verifyGuestSession,
} from "@/lib/guest-session";
import { findTripMembership, isUuid } from "@/lib/trips/access";

export type TripActor =
  | { kind: "user"; userId: string; displayName: string }
  | { kind: "guest"; guestId: string; displayName: string | null };

export type TripMemberRow = typeof schema.tripMembers.$inferSelect;

export async function resolveTripActor(request: NextRequest): Promise<{
  actor: TripActor | null;
  rawGuest: string | null;
}> {
  const rawGuest =
    typeof request.cookies?.get === "function"
      ? (request.cookies.get(GUEST_COOKIE_NAME)?.value ?? null)
      : null;

  if (isAuthConfigured()) {
    try {
      const session = await getAuth().api.getSession({ headers: request.headers });
      if (session?.user?.id) {
        return {
          actor: {
            kind: "user",
            userId: session.user.id,
            displayName: session.user.name || session.user.email || "Traveler",
          },
          rawGuest,
        };
      }
    } catch {
      /* auth optional for guests */
    }
  }

  const identity = verifyGuestIdentity(rawGuest);
  if (identity) {
    return {
      actor: {
        kind: "guest",
        guestId: identity.guestId,
        displayName: identity.displayName ?? null,
      },
      rawGuest,
    };
  }

  return { actor: null, rawGuest };
}

/**
 * Find membership via auth userId, guest identity userId, or trip-join cookie.
 */
export async function findActorMembership(
  db: TravisDb,
  tripId: string,
  actor: TripActor | null,
  rawGuest: string | null,
): Promise<TripMemberRow | null> {
  if (actor?.kind === "user") {
    const byUser = await findTripMembership(db, tripId, actor.userId);
    if (byUser) return byUser;
  }
  if (actor?.kind === "guest") {
    const byGuest = await findTripMembership(db, tripId, actor.guestId);
    if (byGuest) return byGuest;
  }

  const join = verifyGuestSession(rawGuest);
  if (join && isUuid(join.tripId) && isUuid(join.memberId) && join.tripId === tripId) {
    const [member] = await db
      .select()
      .from(schema.tripMembers)
      .where(
        and(
          eq(schema.tripMembers.tripId, tripId),
          eq(schema.tripMembers.id, join.memberId),
        ),
      )
      .limit(1);
    if (member && guestTokenMatches(join.token, member.guestTokenHash)) {
      return member;
    }
  }

  return null;
}

/** Pure helper: map vote rows into app.js ballot + per-item tallies. */
export function buildVoteSnapshot(
  rows: Array<{
    exploreItemId: string;
    memberId: string;
    value: "yes" | "maybe" | "no";
    note: string | null;
    updatedAt: Date | string | null;
    displayName: string;
  }>,
): {
  votes: Record<
    string,
    Record<string, { vote: "yes" | "maybe" | "no"; comment: string; at: string | null }>
  >;
  tallies: Record<
    string,
    {
      yes: number;
      maybe: number;
      no: number;
      voters: Array<{ memberId: string; displayName: string; value: "yes" | "maybe" | "no" }>;
    }
  >;
} {
  const votes: Record<
    string,
    Record<string, { vote: "yes" | "maybe" | "no"; comment: string; at: string | null }>
  > = {};
  const tallies: Record<
    string,
    {
      yes: number;
      maybe: number;
      no: number;
      voters: Array<{ memberId: string; displayName: string; value: "yes" | "maybe" | "no" }>;
    }
  > = {};

  for (const row of rows) {
    if (!votes[row.memberId]) votes[row.memberId] = {};
    const at =
      row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : typeof row.updatedAt === "string"
          ? row.updatedAt
          : null;
    votes[row.memberId]![row.exploreItemId] = {
      vote: row.value,
      comment: row.note || "",
      at,
    };

    if (!tallies[row.exploreItemId]) {
      tallies[row.exploreItemId] = { yes: 0, maybe: 0, no: 0, voters: [] };
    }
    const t = tallies[row.exploreItemId]!;
    t[row.value] += 1;
    t.voters.push({
      memberId: row.memberId,
      displayName: row.displayName,
      value: row.value,
    });
  }

  return { votes, tallies };
}

/**
 * Pure claim merge: given guest-bound members and an optional existing user
 * membership on the same trip, decide updates (preserve captain/member, skip dupes).
 */
export function planGuestClaimMigrations(
  guestMembers: Array<{ id: string; tripId: string; role: string; userId: string | null }>,
  existingUserMemberIdsByTrip: Map<string, string>,
  userId: string,
): Array<{ memberId: string; tripId: string; nextRole: "captain" | "member"; skip: boolean }> {
  return guestMembers.map((m) => {
    const existing = existingUserMemberIdsByTrip.get(m.tripId);
    if (existing && existing !== m.id) {
      return {
        memberId: m.id,
        tripId: m.tripId,
        nextRole: m.role === "captain" ? "captain" : "member",
        skip: true,
      };
    }
    const nextRole: "captain" | "member" = m.role === "captain" ? "captain" : "member";
    return {
      memberId: m.id,
      tripId: m.tripId,
      nextRole,
      skip: m.userId === userId,
    };
  });
}
