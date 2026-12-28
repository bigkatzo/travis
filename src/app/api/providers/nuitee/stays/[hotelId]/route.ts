import { connection } from "next/server";
import { getHotelDetails, isNuiteeConfigured } from "@/lib/providers/nuitee";
import {
  providerBadRequest,
  providerError,
  providerOk,
  providerUnavailable,
} from "@/lib/providers/responses";

type RouteContext = { params: Promise<{ hotelId: string }> };

/**
 * GET /api/providers/nuitee/stays/[hotelId]
 * Hotel details + reviews (sentiment).
 */
export async function GET(_req: Request, context: RouteContext) {
  await connection();

  if (!isNuiteeConfigured()) {
    return providerUnavailable(
      "nuitee",
      "NUITEE_API_KEY / NUITEE_SANDBOX_API_KEY not configured",
    );
  }

  const { hotelId } = await context.params;
  if (!hotelId?.trim()) {
    return providerBadRequest("hotelId required");
  }

  try {
    const details = await getHotelDetails(hotelId.trim());
    return providerOk({ provider: "nuitee", hotelId: hotelId.trim(), ...details });
  } catch (error) {
    return providerError("nuitee", error);
  }
}
