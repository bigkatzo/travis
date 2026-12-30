import { after, connection } from "next/server";
import { type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  GUEST_COOKIE_NAME,
  guestCookieOptions,
  resolveGuestIdentity,
  verifyGuestIdentity,
} from "@/lib/guest-session";
import { GUEST_CREATE_ENABLED } from "@/lib/create-trip/guest-create";
import { enforceIpRateLimit } from "@/lib/security/rate-limit";
import { withRateLimit } from "@/lib/cache/redis";
import {
  hasCachedAiCover,
  isTripCoverGenerationConfigured,
  markTripCoverQueueFailed,
  maybeGenerateTripCoverInBackground,
  shouldGenerateTripCover,
} from "@/lib/media/trip-cover";
import type { TripPlanSnapshot } from "@/lib/trips/explore-persist";
import {
  createTripWithCaptain,
  type CreateTripActor,
  listTripsForActor,
  normalizeExploreItemsBody,
} from "@/lib/trips/persist";
import { shareUrlForCode } from "@/lib/share-code";

export const maxDuration = 180;

const HEADERS = { "Cache-Control": "no-store" };

const SERVER_COVER_KEYS = [
  "coverStatus",
  "coverSource",
  "coverPrompt",
  "coverModel",
  "coverGeneratedAt",
  "coverStartedAt",
];

function clientMetadata(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const meta = { ...(raw as Record<string, unknown>) };
  for (const key of SERVER_COVER_KEYS) delete meta[key];
  return meta;
}

type PostBody = {
  asGuest?: boolean;
  title?: string;
  name?: string;
  destination?: string;
  startDate?: string;
  endDate?: string;
  currency?: string;
  /** Planned party size (persisted on captain membership + metadata). */
  travelers?: number;
  displayName?: string;
  status?: "draft" | "planning" | "booking" | "active" | "archived";
  metadata?: Record<string, unknown>;
  exploreItems?: unknown;
  explore_items?: unknown;
  plan?: TripPlanSnapshot["plan"];
  recommendations?: TripPlanSnapshot["recommendations"];
  dateMatrix?: TripPlanSnapshot["dateMatrix"];
  advocacyHighlights?: TripPlanSnapshot["advocacyHighlights"];
};

function fail(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json(
    { ok: false, error, ...extra },
    { status, headers: HEADERS },
  );
}

async function resolveActor(request: NextRequest) {
  let userId: string | null = null;
  let userName: string | null = null;
  if (isAuthConfigured()) {
    try {
      const session = await getAuth().api.getSession({
        headers: request.headers,
      });
      if (session?.user?.id) {
        userId = session.user.id;
        userName = session.user.name || session.user.email || "Captain";
      }
    } catch {
      /* auth optional for guests */
    }
  }

  const rawGuest = request.cookies.get(GUEST_COOKIE_NAME)?.value;
  return { userId, userName, rawGuest };
}

/**
 * GET /api/trips
 * Lists Postgres trips for the signed-in user or guest identity (newest first).
 */
export async function GET(request: NextRequest) {
  await connection();
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, configured: false, trips: [], error: "Database is not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const { userId, rawGuest } = await resolveActor(request);
  const guest = verifyGuestIdentity(rawGuest);

  if (!userId && !guest) {
    return NextResponse.json(
      { ok: true, configured: true, trips: [] },
      { status: 200, headers: HEADERS },
    );
  }

  try {
    const trips = await listTripsForActor(requireDb(), {
      userId,
      guestId: guest?.guestId ?? null,
    });
    return NextResponse.json(
      { ok: true, configured: true, trips },
      { status: 200, headers: HEADERS },
    );
  } catch (error) {
    console.error("[travis/trips/list]", error);
    return fail(500, "Failed to list trips");
  }
}

/**
 * POST /api/trips
 * Creates a Postgres trip + captain membership.
 * Signed-in only: attributes the trip to a real Captain (no anonymous create).
 */
