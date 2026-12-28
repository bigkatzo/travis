import { connection, type NextRequest, NextResponse } from "next/server";
import { isGoogleMapsConfigured } from "@/lib/providers/env";
import { fetchGooglePlacePhotoBytes } from "@/lib/providers/place-photos";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

/**
 * GET /api/maps/place-photo?name=places%2F...%2Fphotos%2F...&w=800
 * Proxies Google Places photos so GOOGLE_MAPS_API_KEY never reaches the client.
 */
export async function GET(req: NextRequest) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.providers);
  if (limited) return limited;

  if (!isGoogleMapsConfigured()) {
    return NextResponse.json(
      { ok: false, error: "GOOGLE_MAPS_API_KEY not configured" },
      { status: 503 },
    );
  }

  const name = req.nextUrl.searchParams.get("name")?.trim();
  // Google Places v1 photo resource names are commonly 450-500+ chars.
  if (!name || name.length > 1500) {
    return NextResponse.json(
      { ok: false, error: "name query param required" },
      { status: 400 },
    );
  }

  // Reject anything that looks like an open URL fetch.
  if (/^https?:/i.test(name) || name.includes("..")) {
    return NextResponse.json({ ok: false, error: "invalid photo name" }, { status: 400 });
  }

  const wRaw = Number(req.nextUrl.searchParams.get("w") || "800");
  const maxWidthPx = Number.isFinite(wRaw) ? wRaw : 800;

  const photo = await fetchGooglePlacePhotoBytes({
    photoName: name,
    maxWidthPx,
  });

  if (!photo) {
    return NextResponse.json(
      { ok: false, error: "Photo unavailable" },
      { status: 404 },
    );
  }

  return new NextResponse(photo.bytes, {
    status: 200,
    headers: {
      "Content-Type": photo.contentType,
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
}
