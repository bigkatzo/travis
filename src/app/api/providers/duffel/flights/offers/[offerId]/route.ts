import { connection } from "next/server";
import { getFlightOffer, isDuffelConfigured } from "@/lib/providers/duffel";
import {
  providerBadRequest,
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

type RouteContext = { params: Promise<{ offerId: string }> };

/**
 * GET /api/providers/duffel/flights/offers/[offerId]
 * Full offer details with available ancillaries/bags.
 */
export async function GET(req: Request, context: RouteContext) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.providers);
  if (limited) return limited;


  if (!isDuffelConfigured()) {
    return providerUnavailable(
      "duffel",
      "DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured",
    );
  }

  const { offerId } = await context.params;
  if (!offerId?.trim()) {
    return providerBadRequest("offerId required");
  }

  try {
    const offer = await getFlightOffer(offerId.trim());
    return providerOk({ provider: "duffel", offer });
  } catch (error) {
    return providerError("duffel", error);
  }
}
