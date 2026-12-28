import { and, eq } from "drizzle-orm";
import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { MADRID_SHARE_CODE, codesMatch } from "@/lib/share-code";
import { resolveTripBySlugOrId, isUuid } from "@/lib/trips/access";
import {
  buildVoteSnapshot,
  findActorMembership,
  resolveTripActor,
} from "@/lib/trips/membership";
import { isUniqueViolation } from "@/lib/webhooks/verify";

const HEADERS = { "Cache-Control": "no-store" };
const VOTE_VALUES = new Set(["yes", "maybe", "no"]);

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}

async function requireVotesAccess(request: NextRequest, slug: string) {
  if (!isDatabaseConfigured()) {
    return {
      ok: false as const,
      response: json(
        { ok: false, configured: false, error: "Database is not configured" },
        503,
      ),
    };
  }

  const db = requireDb();
  const trip = await resolveTripBySlugOrId(db, slug);
  if (!trip) {
    return {
      ok: false as const,
      response: json({ ok: false, error: "Trip not found" }, 404),
    };
  }

  const { actor, rawGuest } = await resolveTripActor(request);
  const member = await findActorMembership(db, trip.id, actor, rawGuest);
  if (!member) {
    return {
      ok: false as const,
      response: json({ ok: false, error: "Trip membership required" }, 403),
    };
  }

  return { ok: true as const, db, trip, member };
}

async function loadVoteRows(tripId: string) {
  const db = requireDb();
  return db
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
    .where(eq(schema.votes.tripId, tripId));
}

/**
 * GET /api/trips/[slug]/votes
 * Per-item tallies + voter names for a Postgres trip (membership required).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return json({ ok: false, error: "Missing trip slug" }, 400);

  if (codesMatch(slug, MADRID_SHARE_CODE)) {
    return json(
      {
        ok: false,
        demo: true,
        error: "Madrid demo uses /api/votes",
      },
      400,
    );
  }

  const access = await requireVotesAccess(request, slug);
  if (!access.ok) return access.response;

  try {
    const rows = await loadVoteRows(access.trip.id);
    const snapshot = buildVoteSnapshot(rows);
    return json({
      ok: true,
      configured: true,
      tripId: access.trip.id,
      slug: access.trip.slug,
      memberId: access.member.id,
      votes: snapshot.votes,
      tallies: snapshot.tallies,
      storeMeta: { demo: false, postgres: true },
    });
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
 * Upsert the caller's vote on an explore_item (yes / maybe / no), or clear it.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return json({ ok: false, error: "Missing trip slug" }, 400);

  if (codesMatch(slug, MADRID_SHARE_CODE)) {
    return json(
      {
        ok: false,
        demo: true,
        error: "Madrid demo uses /api/votes",
      },
      400,
    );
  }

  const access = await requireVotesAccess(request, slug);
  if (!access.ok) return access.response;

  let body: PostBody;
  try {
    body = (await request.json()) as PostBody;
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const exploreItemId =
    (typeof body.exploreItemId === "string" && body.exploreItemId) ||
    (typeof body.itemId === "string" && body.itemId) ||
    "";
  if (!isUuid(exploreItemId)) {
    return json({ ok: false, error: "exploreItemId must be a UUID" }, 400);
  }

  const rawValue = body.value ?? body.vote;
  const clear =
    rawValue === null || rawValue === undefined || rawValue === "";
  const value = typeof rawValue === "string" ? rawValue.toLowerCase() : "";
  if (!clear && !VOTE_VALUES.has(value)) {
    return json({ ok: false, error: "value must be yes, maybe, or no" }, 400);
  }

  const note =
    typeof body.note === "string"
      ? body.note
      : typeof body.comment === "string"
        ? body.comment
        : null;

  try {
    const db = access.db;
    const tripId = access.trip.id;
    const memberId = access.member.id;

    const [item] = await db
      .select({ id: schema.exploreItems.id })
      .from(schema.exploreItems)
      .where(
        and(
          eq(schema.exploreItems.tripId, tripId),
          eq(schema.exploreItems.id, exploreItemId),
        ),
      )
      .limit(1);
    if (!item) {
      return json({ ok: false, error: "Explore item not found on this trip" }, 404);
    }

    if (clear) {
      await db
        .delete(schema.votes)
        .where(
          and(
            eq(schema.votes.tripId, tripId),
            eq(schema.votes.exploreItemId, exploreItemId),
            eq(schema.votes.memberId, memberId),
          ),
        );
    } else {
      const voteValue = value as "yes" | "maybe" | "no";
      const [existingVote] = await db
        .select({ id: schema.votes.id })
        .from(schema.votes)
        .where(
          and(
            eq(schema.votes.tripId, tripId),
            eq(schema.votes.exploreItemId, exploreItemId),
            eq(schema.votes.memberId, memberId),
          ),
        )
        .limit(1);

      if (existingVote) {
        await db
          .update(schema.votes)
          .set({ value: voteValue, note, updatedAt: new Date() })
          .where(eq(schema.votes.id, existingVote.id));
      } else {
        try {
          await db.insert(schema.votes).values({
            tripId,
            exploreItemId,
            memberId,
            value: voteValue,
            note,
          });
        } catch (error) {
          if (!isUniqueViolation(error)) throw error;
          await db
            .update(schema.votes)
            .set({ value: voteValue, note, updatedAt: new Date() })
            .where(
              and(
                eq(schema.votes.tripId, tripId),
                eq(schema.votes.exploreItemId, exploreItemId),
                eq(schema.votes.memberId, memberId),
              ),
            );
        }
      }
    }

    const rows = await loadVoteRows(tripId);
    const snapshot = buildVoteSnapshot(rows);
    return json({
      ok: true,
      configured: true,
      tripId,
      slug: access.trip.slug,
      memberId,
      votes: snapshot.votes,
      tallies: snapshot.tallies,
      storeMeta: { demo: false, postgres: true },
    });
  } catch (error) {
    console.error("[travis/trips/votes/post]", error);
    return json({ ok: false, error: "Failed to save vote" }, 500);
  }
}
