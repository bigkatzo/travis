import { connection } from "next/server";
import { type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import {
  GUEST_COOKIE_NAME,
  GUEST_SESSION_TTL_SECONDS,
  guestCookieOptions,
  resolveGuestIdentity,
} from "@/lib/guest-session";
import { resolveTripActor } from "@/lib/trips/actor";
import {
  TripInputError,
  createTripWithCaptain,
  listTripsForActor,
  parseCreateTripBody,
  type CreateTripActor,
} from "@/lib/trips/persist";
import { shareUrlForCode } from "@/lib/share-code";

const HEADERS = { "Cache-Control": "no-store" };
const MAX_BODY_BYTES = 2_000_000;

function fail(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error, ...extra }, { status, headers: HEADERS });
}

/**
 * GET /api/trips
 * Lists Postgres trips for the signed-in user or guest identity (newest first).
 */
export async function GET(request: NextRequest) {
  await connection();
  if (!isDatabaseConfigured()) {
    return fail(503, "Database is not configured", { configured: false, trips: [] });
  }

  const { userId, guest } = await resolveTripActor(request);
  if (!userId && !guest) {
    return NextResponse.json({ ok: true, configured: true, trips: [] }, { headers: HEADERS });
  }

  try {
    const trips = await listTripsForActor(requireDb(), {
      userId,
      guestId: guest?.guestId ?? null,
    });
    return NextResponse.json({ ok: true, configured: true, trips }, { headers: HEADERS });
  } catch (error) {
    console.error("[travis/trips/list]", error);
    return fail(500, "Failed to list trips");
  }
}

/**
 * POST /api/trips
 * Creates a Postgres trip + captain membership (auth user or travis_guest).
 */
export async function POST(request: NextRequest) {
  await connection();
  if (!isDatabaseConfigured()) {
    return fail(503, "Database is not configured", { configured: false });
  }

  let input;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return fail(413, "Trip is too large");
    input = parseCreateTripBody(JSON.parse(raw));
  } catch (error) {
    return fail(400, error instanceof TripInputError ? error.message : "Invalid JSON body");
  }

  const { userId, userName, rawGuest } = await resolveTripActor(request);
  let setGuestCookie: string | null = null;
  let actor: CreateTripActor;

  try {
    if (userId) {
      actor = { kind: "user", userId, displayName: input.displayName || userName || "Captain" };
    } else {
      const resolved = resolveGuestIdentity(rawGuest, input.displayName);
      if (resolved.isNew || resolved.cookieValue !== rawGuest) {
        setGuestCookie = resolved.cookieValue;
      }
      actor = {
        kind: "guest",
        guestId: resolved.identity.guestId,
        displayName: input.displayName || resolved.identity.displayName || "Guest",
      };
    }

    const result = await createTripWithCaptain(requireDb(), actor, input);

    const response = NextResponse.json(
      {
        ok: true,
        configured: true,
        trip: {
          id: result.trip.id,
          slug: result.trip.slug,
          shareCode: result.trip.slug,
          title: result.trip.title,
          name: result.trip.title,
          destination: result.trip.destination,
          startDate: result.trip.startDate,
          endDate: result.trip.endDate,
          currency: result.trip.currency,
          status: result.trip.status,
          createdAt: result.trip.createdAt.toISOString(),
        },
        member: {
          id: result.member.id,
          role: result.member.role,
          displayName: result.member.displayName,
        },
        exploreItemCount: result.exploreItems.length,
        joinUrl: shareUrlForCode(result.trip.slug),
        href: `/t/${result.trip.slug}`,
      },
      { status: 201, headers: HEADERS },
    );

    if (setGuestCookie) {
      response.cookies.set(
        GUEST_COOKIE_NAME,
        setGuestCookie,
        guestCookieOptions(GUEST_SESSION_TTL_SECONDS),
      );
    }
    return response;
  } catch (error) {
    if (error instanceof TripInputError) return fail(400, error.message);
    console.error("[travis/trips/create]", error);
    return fail(500, "Failed to create trip");
  }
}
