import { connection, type NextRequest, NextResponse } from "next/server";
import {
  getMapboxAccessToken,
  isMapboxConfigured,
} from "@/lib/providers/env";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

/**
 * GET /api/maps/static?center=lng,lat&zoom=11&w=720&h=360&pin=lng,lat,1&pin=...
 * Proxies Mapbox Static Images so MAPBOX_ACCESS_TOKEN never reaches the client.
 */
export async function GET(req: NextRequest) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.providers);
  if (limited) return limited;

  if (!isMapboxConfigured()) {
    return NextResponse.json(
      { ok: false, error: "MAPBOX_ACCESS_TOKEN not configured" },
      { status: 503 },
    );
  }

  const token = getMapboxAccessToken()!;
  const sp = req.nextUrl.searchParams;
  const center = sp.get("center")?.trim() || "-43.2,-22.95";
  const zoomRaw = Number(sp.get("zoom") || "11");
  const zoom = Number.isFinite(zoomRaw) ? Math.min(16, Math.max(1, zoomRaw)) : 11;
  const wRaw = Number(sp.get("w") || "720");
  const hRaw = Number(sp.get("h") || "360");
  const width = Math.min(1280, Math.max(200, Number.isFinite(wRaw) ? wRaw : 720));
  const height = Math.min(1280, Math.max(120, Number.isFinite(hRaw) ? hRaw : 360));

  const pins = sp.getAll("pin");
  const overlays: string[] = [];
  pins.forEach((pin, index) => {
    const [lngRaw, latRaw, labelRaw] = pin.split(",");
    const lng = Number(lngRaw);
    const lat = Number(latRaw);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    const label = (labelRaw || String(index + 1)).replace(/[^a-zA-Z0-9]/g, "").slice(0, 2) || String(index + 1);
    // pin-l-LABEL+073B30(lng,lat)
    overlays.push(`pin-l-${encodeURIComponent(label)}+073B30(${lng},${lat})`);
  });

  // Mapbox Static Images path segments require literal commas in lon,lat
  // and overlay lists. Never encode "," to %2C in the path.
  const centerSafe = center.replace(/\s+/g, "");
  const overlayPath = overlays.length ? `${overlays.join(",")}/` : "";
  const url =
    `https://api.mapbox.com/styles/v1/mapbox/light-v11/static/` +
    `${overlayPath}${centerSafe},${zoom},0/` +
    `${width}x${height}@2x?access_token=${encodeURIComponent(token)}`;

  // Mapbox token URL allowlist requires a matching Referer (travis.run).
  const refererBase = (process.env.BETTER_AUTH_URL || "https://travis.run").replace(
    /\/+$/,
    "",
  );
  const referer = `${refererBase}/`;

  try {
    const upstream = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "image/*",
        Referer: referer,
      },
      cache: "force-cache",
    });
    if (!upstream.ok) {
      return NextResponse.json(
        { ok: false, error: "Mapbox static image failed" },
        { status: 502 },
      );
    }
    const bytes = await upstream.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "image/png",
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Mapbox static image unavailable" },
      { status: 502 },
    );
  }
}
