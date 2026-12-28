import { createHash, timingSafeEqual } from "node:crypto";
import { after, connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { isAiGatewayConfigured } from "@/lib/ai/gateway";
import { RateLimitError, withRateLimit } from "@/lib/cache/redis";
import { isTravisAssetsConfigured } from "@/lib/media/storage";
import {
  generateAndCacheTripCover,
  hasCachedAiCover,
  readTripCoverMeta,
} from "@/lib/media/trip-cover";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import {
  findActorMembership,
  hasGuestSession,
  resolveTripActor,
} from "@/lib/trips/membership";
import { isMadridDemoCode } from "@/lib/trips/resolve-share";

export const maxDuration = 180;

const HEADERS = { "Cache-Control": "no-store" };

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function isInternalRequest(request: NextRequest): boolean {
  const secret = process.env.TRAVIS_INTERNAL_API_SECRET?.trim();
  if (!secret) return false;
  const header =
    request.headers.get("x-travis-internal") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  return Boolean(header && timingSafeEqual(digest(header), digest(secret)));
}

/**
 * POST /api/trips/[slug]/generate-cover
 * Captain or server-internal: generate & cache bespoke cover art.
 * Idempotent: returns existing cached coverImageUrl unless { force: true }.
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
    return json({ ok: false, demo: true, error: "Madrid demo uses a fixed cover" }, 400);
  }
  if (!isDatabaseConfigured()) {
    return json(
      { ok: false, configured: false, error: "Database is not configured" },
      503,
    );
  }

  const parsed = (await request.json().catch(() => null)) as
    | { force?: unknown; async?: unknown }
    | null;
  const force = parsed?.force === true;
  const runAsync = parsed?.async === true;

  try {
    const internal = isInternalRequest(request);
    const session = internal ? null : await resolveTripActor(request);
    if (session && !session.actor && !hasGuestSession(session.rawGuest)) {
      return json({ ok: false, error: "Sign in or join this trip first" }, 401);
    }

    const db = requireDb();
    const trip = await resolveTripBySlugOrId(db, slug);
    if (!trip) return json({ ok: false, error: "Trip not found" }, 404);

    if (session) {
      const membership = await findActorMembership(
        db,
        trip.id,
        session.actor,
        session.rawGuest,
      );
      if (membership?.role !== "captain") {
        return json({ ok: false, error: "Only the Captain can generate the cover" }, 403);
      }
    }

    const meta = (trip.metadata || {}) as Record<string, unknown>;
    if (!force && hasCachedAiCover(meta)) {
      const cached = readTripCoverMeta(meta);
      return json({
        ok: true,
        cached: true,
        coverImageUrl: cached.coverImageUrl,
        coverStatus: "ready",
        model: cached.coverModel || null,
      });
    }

    if (!isAiGatewayConfigured()) {
      return json(
        { ok: false, error: "ai_gateway_unconfigured", message: "AI Gateway is not configured" },
        503,
      );
    }
    if (!isTravisAssetsConfigured()) {
      return json(
        {
          ok: false,
          error: "storage_unconfigured",
          message: "Supabase Storage (travis-assets) is not configured",
        },
        503,
      );
    }
    if (!(trip.destination || "").trim()) {
      return json({ ok: false, error: "missing_destination" }, 400);
    }

    if (!internal) {
      await withRateLimit(
        { name: `trip-cover:${trip.id}`, maxRequests: 5, windowMs: 60 * 60_000 },
        async () => undefined,
      );
    }

    if (runAsync) {
      after(async () => {
        try {
          await generateAndCacheTripCover(db, trip, { force });
        } catch (error) {
          console.error("[travis/trips/generate-cover/async]", error);
        }
      });
      return json({ ok: true, queued: true, coverStatus: "generating", slug: trip.slug }, 202);
    }

    const result = await generateAndCacheTripCover(db, trip, { force });
    if (!result.ok) {
      if (result.reason === "in_progress") {
        return json({ ok: true, queued: true, coverStatus: "generating", slug: trip.slug }, 202);
      }
      console.warn("[travis/trips/generate-cover]", result.reason, result.detail);
      return json({ ok: false, error: result.reason }, 502);
    }

    return json({
      ok: true,
      cached: result.cached,
      coverImageUrl: result.coverImageUrl,
      coverStatus: "ready",
      model: result.model || null,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return json({ ok: false, error: "Too many cover generations. Try again later." }, 429);
    }
    console.error("[travis/trips/generate-cover]", error);
    return json({ ok: false, error: "Failed to generate trip cover" }, 500);
  }
}
