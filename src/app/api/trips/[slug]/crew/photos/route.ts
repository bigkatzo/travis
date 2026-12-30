import { connection, type NextRequest, NextResponse } from "next/server";
import { loadCrewPhotoContext } from "../_context";
import { listCrewPhotoTravelers } from "@/lib/trips/crew-avatars";

const HEADERS = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEADERS });

/** GET /api/trips/[slug]/crew/photos: captain-only list of traveler profiles for photo chips. */
export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await context.params;
  const ctx = await loadCrewPhotoContext(request, slug);
  if ("error" in ctx) return json({ ok: false, error: ctx.error }, ctx.error === "not_found" ? 404 : 503);
  if (!ctx.member) return json({ ok: false, error: "Join this trip first" }, 401);
  if (ctx.member.role !== "captain") return json({ ok: true, captain: false, travelers: [], offer: false });
  const meta = (ctx.trip.metadata || {}) as Record<string, unknown>;
  const travelers = await listCrewPhotoTravelers(ctx.db, ctx.trip);
  return json({ ok: true, captain: true, crewProfiles: Boolean(meta.crewProfiles), travelers });
}

