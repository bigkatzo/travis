import { connection, NextResponse } from "next/server";
import { isUpstashConfigured } from "@/lib/cache/redis";
import {
  isDuffelConfigured,
  isGoogleMapsConfigured,
  isMapboxConfigured,
  isNuiteeConfigured,
  isTravalaConfigured,
  getPublicMapboxToken,
} from "@/lib/providers/env";

const HEADERS = { "Cache-Control": "no-store" };

/**
 * GET /api/providers/health
 * Returns which Step 2 providers are configured (booleans only, never secrets).
 */
export async function GET() {
  await connection();

  return NextResponse.json(
    {
      ok: true,
      providers: {
        duffel: isDuffelConfigured(),
        nuitee: isNuiteeConfigured(),
        travala: isTravalaConfigured(),
        googleMaps: isGoogleMapsConfigured(),
        mapbox: isMapboxConfigured(),
        upstashRedis: isUpstashConfigured(),
        publicMapbox: Boolean(getPublicMapboxToken()),
      },
    },
    { headers: HEADERS },
  );
}