export async function POST(request: NextRequest) {
  await connection();
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error: "Database is not configured",
      },
      { status: 503, headers: HEADERS },
    );
  }

  let body: PostBody;
  try {
    body = (await request.json()) as PostBody;
  } catch {
    return fail(400, "Invalid JSON body");
  }

  const { userId, userName, rawGuest } = await resolveActor(request);
  const asGuest = !userId && GUEST_CREATE_ENABLED && body.asGuest === true;
  if (!userId && !asGuest) {
    return fail(401, "Sign in to create your trip", {
      code: "auth_required",
      requiresAuth: true,
    });
  }
  const displayName =
    body.displayName?.trim() ||
    userName ||
    (asGuest ? "Guest" : "Captain");

  let actor: CreateTripActor;
  let guestCookie: string | null = null;
  if (userId) {
    actor = { kind: "user", userId, displayName };
  } else {
    const limited = await enforceIpRateLimit(request, {
      name: "api:guest-trip-create",
      limit: 10,
      windowMs: 60 * 60_000,
    });
    if (limited) return limited;
    const guest = resolveGuestIdentity(rawGuest, displayName);
    guestCookie = guest.cookieValue;
    actor = { kind: "guest", guestId: guest.identity.guestId, displayName };
  }

  const exploreItems = normalizeExploreItemsBody(
    body.exploreItems ?? body.explore_items,
  );

  let planSnapshot: TripPlanSnapshot | undefined;
  if (body.plan && body.recommendations) {
    planSnapshot = {
      plan: body.plan,
      recommendations: body.recommendations,
      dateMatrix: body.dateMatrix || [],
      advocacyHighlights: body.advocacyHighlights || [],
    };
  }

  let metadata = clientMetadata(body.metadata);
  if (
    isTripCoverGenerationConfigured() &&
    typeof body.destination === "string" &&
    body.destination.trim() &&
    !hasCachedAiCover(metadata)
  ) {
    metadata = { ...metadata, coverStatus: "queued", coverStartedAt: new Date().toISOString() };
  }

  try {
    const metaGuestRoster = Array.isArray(metadata?.guestRoster)
      ? metadata.guestRoster
      : undefined;
    const metaTravelerMix =
      metadata?.travelerMix && typeof metadata.travelerMix === "object"
        ? metadata.travelerMix
        : undefined;
    const result = await createTripWithCaptain(requireDb(), actor, {
      title: body.title || body.name,
      destination: body.destination,
      startDate: body.startDate,
      endDate: body.endDate,
      currency: body.currency,
      travelers: body.travelers,
      displayName: actor.displayName,
      status: body.status,
      metadata,
      exploreItems,
      planSnapshot,
      guestRoster: metaGuestRoster as
        | import("@/lib/ai/traveler-mix").GuestRosterEntry[]
        | undefined,
      travelerMix: metaTravelerMix as
        | import("@/lib/ai/traveler-mix").TravelerMix
        | undefined,
    });

    // Non-blocking cover generation when destination is set and no AI cover yet.
    if (shouldGenerateTripCover(result.trip)) {
      const ip =
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        request.headers.get("x-real-ip") ||
        "unknown";
      after(async () => {
        try {
          await withRateLimit(
            { name: `trip-cover-create:${ip}`, maxRequests: 10, windowMs: 60 * 60_000 },
            () => maybeGenerateTripCoverInBackground(requireDb(), result.trip),
          );
        } catch (error) {
          console.warn("[travis/trip-cover] creation generation skipped", {
            slug: result.trip.slug,
            error: error instanceof Error ? error.message : String(error),
          });
          try {
            await markTripCoverQueueFailed(requireDb(), result.trip.id);
          } catch (statusError) {
            console.error("[travis/trip-cover] could not save skipped status", statusError);
          }
        }
      });
    }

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
    if (guestCookie) response.cookies.set(GUEST_COOKIE_NAME, guestCookie, guestCookieOptions());
    return response;
  } catch (error) {
    console.error("[travis/trips/create]", error);
    const message =
      error instanceof Error ? error.message : "Failed to create trip";
    return fail(500, message);
  }
}
