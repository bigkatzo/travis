import { and, asc, eq } from "drizzle-orm";
import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb, schema, type TravisDb } from "@/db";
import { isUuid, resolveTripBySlugOrId } from "@/lib/trips/access";
import {
  buildVoteSnapshot,
  findActorMembership,
  hasGuestSession,
  resolveTripActor,
  type TripMemberRow,
  type VoteValue,
} from "@/lib/trips/membership";
import { isMadridDemoCode } from "@/lib/trips/resolve-share";
import { redactCrewPayload } from "@/lib/trips/crew";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";

const HEADERS = { "Cache-Control": "no-store" };
const VOTE_VALUES = new Set<string>(["yes", "maybe", "no"]);

type Trip = typeof schema.trips.$inferSelect;
type Access =
  | { ok: true; db: TravisDb; trip: Trip; member: TripMemberRow }
  | { ok: false; response: Response };

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}

async function requireVotesAccess(request: NextRequest, rawSlug: string): Promise<Access> {
  const slug = (rawSlug ?? "").trim();
  const deny = (status: number, error: string, extra: Record<string, unknown> = {}): Access => ({
    ok: false,
    response: json({ ok: false, error, ...extra }, status),
  });

  if (!slug) return deny(400, "Missing trip slug");
  if (isMadridDemoCode(slug)) return deny(400, "Madrid demo uses /api/votes", { demo: true });
  if (!isDatabaseConfigured()) {
    return deny(503, "Database is not configured", { configured: false });
  }

  const { actor, rawGuest } = await resolveTripActor(request);
  if (!actor && !hasGuestSession(rawGuest)) return deny(401, "Join this trip to vote");

  const db = requireDb();
  const trip = await resolveTripBySlugOrId(db, slug);
  if (!trip) return deny(404, "Trip not found");

  const member = await findActorMembership(db, trip.id, actor, rawGuest);
  if (!member) return deny(403, "Trip membership required");

  return { ok: true, db, trip, member };
}

async function snapshotResponse(db: TravisDb, trip: Trip, member: TripMemberRow) {
  const [rows, members] = await Promise.all([
    db
      .select({
        exploreItemId: schema.votes.exploreItemId,
        memberId: schema.votes.memberId,
        value: schema.votes.value,
        note: schema.votes.note,
        updatedAt: schema.votes.updatedAt,
        displayName: schema.tripMembers.displayName,
      })
      .from(schema.votes)
      .innerJoin(
        schema.tripMembers,
        and(
          eq(schema.tripMembers.id, schema.votes.memberId),
          eq(schema.tripMembers.tripId, schema.votes.tripId),
        ),
      )
      .where(eq(schema.votes.tripId, trip.id))
      .orderBy(asc(schema.votes.createdAt)),
    db
      .select({
        id: schema.tripMembers.id,
        displayName: schema.tripMembers.displayName,
        role: schema.tripMembers.role,
        avatarUrl: schema.tripMembers.avatarUrl,
      })
      .from(schema.tripMembers)
      .where(eq(schema.tripMembers.tripId, trip.id))
      .orderBy(asc(schema.tripMembers.createdAt)),
  ]);

  const snapshot = buildVoteSnapshot(rows);
  const meta = (trip.metadata || {}) as Record<string, unknown>;
  const roster = meta.crewProfiles && Array.isArray(meta.guestRoster) ? meta.guestRoster as GuestRosterEntry[] : [];
  const visible = roster.length
    ? redactCrewPayload(
        { members, votes: snapshot.votes },
        roster.filter((g) => member.role === "captain" || g.memberId !== member.id),
        member.role === "captain",
      )
    : { members, votes: snapshot.votes };
  return json({
    ok: true,
    configured: true,
    tripId: trip.id,
    slug: trip.slug,
    memberId: member.id,
    members: visible.members,
    votes: visible.votes,
    tallies: snapshot.tallies,
    storeMeta: { demo: false, postgres: true },
  });
}

/**
 * GET /api/trips/[slug]/votes
 * Per-item tallies and voter names for a Postgres trip (membership required).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  try {
    const { slug } = await context.params;
    const access = await requireVotesAccess(request, slug);
    if (!access.ok) return access.response;
    return await snapshotResponse(access.db, access.trip, access.member);
  } catch (error) {
    console.error("[travis/trips/votes/get]", error);
    return json({ ok: false, error: "Failed to load votes" }, 500);
  }
}

type PostBody = {
  exploreItemId?: unknown;
  itemId?: unknown;
  value?: unknown;
  vote?: unknown;
  note?: unknown;
  comment?: unknown;
};

/**
 * POST /api/trips/[slug]/votes
 * Upsert the caller's vote on an explore_item (yes / maybe / no), or clear it with null.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  try {
    const { slug } = await context.params;
    const access = await requireVotesAccess(request, slug);
    if (!access.ok) return access.response;
    const { db, trip, member } = access;

    const body = (await request.json().catch(() => null)) as PostBody | null;
    if (!body || typeof body !== "object") {
      return json({ ok: false, error: "Invalid JSON body" }, 400);
    }

    const exploreItemId =
      (typeof body.exploreItemId === "string" && body.exploreItemId) ||
      (typeof body.itemId === "string" && body.itemId) ||
      "";
    if (!isUuid(exploreItemId)) {
      return json({ ok: false, error: "exploreItemId must be a UUID" }, 400);
    }

    const rawValue = "value" in body ? body.value : body.vote;
    const clear = rawValue === null || rawValue === "";
    const value = typeof rawValue === "string" ? rawValue.toLowerCase() : "";
    if (!clear && !VOTE_VALUES.has(value)) {
      return json({ ok: false, error: "value must be yes, maybe, or no" }, 400);
    }

    const rawNote = typeof body.note === "string" ? body.note : body.comment;
    const note = typeof rawNote === "string" && rawNote.trim() ? rawNote.slice(0, 1000) : null;

    const [item] = await db
      .select({ id: schema.exploreItems.id })
      .from(schema.exploreItems)
      .where(and(eq(schema.exploreItems.tripId, trip.id), eq(schema.exploreItems.id, exploreItemId)))
      .limit(1);
    if (!item) return json({ ok: false, error: "Explore item not found on this trip" }, 404);

    if (clear) {
      await db
        .delete(schema.votes)
        .where(
          and(
            eq(schema.votes.tripId, trip.id),
            eq(schema.votes.exploreItemId, exploreItemId),
            eq(schema.votes.memberId, member.id),
          ),
        );
    } else {
      const voteValue = value as VoteValue;
      await db
        .insert(schema.votes)
        .values({ tripId: trip.id, exploreItemId, memberId: member.id, value: voteValue, note })
        .onConflictDoUpdate({
          target: [schema.votes.exploreItemId, schema.votes.memberId],
          set: { value: voteValue, note, updatedAt: new Date() },
        });
    }

    const proposals = ((trip.metadata || {}) as Record<string, unknown>).dateProposals as Record<string, unknown> | undefined;
    if (proposals?.[exploreItemId] && !clear) {
      const { applyDateConsensus, DateActionError } = await import("@/lib/trips/trip-dates");
      try {
        await applyDateConsensus(db, trip.id, exploreItemId);
      } catch (error) {
        if (error instanceof DateActionError) return json({ ok: false, error: error.message, voteSaved: true }, error.status);
        throw error;
      }
    }

    return await snapshotResponse(db, trip, member);
  } catch (error) {
    console.error("[travis/trips/votes/post]", error);
    return json({ ok: false, error: "Failed to save vote" }, 500);
  }
}
