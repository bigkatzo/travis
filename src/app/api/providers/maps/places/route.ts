import { connection, type NextRequest } from "next/server";
import { isGoogleMapsConfigured, searchPlaces } from "@/lib/providers/maps";
import {
  providerBadRequest,
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

/**
 * GET /api/providers/maps/places?q=...&lat=...&lng=...
 */
export async function GET(req: NextRequest) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.providers);
  if (limited) return limited;


  if (!isGoogleMapsConfigured()) {
    return providerUnavailable("googleMaps", "GOOGLE_MAPS_API_KEY not configured");
  }

  const q = req.nextUrl.searchParams.get("q")?.trim();
  if (!q) {
    return providerBadRequest("q query param required");
  }

  const latRaw = req.nextUrl.searchParams.get("lat");
  const lngRaw = req.nextUrl.searchParams.get("lng");

  try {
    const places = await searchPlaces({
      q,
      lat: latRaw ? Number(latRaw) : undefined,
      lng: lngRaw ? Number(lngRaw) : undefined,
    });
    return providerOk({ provider: "googleMaps", places, count: places.length });
  } catch (error) {
    return providerError("googleMaps", error);
  }
}
