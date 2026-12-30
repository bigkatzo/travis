import { connection, type NextRequest, NextResponse } from "next/server";
import { loadCrewPhotoContext } from "../../_context";
import { crewAvatarHiddenForViewer, readCrewAvatar } from "@/lib/trips/crew-avatars";


/**
 * GET /api/trips/[slug]/crew/[memberId]/avatar
 * Serves only the illustrated avatar from private storage. The original photo is
 * never served. Visible to anyone holding the share link (the picker shows it
 * before joining), except surprise travelers, whose avatar only the captain sees.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ slug: string; memberId: string }> }) {
  await connection();
  const { slug, memberId } = await context.params;
  const ctx = await loadCrewPhotoContext(request, slug);
  const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if ("error" in ctx) return notFound();
  const viewer = ctx.member ? { id: ctx.member.id, role: ctx.member.role } : null;
  if (crewAvatarHiddenForViewer(ctx.trip, memberId, viewer)) return notFound();
  const bytes = await readCrewAvatar(ctx.trip, memberId);
  if (!bytes) return notFound();
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
