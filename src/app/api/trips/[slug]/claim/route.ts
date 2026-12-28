import { and, eq, isNull, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  GUEST_COOKIE_NAME,
  guestCookieOptions,
  hashGuestToken,
  verifyGuestSession,
} from "@/lib/guest-session";

type ClaimBody = {
  memberId?: string;
  guestToken?: string;
};

/**
 * Atomic guest claim: bind the signed-in user to their trip_members row.
 * POST /api/trips/[slug]/claim
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return NextResponse.json(
      { ok: false, configured: false, error: "Database auth is not configured" },
      { status: 503 },
    );
  }

  const { slug: rawSlug } = await context.params;
  const slug = rawSlug?.trim().toLowerCase();
  if (!slug) {
    return NextResponse.json({ ok: false, error: "Missing trip slug" }, { status: 400 });
  }

  const auth = getAuth();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }

  const userId = session.user.id;
  const cookieHeader = request.headers.get("cookie") || "";
  const cookieMatch = cookieHeader.match(
    new RegExp(`(?:^|;\\s*)${GUEST_COOKIE_NAME}=([^;]+)`),
  );
  const cookieRaw = cookieMatch?.[1] ? decodeURIComponent(cookieMatch[1]) : null;
  const guestFromCookie = verifyGuestSession(cookieRaw);

  let body: ClaimBody = {};
  try {
    body = (await request.json()) as ClaimBody;
  } catch {
    body = {};
  }

  const memberId = body.memberId?.trim() || guestFromCookie?.memberId;
  const guestToken = body.guestToken?.trim() || guestFromCookie?.token;

  if (!memberId || !guestToken) {
    return NextResponse.json(
      {
        ok: false,
        error: "Guest session required (cookie or memberId + guestToken body)",
      },
      { status: 400 },
    );
  }

  const tokenHash = hashGuestToken(guestToken);
  const db = requireDb();

  try {
    const claimed = await db.transaction(async (tx) => {
      const tripRows = await tx
        .select()
        .from(schema.trips)
        .where(sql`lower(${schema.trips.slug}) = lower(${slug})`)
        .limit(1);

      const trip = tripRows[0];
      if (!trip) {
        return { status: 404 as const, error: "Trip not found" };
      }

      if (guestFromCookie && guestFromCookie.tripId !== trip.id) {
        return { status: 403 as const, error: "Guest session does not match this trip" };
      }

      const memberRows = await tx
        .select()
        .from(schema.tripMembers)
        .where(
          and(
            eq(schema.tripMembers.id, memberId),
            eq(schema.tripMembers.tripId, trip.id),
          ),
        )
        .limit(1);

      const member = memberRows[0];
      if (!member) {
        return { status: 404 as const, error: "Trip member not found" };
      }

      if (member.guestTokenHash && member.guestTokenHash !== tokenHash) {
        return { status: 403 as const, error: "Invalid guest token" };
      }

      if (member.userId && member.userId !== userId) {
        return {
          status: 409 as const,
          error: "Member already claimed by another user",
        };
      }

      if (member.userId === userId && member.claimedAt) {
        return {
          status: 200 as const,
          member,
          trip,
          alreadyClaimed: true,
        };
      }

      const now = new Date();
      const nextRole = member.role === "captain" ? "captain" : "member";

      const updated = await tx
        .update(schema.tripMembers)
        .set({
          userId,
          role: nextRole,
          claimedAt: now,
          guestTokenHash: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.tripMembers.id, member.id),
            or(isNull(schema.tripMembers.userId), eq(schema.tripMembers.userId, userId)),
          ),
        )
        .returning();

      if (!updated[0]) {
        return { status: 409 as const, error: "Claim race lost; retry" };
      }

      return {
        status: 200 as const,
        member: updated[0],
        trip,
        alreadyClaimed: false,
      };
    });

    if (claimed.status !== 200) {
      return NextResponse.json(
        { ok: false, error: claimed.error },
        { status: claimed.status },
      );
    }

    const response = NextResponse.json({
      ok: true,
      alreadyClaimed: claimed.alreadyClaimed,
      trip: {
        id: claimed.trip.id,
        slug: claimed.trip.slug,
        title: claimed.trip.title,
      },
      member: {
        id: claimed.member.id,
        tripId: claimed.member.tripId,
        userId: claimed.member.userId,
        role: claimed.member.role,
        displayName: claimed.member.displayName,
        claimedAt: claimed.member.claimedAt,
      },
    });

    response.cookies.set(GUEST_COOKIE_NAME, "", {
      ...guestCookieOptions(0),
      maxAge: 0,
    });

    return response;
  } catch (error) {
    console.error("[travis/claim]", error);
    return NextResponse.json(
      { ok: false, error: "Claim failed" },
      { status: 500 },
    );
  }
}
