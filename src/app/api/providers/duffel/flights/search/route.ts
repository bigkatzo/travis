import { connection } from "next/server";
import {
  isDuffelConfigured,
  searchFlights,
  type DuffelCabinClass,
  type FlightSearchInput,
} from "@/lib/providers/duffel";
import {
  providerBadRequest,
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

type SearchBody = {
  slices?: Array<{
    origin?: string;
    destination?: string;
    departureDate?: string;
  }>;
  passengers?: Array<{ type?: string; age?: number }>;
  cabinClass?: string;
  maxConnections?: number;
};

const CABINS = new Set(["economy", "premium_economy", "business", "first"]);
const PAX = new Set(["adult", "child", "infant_without_seat"]);

/**
 * POST /api/providers/duffel/flights/search
 * Creates a Duffel offer request and returns normalized fare offers
 * (including refund/change conditions).
 */
export async function POST(req: Request) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.providers);
  if (limited) return limited;


  if (!isDuffelConfigured()) {
    return providerUnavailable(
      "duffel",
      "DUFFEL_API_KEY / DUFFEL_ACCESS_TOKEN / DUFFEL_TEST_API_KEY not configured",
    );
  }

  let body: SearchBody;
  try {
    body = (await req.json()) as SearchBody;
  } catch {
    return providerBadRequest("Invalid JSON body");
  }

  const slices = (body.slices ?? [])
    .map((slice) => ({
      origin: (slice.origin ?? "").trim().toUpperCase(),
      destination: (slice.destination ?? "").trim().toUpperCase(),
      departureDate: (slice.departureDate ?? "").trim(),
    }))
    .filter((s) => s.origin && s.destination && s.departureDate);

  if (!slices.length) {
    return providerBadRequest("slices with origin, destination, departureDate required");
  }

  const passengers = (body.passengers ?? [{ type: "adult" }])
    .map((p) => {
      const age =
        typeof p.age === "number" && Number.isFinite(p.age) && p.age >= 0 && p.age <= 110
          ? Math.round(p.age)
          : undefined;
      const type = typeof p.type === "string" && p.type.trim() ? p.type.trim() : undefined;
      if (age !== undefined && age < 18) {
        return { age };
      }
      if (type && PAX.has(type)) {
        return { type: type as "adult" | "child" | "infant_without_seat", ...(age !== undefined ? { age } : {}) };
      }
      if (age !== undefined) {
        return { type: "adult" as const, age };
      }
      return null;
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  if (!passengers.length) {
    return providerBadRequest("At least one valid passenger type required");
  }

  const cabinClass =
    body.cabinClass && CABINS.has(body.cabinClass)
      ? (body.cabinClass as DuffelCabinClass)
      : "economy";

  try {
    const offers = await searchFlights({
      slices,
      passengers,
      cabinClass,
      maxConnections: body.maxConnections,
    });
    return providerOk({ provider: "duffel", offers, count: offers.length });
  } catch (error) {
    return providerError("duffel", error);
  }
}
