import { and, eq, inArray, isNull } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  GUEST_COOKIE_NAME,
  guestCookieOptions,
  guestTokenMatches,
  verifyGuestSession,
} from "@/lib/guest-session";
import { canonicalizeShareCode } from "@/lib/share-code";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Trip = typeof schema.trips.$inferSelect;
type Member = typeof schema.tripMembers.$inferSelect;

type ClaimResult =
  | { ok: true; trip: Trip; member: Member; alreadyClaimed: boolean }
  | { ok: false; status: number; error: string };

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}

function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

async function readBodyGuestSession(request: Request): Promise<string | null> {
  try {
    const body = (await request.json()) as { guestSession?: unknown } | null;
    return typeof body?.guestSession === "string" ? body.guestSession : null;
  } catch {
    return null;
  }
}

/**
 * Atomic guest claim: bind the signed-in user to their trip_members row.
 * POST /api/trips/[slug]/claim
 * Reads the signed travis_guest cookie, or { guestSession } in the JSON body.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return NextResponse.json(
      { ok: false, configured: false, error: "Database auth is not configured" },
      { status: 503 },
    );
  }

  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim().toLowerCase();
  if (!slug) return fail(400, "Missing trip slug");
  const slugCandidates = [...new Set([slug, canonicalizeShareCode(slug)].filter(Boolean))];

  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session?.user?.id) return fail(401, "Sign in required");
    const userId = session.user.id;

    const rawGuest =
      request.cookies.get(GUEST_COOKIE_NAME)?.value || (await readBodyGuestSession(request));
    const guest = verifyGuestSession(rawGuest);
    if (!guest || !UUID_RE.test(guest.tripId) || !UUID_RE.test(guest.memberId)) {
      return fail(400, "Valid guest session required");
    }

    const result = await requireDb().transaction(async (tx): Promise<ClaimResult> => {
      const trips = await tx
        .select()
        .from(schema.trips)
        .where(inArray(schema.trips.slug, slugCandidates));
      const trip = trips.find((row) => row.slug === slug) ?? trips[0];
      if (!trip) return { ok: false, status: 404, error: "Trip not found" };
      if (guest.tripId !== trip.id) {
        return { ok: false, status: 403, error: "Guest session does not match this trip" };
      }

      const [member] = await tx
        .select()
        .from(schema.tripMembers)
        .where(and(eq(schema.tripMembers.tripId, trip.id), eq(schema.tripMembers.id, guest.memberId)))
        .for("update");
      if (!member) return { ok: false, status: 404, error: "Trip member not found" };

      if (member.userId === userId) {
        return { ok: true, trip, member, alreadyClaimed: true };
      }
      if (member.userId) {
        return { ok: false, status: 409, error: "Member already claimed by another user" };
      }
      if (!guestTokenMatches(guest.token, member.guestTokenHash)) {
        return { ok: false, status: 403, error: "Invalid guest session" };
      }

      const [existing] = await tx
        .select({ id: schema.tripMembers.id })
        .from(schema.tripMembers)
        .where(and(eq(schema.tripMembers.tripId, trip.id), eq(schema.tripMembers.userId, userId)))
        .limit(1);
      if (existing) {
        return { ok: false, status: 409, error: "You are already a member of this trip" };
      }

      const now = new Date();
      const [updated] = await tx
        .update(schema.tripMembers)
        .set({
          userId,
          role: member.role === "captain" ? "captain" : "member",
          claimedAt: now,
          guestTokenHash: null,
          updatedAt: now,
        })
        .where(and(eq(schema.tripMembers.id, member.id), isNull(schema.tripMembers.userId)))
        .returning();
      if (!updated) return { ok: false, status: 409, error: "Member already claimed" };

      return { ok: true, trip, member: updated, alreadyClaimed: false };
    });

    if (!result.ok) return fail(result.status, result.error);

    const response = NextResponse.json({
      ok: true,
      alreadyClaimed: result.alreadyClaimed,
      trip: { id: result.trip.id, slug: result.trip.slug, title: result.trip.title },
      member: {
        id: result.member.id,
        tripId: result.member.tripId,
        userId: result.member.userId,
        role: result.member.role,
        displayName: result.member.displayName,
        claimedAt: result.member.claimedAt,
      },
    });
    response.cookies.set(GUEST_COOKIE_NAME, "", guestCookieOptions(0));
    return response;
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail(409, "You are already a member of this trip");
    }
    console.error("[travis/claim]", error);
    return fail(500, "Claim failed");
  }
}
