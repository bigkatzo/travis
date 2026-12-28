import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  GUEST_COOKIE_NAME,
  guestCookieOptions,
} from "@/lib/guest-session";
import { claimGuestTrips } from "@/lib/trips/join-claim";

const HEADERS = { "Cache-Control": "no-store" };

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}

/**
 * POST /api/trips/claim
 * After Better Auth OTP, migrate travis_guest-bound trip_members onto the user.
 */
export async function POST(request: NextRequest) {
  await connection();

  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return json(
      { ok: false, configured: false, error: "Database auth is not configured" },
      503,
    );
  }

  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session?.user?.id) {
      return json({ ok: false, error: "Sign in required" }, 401);
    }

    const rawGuest = request.cookies.get(GUEST_COOKIE_NAME)?.value ?? null;
    const result = await claimGuestTrips(requireDb(), {
      userId: session.user.id,
      rawGuestCookie: rawGuest,
    });

    if (!result.ok) {
      return json({ ok: false, error: result.error }, result.status);
    }

    const response = json({
      ok: true,
      claimed: result.claimed,
      skipped: result.skipped,
      claimedCount: result.claimed.length,
    });

    if (result.clearGuestCookie) {
      response.cookies.set(GUEST_COOKIE_NAME, "", guestCookieOptions(0));
    }
    return response;
  } catch (error) {
    console.error("[travis/trips/claim]", error);
    return json({ ok: false, error: "Claim failed" }, 500);
  }
}
