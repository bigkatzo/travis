import { connection, type NextRequest, NextResponse } from "next/server";
import { loadCrewPhotoContext } from "../_context";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import { listCrewDetails, saveCrewDetails, type CrewDetailPatch } from "@/lib/trips/crew-details";

const HEADERS = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEADERS });

/** GET /api/trips/[slug]/crew/details: captain-only traveler profiles for the crew step. */
export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await context.params;
  const ctx = await loadCrewPhotoContext(request, slug);
  if ("error" in ctx) return json({ ok: false, error: ctx.error }, ctx.error === "not_found" ? 404 : 503);
  if (!ctx.member) return json({ ok: false, error: "Join this trip first" }, 401);
  if (ctx.member.role !== "captain") return json({ ok: false, error: "Only the Captain can edit the crew" }, 403);
  const travelers = await listCrewDetails(ctx.db, ctx.trip);
  return json({
    ok: true,
    slug: ctx.trip.slug,
    title: ctx.trip.title,
    travelers,
  });
}

/** PATCH /api/trips/[slug]/crew/details: captain saves names, descriptions, socials and phones. */
export async function PATCH(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await context.params;
  const ctx = await loadCrewPhotoContext(request, slug);
  if ("error" in ctx) return json({ ok: false, error: ctx.error }, ctx.error === "not_found" ? 404 : 503);
  if (!ctx.member) return json({ ok: false, error: "Join this trip first" }, 401);
  if (ctx.member.role !== "captain") return json({ ok: false, error: "Only the Captain can edit the crew" }, 403);
  const body = (await request.json().catch(() => null)) as { travelers?: unknown } | null;
  const patches = Array.isArray(body?.travelers)
    ? body!.travelers.filter((t): t is CrewDetailPatch => Boolean(t && typeof t === "object" && typeof (t as CrewDetailPatch).memberId === "string")).slice(0, 50)
    : [];
  await saveCrewDetails(ctx.db, ctx.trip.id, patches);
  const fresh = await resolveTripBySlugOrId(ctx.db, ctx.trip.id);
  const travelers = await listCrewDetails(ctx.db, fresh || ctx.trip);
  return json({ ok: true, travelers });
}
