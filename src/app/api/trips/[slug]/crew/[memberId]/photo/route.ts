import { connection, type NextRequest, NextResponse } from "next/server";
import { loadCrewPhotoContext } from "../../_context";
import { CREW_PHOTO_MAX_BYTES, removeCrewPhoto, setCrewPhoto } from "@/lib/trips/crew-avatars";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

export const maxDuration = 180;
const HEADERS = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEADERS });

type Params = { params: Promise<{ slug: string; memberId: string }> };

async function captainContext(request: NextRequest, context: Params) {
  const { slug, memberId } = await context.params;
  const ctx = await loadCrewPhotoContext(request, slug);
  if ("error" in ctx) return { response: json({ ok: false, error: ctx.error }, ctx.error === "not_found" ? 404 : 503) };
  if (!ctx.member) return { response: json({ ok: false, error: "Join this trip first" }, 401) };
  if (ctx.member.role !== "captain") return { response: json({ ok: false, error: "Only the Captain can add traveler photos" }, 403) };
  return { ctx, memberId };
}

/** POST multipart { photo } : captain uploads a traveler photo and gets the illustrated avatar. */
export async function POST(request: NextRequest, context: Params) {
  await connection();
  const limited = await enforceIpRateLimit(request, RATE_LIMITS.aiChat);
  if (limited) return limited;
  const loaded = await captainContext(request, context);
  if ("response" in loaded) return loaded.response;
  const form = await request.formData().catch(() => null);
  const file = form?.get("photo");
  if (!file || typeof file === "string") return json({ ok: false, error: "Choose a photo first" }, 400);
  if (file.size > CREW_PHOTO_MAX_BYTES) return json({ ok: false, error: "That photo is too large" }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const result = await setCrewPhoto(loaded.ctx.db, loaded.ctx.trip, loaded.memberId, bytes);
    if (!result.ok) return json({ ok: false, error: result.error }, result.status);
    return json({ ok: true, memberId: result.memberId, avatarUrl: result.avatarUrl });
  } catch (error) {
    console.error("[travis/crew-photo]", error instanceof Error ? error.message : error);
    return json({ ok: false, error: "Couldn't create the avatar right now. Try again." }, 502);
  }
}

/** DELETE: remove the traveler's photo and illustrated avatar. */
export async function DELETE(request: NextRequest, context: Params) {
  await connection();
  const loaded = await captainContext(request, context);
  if ("response" in loaded) return loaded.response;
  const removed = await removeCrewPhoto(loaded.ctx.db, loaded.ctx.trip, loaded.memberId);
  return json({ ok: true, removed });
}
