/**
 * POST /api/trips/[slug]/guide-scan
 * Live-trip guide URL scan via the browsing capability.
 * Madrid demo keeps client-side stubs; this route is for LIVE_EXPLORE only.
 * Requires a signed-in trip member.
 */

import { connection } from "next/server";
import { NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { scanGuideUrl } from "@/lib/browse";
import { MADRID_SHARE_CODE, codesMatch } from "@/lib/share-code";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import {
  findTripMembership,
  resolveTripBySlugOrId,
} from "@/lib/trips/access";

const HEADERS = { "Cache-Control": "no-store" };

type Body = {
  url?: string;
  target?: "activities" | "stays" | "food";
};

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();

  const limited = await enforceIpRateLimit(request, RATE_LIMITS.providers);
  if (limited) return limited;

  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) {
    return NextResponse.json(
      { ok: false, error: "slug required" },
      { status: 400, headers: HEADERS },
    );
  }

  // Madrid demo stays on client stubs; never hit browse for the demo code.
  if (codesMatch(slug, MADRID_SHARE_CODE)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Madrid demo uses local guide stubs. Open a live trip to scan URLs.",
        demo: true,
      },
      { status: 400, headers: HEADERS },
    );
  }

  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const session = await getAuth().api.getSession({ headers: request.headers });
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Sign in required" },
      { status: 401, headers: HEADERS },
    );
  }

  const db = requireDb();
  const trip = await resolveTripBySlugOrId(db, slug);
  if (!trip) {
    return NextResponse.json(
      { ok: false, error: "Trip not found" },
      { status: 404, headers: HEADERS },
    );
  }

  const member = await findTripMembership(db, trip.id, userId);
  if (!member) {
    return NextResponse.json(
      { ok: false, error: "Trip membership required" },
      { status: 403, headers: HEADERS },
    );
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400, headers: HEADERS },
    );
  }

  const url = body.url?.trim();
  if (!url) {
    return NextResponse.json(
      { ok: false, error: "url is required" },
      { status: 400, headers: HEADERS },
    );
  }

  const result = await scanGuideUrl({
    url,
    destination: trip.destination || undefined,
    target: body.target,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: result.error || "Scan failed",
        sourceUrl: result.sourceUrl,
        badge: result.badge,
        pageStatus: result.page?.status,
        costMicrocents: result.costMicrocents,
        latencyMs: result.latencyMs,
      },
      { status: 422, headers: HEADERS },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      sourceUrl: result.sourceUrl,
      badge: result.badge,
      places: result.places.map((p) => ({
        name: p.name,
        kind: p.kind,
        area: p.area || trip.destination || "",
        note: p.note || `From ${result.badge}`,
        guideBadge: result.badge,
        fromGuide: true,
        guideSourceUrl: result.sourceUrl,
        consensusScore: p.consensusScore,
      })),
      costMicrocents: result.costMicrocents,
      latencyMs: result.latencyMs,
      pageStatus: result.page?.status,
      via: result.page?.via,
    },
    { status: 200, headers: HEADERS },
  );
}
