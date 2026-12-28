import { after, connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import {
  findActorMembership,
  resolveTripActor,
} from "@/lib/trips/membership";
import {
  generateAndCacheTripCover,
  hasCachedAiCover,
  readTripCoverMeta,
} from "@/lib/media/trip-cover";
import { isAiGatewayConfigured } from "@/lib/ai/gateway";
import { isTravisAssetsConfigured } from "@/lib/media/storage";

const HEADERS = { "Cache-Control": "no-store" };

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}

function isInternalRequest(request: NextRequest): boolean {
  const secret = process.env.TRAVIS_INTERNAL_API_SECRET?.trim();
  if (!secret) return false;
  const header =
    request.headers.get("x-travis-internal") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  return Boolean(header && header === secret);
}

/**
 * POST /api/trips/[slug]/generate-cover
 * Captain / member / server-internal: generate & cache bespoke cover art.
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

  if (!isDatabaseConfigured()) {
    return json(
      { ok: false, configured: false, error: "Database is not configured" },
      503,
    );
  }

  let body: { force?: boolean; async?: boolean } = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object") {
      body = parsed as { force?: boolean; async?: boolean };
    }
  } catch {
    /* empty body is fine */
  }

  const force = body.force === true;
  const runAsync = body.async === true;
  const internal = isInternalRequest(request);

  try {
    const db = requireDb();
    const trip = await resolveTripBySlugOrId(db, slug);
    if (!trip) return json({ ok: false, error: "Trip not found" }, 404);

    if (!internal) {
      const { actor, rawGuest } = await resolveTripActor(request);
      const membership = await findActorMembership(db, trip.id, actor, rawGuest);
      if (!membership) {
        return json({ ok: false, error: "Sign in or join this trip first" }, 401);
      }
      if (membership.role !== "captain" && actor?.kind !== "user") {
        // Guests who are not captain cannot force-regenerate.
        if (force) {
          return json({ ok: false, error: "Only the Captain can regenerate the cover" }, 403);
        }
      }
    }

    const meta = (trip.metadata || {}) as Record<string, unknown>;
    if (!force && hasCachedAiCover(meta)) {
      const cached = readTripCoverMeta(meta);
      return json({
        ok: true,
        cached: true,
        coverImageUrl: cached.coverImageUrl,
        coverStatus: cached.coverStatus || "ready",
        model: cached.coverModel || null,
      });
    }

    if (!isAiGatewayConfigured()) {
      return json(
        {
          ok: false,
          error: "ai_gateway_unconfigured",
          message: "AI Gateway is not configured",
        },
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

    if (runAsync) {
      after(async () => {
        await generateAndCacheTripCover(db, trip, { force });
      });
      return json({
        ok: true,
        queued: true,
        coverStatus: "generating",
        slug: trip.slug,
      });
    }

    const result = await generateAndCacheTripCover(db, trip, { force });
    if (!result.ok) {
      const status =
        result.reason === "missing_destination"
          ? 400
          : result.reason === "ai_gateway_unconfigured" ||
              result.reason === "storage_unconfigured"
            ? 503
            : 500;
      return json(
        {
          ok: false,
          error: result.reason,
          detail: result.detail,
        },
        status,
      );
    }

    return json({
      ok: true,
      cached: result.cached,
      coverImageUrl: result.coverImageUrl,
      coverStatus: "ready",
      model: result.model || null,
      prompt: result.prompt || null,
    });
  } catch (error) {
    console.error("[travis/trips/generate-cover]", error);
    return json({ ok: false, error: "Failed to generate trip cover" }, 500);
  }
}
