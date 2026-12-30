import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import {
  GUEST_COOKIE_NAME,
  GUEST_SESSION_TTL_SECONDS,
  guestCookieOptions,
} from "@/lib/guest-session";
import { joinTripBySlug, normalizeDisplayName } from "@/lib/trips/join-claim";
import { resolveTripActor } from "@/lib/trips/membership";
import { isMadridDemoCode } from "@/lib/trips/resolve-share";

const HEADERS = { "Cache-Control": "no-store" };

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}

/**
 * POST /api/trips/[slug]/join
 * Zero-wall friend join: display name + travis_guest cookie, upserts a member seat.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return json({ ok: false, error: "Missing trip slug" }, 400);

  if (isMadridDemoCode(slug)) {
    return json(
      { ok: false, demo: true, error: "Canonical Madrid demo uses the local profile picker" },
      400,
    );
  }

  if (!isDatabaseConfigured()) {
    return json({ ok: false, configured: false, error: "Database is not configured" }, 503);
  }

  const body = (await request.json().catch(() => null)) as {
    displayName?: unknown;
    memberId?: unknown;
  } | null;
  if (!body || typeof body !== "object") {
    return json({ ok: false, error: "Invalid JSON body" }, 400);
  }

  try {
    const { actor, rawGuest } = await resolveTripActor(request);
    const memberId =
      typeof body.memberId === "string" && body.memberId.trim()
        ? body.memberId.trim()
        : null;
    const displayName =
      normalizeDisplayName(body.displayName) ||
      (actor?.kind === "user" ? normalizeDisplayName(actor.displayName) : "");
    if (!displayName && !memberId) {
      return json({ ok: false, error: "displayName is required" }, 400);
    }

    const result = await joinTripBySlug(requireDb(), {
      slug,
      // A named profile keeps its own name when a signed-in friend taps it.
      displayName: memberId && !body.displayName ? "" : displayName,
      userId: actor?.kind === "user" ? actor.userId : null,
      rawGuestCookie: rawGuest,
      memberId,
    });
    if (!result.ok) return json({ ok: false, error: result.error }, result.status);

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
