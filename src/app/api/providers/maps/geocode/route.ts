import { connection, type NextRequest } from "next/server";
import {
  geocode,
  isGoogleMapsConfigured,
  isMapboxConfigured,
} from "@/lib/providers/maps";
import {
  providerBadRequest,
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";

/**
 * GET /api/providers/maps/geocode?address=... or ?lat=...&lng=...
 */
export async function GET(req: NextRequest) {
  await connection();

  if (!isGoogleMapsConfigured() && !isMapboxConfigured()) {
    return providerUnavailable(
      "maps",
      "GOOGLE_MAPS_API_KEY / MAPBOX_ACCESS_TOKEN not configured",
    );
  }

  const address = req.nextUrl.searchParams.get("address")?.trim();
  const latRaw = req.nextUrl.searchParams.get("lat");
  const lngRaw = req.nextUrl.searchParams.get("lng");
  const lat = latRaw ? Number(latRaw) : undefined;
  const lng = lngRaw ? Number(lngRaw) : undefined;

  if (!address && (lat === undefined || lng === undefined)) {
    return providerBadRequest("address or lat/lng required");
  }

  try {
    const results = await geocode({ address, lat, lng });
    return providerOk({
      provider: isGoogleMapsConfigured() ? "googleMaps" : "mapbox",
      results,
      count: results.length,
    });
  } catch (error) {
    return providerError("maps", error);
  }
}
