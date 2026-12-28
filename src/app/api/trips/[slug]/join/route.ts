import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  GUEST_COOKIE_NAME,
  GUEST_SESSION_TTL_SECONDS,
  guestCookieOptions,
} from "@/lib/guest-session";
import { MADRID_SHARE_CODE, codesMatch } from "@/lib/share-code";
import { joinTripBySlug } from "@/lib/trips/join-claim";

const HEADERS = { "Cache-Control": "no-store" };

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}

/**
 * POST /api/trips/[slug]/join
 * Zero-wall friend join: display name + travis_guest cookie, upserts member role.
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
        error: "Canonical Madrid demo uses the local profile picker",
      },
      400,
    );
  }

  if (!isDatabaseConfigured()) {
    return json(
      { ok: false, configured: false, error: "Database is not configured" },
      503,
    );
  }

  let body: { displayName?: unknown } = {};
  try {
    body = (await request.json()) as { displayName?: unknown };
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const displayName =
    typeof body.displayName === "string" ? body.displayName.trim() : "";
  if (!displayName) {
    return json({ ok: false, error: "displayName is required" }, 400);
  }

  let userId: string | null = null;
  let userDisplayName: string | null = null;
  if (isAuthConfigured()) {
    try {
      const session = await getAuth().api.getSession({ headers: request.headers });
      if (session?.user?.id) {
        userId = session.user.id;
        userDisplayName = session.user.name || session.user.email || null;
      }
    } catch {
      /* guest join still allowed */
    }
  }

  try {
    const result = await joinTripBySlug(requireDb(), {
      slug,
      displayName,
      userId,
      userDisplayName,
      rawGuestCookie: request.cookies.get(GUEST_COOKIE_NAME)?.value ?? null,
    });

    if (!result.ok) {
      return json({ ok: false, error: result.error }, result.status);
    }

    const response = json(
      {
        ok: true,
        configured: true,
        alreadyJoined: result.alreadyJoined,
        trip: {
          id: result.trip.id,
          slug: result.trip.slug,
          shareCode: result.trip.slug,
          title: result.trip.title,
          destination: result.trip.destination,
          startDate: result.trip.startDate,
          endDate: result.trip.endDate,
          currency: result.trip.currency,
        },
        member: {
          id: result.member.id,
          tripId: result.member.tripId,
          displayName: result.member.displayName,
          role: result.member.role,
          userId: result.member.userId,
        },
      },
      result.alreadyJoined ? 200 : 201,
    );

    if (result.cookieValue) {
      response.cookies.set(
        GUEST_COOKIE_NAME,
        result.cookieValue,
        guestCookieOptions(GUEST_SESSION_TTL_SECONDS),
      );
    }
    return response;
  } catch (error) {
    console.error("[travis/trips/join]", error);
    return json({ ok: false, error: "Join failed" }, 500);
  }
}
