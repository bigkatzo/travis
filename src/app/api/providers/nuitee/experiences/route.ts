import { connection, type NextRequest } from "next/server";
import { isNuiteeConfigured, searchExperiences } from "@/lib/providers/nuitee";
import {
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

/**
 * GET /api/providers/nuitee/experiences
 * Tours / experiences search.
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

  const sp = req.nextUrl.searchParams;
  const lat = sp.get("lat");
  const lng = sp.get("lng");
  const radiusKm = sp.get("radiusKm");
  const limit = sp.get("limit");

  try {
    const experiences = await searchExperiences({
      language: sp.get("language") ?? "en",
      currency: sp.get("currency") ?? "USD",
      textSearch: sp.get("q") ?? sp.get("textSearch") ?? undefined,
      latitude: lat ? Number(lat) : undefined,
      longitude: lng ? Number(lng) : undefined,
      radiusKm: radiusKm ? Number(radiusKm) : undefined,
      limit: limit ? Number(limit) : 20,
    });
    return providerOk({
      provider: "nuitee",
      experiences,
      count: experiences.length,
    });
  } catch (error) {
    return providerError("nuitee", error);
  }
}
