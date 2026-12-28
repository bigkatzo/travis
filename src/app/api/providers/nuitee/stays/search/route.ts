import { connection } from "next/server";
import { isNuiteeConfigured, searchStays } from "@/lib/providers/nuitee";
import {
  providerBadRequest,
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

type SearchBody = {
  checkin?: string;
  checkout?: string;
  currency?: string;
  adults?: number;
  hotelIds?: string[];
  cityName?: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  radius?: number;
  placeId?: string;
  limit?: number;
  minRatesOnly?: boolean;
};

/**
 * POST /api/providers/nuitee/stays/search
 * Hotel rates with structured cancellationPolicies and refundableDelta.
 */
export async function POST(req: Request) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.providers);
  if (limited) return limited;


  if (!isNuiteeConfigured()) {
    return providerUnavailable(
      "nuitee",
      "NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured",
    );
  }

  let body: SearchBody;
  try {
    body = (await req.json()) as SearchBody;
  } catch {
    return providerBadRequest("Invalid JSON body");
  }

  const checkin = body.checkin?.trim();
  const checkout = body.checkout?.trim();
  if (!checkin || !checkout) {
    return providerBadRequest("checkin and checkout required (YYYY-MM-DD)");
  }

  const hasLocation =
    Boolean(body.hotelIds?.length) ||
    Boolean(body.cityName) ||
    Boolean(body.placeId) ||
    (typeof body.latitude === "number" && typeof body.longitude === "number");

  if (!hasLocation) {
    return providerBadRequest(
      "Provide hotelIds, cityName, placeId, or latitude/longitude",
    );
  }

  try {
    const stays = await searchStays({
      checkin,
      checkout,
      currency: body.currency,
      adults: body.adults,
      hotelIds: body.hotelIds,
      cityName: body.cityName,
      countryCode: body.countryCode,
      latitude: body.latitude,
      longitude: body.longitude,
      radius: body.radius,
      placeId: body.placeId,
      limit: body.limit,
      minRatesOnly: body.minRatesOnly,
    });
    return providerOk({ provider: "nuitee", stays, count: stays.length });
  } catch (error) {
    return providerError("nuitee", error);
  }
}
