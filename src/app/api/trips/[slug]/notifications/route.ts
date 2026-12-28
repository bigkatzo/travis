import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import {
  findActorMembership,
  resolveTripActor,
} from "@/lib/trips/membership";
import {
  listTripNotifications,
  markNotificationsRead,
} from "@/lib/trips/notifications";
import { isMadridDemoCode } from "@/lib/trips/resolve-share";

const HEADERS = { "Cache-Control": "no-store" };

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}

async function requireMemberAccess(request: NextRequest, slug: string) {
  if (isMadridDemoCode(slug)) {
    return {
      ok: false as const,
      response: json(
        { ok: false, demo: true, error: "Demo trips use the local activity feed" },
        400,
      ),
    };
  }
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

  const actorKey =
    actor?.kind === "user"
      ? `user:${actor.userId}`
      : actor?.kind === "guest"
        ? `guest:${actor.guestId}`
        : `member:${member.id}`;

  return {
    ok: true as const,
    db,
    trip,
    member,
    actorKey,
  };
}

/**
 * GET /api/trips/[slug]/notifications
 * Recent trip activity for the plan workspace notification bell.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return json({ ok: false, error: "Missing trip slug" }, 400);

  try {
    const access = await requireMemberAccess(request, slug);
    if (!access.ok) return access.response;

    const feed = await listTripNotifications(access.db, access.trip.id, {
      actorKey: access.actorKey,
      viewerMemberId: access.member.id,
    });

    return json({
      ok: true,
      tripId: access.trip.id,
      slug: access.trip.slug,
      ...feed,
    });
  } catch (error) {
    console.error("[travis/trips/notifications]", error);
    return json({ ok: false, error: "Failed to load notifications" }, 500);
  }
}

/**
 * POST /api/trips/[slug]/notifications
 * Mark the feed as read (updates unread badge state).
 * Body: `{ markAllRead?: true }`
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return json({ ok: false, error: "Missing trip slug" }, 400);

  const body = (await request.json().catch(() => ({}))) as {
    markAllRead?: unknown;
  };

  try {
    const access = await requireMemberAccess(request, slug);
    if (!access.ok) return access.response;

    if (body.markAllRead === false) {
      return json({ ok: false, error: "markAllRead required" }, 400);
    }

    const lastReadAt = await markNotificationsRead(
      access.trip.id,
      access.actorKey,
    );
    const feed = await listTripNotifications(access.db, access.trip.id, {
      actorKey: access.actorKey,
      viewerMemberId: access.member.id,
    });

    return json({
      ok: true,
      lastReadAt,
      unreadCount: feed.unreadCount,
      notifications: feed.notifications,
    });
  } catch (error) {
    console.error("[travis/trips/notifications/read]", error);
    return json({ ok: false, error: "Failed to update notifications" }, 500);
  }
}
