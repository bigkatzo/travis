import { connection, type NextRequest } from "next/server";
import {
  getMapPins,
  isGoogleMapsConfigured,
  isMapboxConfigured,
} from "@/lib/providers/maps";
import { isNuiteeConfigured } from "@/lib/providers/env";
import {
  providerBadRequest,
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

/**
 * GET /api/providers/maps/pins?city=...&tripSlug=...&checkin=...&checkout=...
 * Unified pin / GeoJSON payload for /map and Explore (no server secrets).
 */
export async function GET(req: NextRequest) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.providers);
  if (limited) return limited;


  if (
    !isGoogleMapsConfigured() &&
    !isMapboxConfigured() &&
    !isNuiteeConfigured()
  ) {
    return providerUnavailable(
      "maps",
      "GOOGLE_MAPS_API_KEY / MAPBOX_ACCESS_TOKEN / NUITEE_* not configured",
    );
  }

  const city = req.nextUrl.searchParams.get("city")?.trim();
  if (!city) {
    return providerBadRequest("city query param required");
  }

  try {
    const payload = await getMapPins({
      city,
      tripSlug: req.nextUrl.searchParams.get("tripSlug")?.trim() || undefined,
      checkin: req.nextUrl.searchParams.get("checkin")?.trim() || undefined,
      checkout: req.nextUrl.searchParams.get("checkout")?.trim() || undefined,
    });
    return providerOk({
      provider: "maps",
      city,
      ...payload,
    });
  } catch (error) {
    return providerError("maps", error);
  }
}
