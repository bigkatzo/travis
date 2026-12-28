import { connection, type NextRequest } from "next/server";
import { isNuiteeConfigured, listEsimPackages } from "@/lib/providers/nuitee";
import {
  providerBadRequest,
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

/**
 * GET /api/providers/nuitee/esim?destination=ES
 * eSIMply packages by destination code.
 */
export async function GET(req: NextRequest) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.providers);
  if (limited) return limited;


  if (!isNuiteeConfigured()) {
    return providerUnavailable(
      "nuitee",
      "NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured",
    );
  }

  const destination =
    req.nextUrl.searchParams.get("destination")?.trim() ||
    req.nextUrl.searchParams.get("destinationCode")?.trim();

  if (!destination) {
    return providerBadRequest("destination (ISO2) query param required");
  }

  try {
    const packages = await listEsimPackages(destination);
    return providerOk({
      provider: "nuitee",
      destination: destination.toUpperCase(),
      packages,
      count: packages.length,
    });
  } catch (error) {
    return providerError("nuitee", error);
  }
}
