import { connection, type NextRequest } from "next/server";
import { getSeatMaps, isDuffelConfigured } from "@/lib/providers/duffel";
import {
  providerBadRequest,
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

/**
 * GET /api/providers/duffel/flights/seat-maps?offerId=...
 */
export async function GET(req: NextRequest) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.providers);
  if (limited) return limited;


  if (!isDuffelConfigured()) {
    return providerUnavailable(
      "duffel",
      "DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured",
    );
  }

  const offerId = req.nextUrl.searchParams.get("offerId")?.trim();
  if (!offerId) {
    return providerBadRequest("offerId query param required");
  }

  try {
    const seatMaps = await getSeatMaps(offerId);
    return providerOk({ provider: "duffel", offerId, seatMaps });
  } catch (error) {
    return providerError("duffel", error);
  }
}
