/**
 * Resolve the current traveler for multiplayer trip APIs:
 * Better Auth session and/or signed travis_guest cookie.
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

export function readGuestCookie(request: NextRequest): string | null {
  if (typeof request.cookies?.get === "function") {
    return request.cookies.get(GUEST_COOKIE_NAME)?.value || null;
  }
  const header = request.headers?.get?.("cookie") || "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === GUEST_COOKIE_NAME) return decodeURIComponent(rest.join("=")) || null;
  }
  return null;
}

export function hasGuestSession(rawGuest: string | null): boolean {
  return Boolean(verifyGuestIdentity(rawGuest) || verifyGuestSession(rawGuest));
}

export async function resolveActorFrom(
  headers: Headers,
  rawGuest: string | null,
): Promise<TripActor | null> {
  if (isAuthConfigured()) {
    try {
      const session = await getAuth().api.getSession({ headers });
      if (session?.user?.id) {
        return {
          kind: "user",
          userId: session.user.id,
          displayName: session.user.name || session.user.email?.split("@")[0] || "Traveler",
        };
      }
    } catch {
      /* auth optional for guests */
    }
  }

  const identity = verifyGuestIdentity(rawGuest);
  if (identity) {
    return {
      kind: "guest",
      guestId: identity.guestId,
      displayName: identity.displayName ?? null,
    };
  }
  return null;
}

export async function resolveTripActor(request: NextRequest): Promise<{
  actor: TripActor | null;
  rawGuest: string | null;
}> {
  const rawGuest = readGuestCookie(request);
  const actor = await resolveActorFrom(request.headers, rawGuest);
  return { actor, rawGuest };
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

  const guestId =
    actor?.kind === "guest" ? actor.guestId : verifyGuestIdentity(rawGuest)?.guestId;
  if (guestId) {
    const byGuest = await findTripMembership(db, tripId, guestId);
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
    if (member && !member.userId && guestTokenMatches(join.token, member.guestTokenHash)) {
      return member;
    }
  }

  return null;
}

export type VoteValue = "yes" | "maybe" | "no";

/** Map vote rows into the plan workspace ballot and per-item tallies. */
export function buildVoteSnapshot(
  rows: Array<{
    exploreItemId: string;
    memberId: string;
    value: VoteValue;
    note: string | null;
    updatedAt: Date | string | null;
    displayName: string;
  }>,
) {
  const votes: Record<
    string,
    Record<string, { vote: VoteValue; comment: string; at: string | null }>
  > = {};
  const tallies: Record<
    string,
    {
      yes: number;
      maybe: number;
      no: number;
      voters: Array<{ memberId: string; displayName: string; value: VoteValue }>;
    }
  > = {};

  for (const row of rows) {
    const ballot = (votes[row.memberId] ??= {});
    const at =
      row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : typeof row.updatedAt === "string"
          ? row.updatedAt
          : null;
    ballot[row.exploreItemId] = { vote: row.value, comment: row.note || "", at };

    const tally = (tallies[row.exploreItemId] ??= { yes: 0, maybe: 0, no: 0, voters: [] });
    tally[row.value] += 1;
    tally.voters.push({
      memberId: row.memberId,
      displayName: row.displayName,
      value: row.value,
    });
  }

  return { votes, tallies };
}
