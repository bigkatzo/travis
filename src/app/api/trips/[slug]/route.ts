import { connection } from "next/server";
import { type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { MADRID_SHARE_CODE, codesMatch } from "@/lib/share-code";
import { resolveTripActor } from "@/lib/trips/actor";
import { loadTripExploreBySlug } from "@/lib/trips/persist";

const HEADERS = { "Cache-Control": "no-store" };

/**
 * GET /api/trips/[slug]
 * Resolve a trip by slug / share code and return metadata, members, and
 * explore_items (plus live Explore UI payloads for ranked buckets).
 *
 * Keeps the `[slug]` dynamic segment name so it coexists with
 * `/api/trips/[slug]/ledger` and `/api/trips/[slug]/claim`.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();

  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) {
    return NextResponse.json(
      { ok: false, error: "Missing trip slug" },
      { status: 400, headers: HEADERS },
    );
  }

  // Madrid demo stays on static plan data.js; do not 404 or invent a DB row.
  if (codesMatch(slug, MADRID_SHARE_CODE) || slug.toLowerCase() === "rafa-maia-madrid-2027") {
    return NextResponse.json(
      {
        ok: true,
        demo: true,
        slug: MADRID_SHARE_CODE,
        message: "Canonical Madrid demo uses static Explore data",
      },
      { status: 200, headers: HEADERS },
    );
  }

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

  try {
    const { userId, guest } = await resolveTripActor(request);
    const payload = await loadTripExploreBySlug(requireDb(), slug, [userId, guest?.guestId]);
    if (!payload) {
      return NextResponse.json(
        { ok: false, error: "Trip not found" },
        { status: 404, headers: HEADERS },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        configured: true,
        demo: false,
        ...payload,
      },
      { status: 200, headers: HEADERS },
    );
  } catch (error) {
    console.error("[travis/trips/get]", error);
    return NextResponse.json(
      { ok: false, error: "Failed to load trip" },
      { status: 500, headers: HEADERS },
    );
  }
}
