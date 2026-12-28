import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { createBookingHold } from "@/lib/payments/booking-flow";
import { isStripeConfigured, type BookingProvider, type BookingType } from "@/lib/payments/stripe";
import {
  paymentsBadRequest,
  paymentsError,
  paymentsOk,
  paymentsUnauthorized,
  paymentsUnavailable,
} from "@/lib/payments/responses";

const PROVIDERS = new Set<BookingProvider>(["duffel", "nuitee", "travala", "direct"]);
const BOOKING_TYPES = new Set<BookingType>(["flight", "stay", "experience", "esim", "car"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = {
  tripId?: unknown;
  amountCents?: unknown;
  currency?: unknown;
  provider?: unknown;
  bookingType?: unknown;
  providerOrderId?: unknown;
  cancellationPolicyJson?: unknown;
  metadataJson?: unknown;
  refundableUntil?: unknown;
  description?: unknown;
};

/**
 * POST /api/payments/booking-intent
 * Creates a manual-capture PaymentIntent hold + pending_auth booking row.
 */
export async function POST(request: NextRequest) {
  await connection();

  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return paymentsUnavailable("Database auth is not configured");
  }
  if (!isStripeConfigured()) {
    return paymentsUnavailable("Stripe is not configured");
  }

  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session?.user?.id) return paymentsUnauthorized();

    const body = (await request.json()) as Body;
    const tripId = typeof body.tripId === "string" ? body.tripId : "";
    if (!UUID_RE.test(tripId)) return paymentsBadRequest("tripId must be a UUID");

    const provider = body.provider;
    if (typeof provider !== "string" || !PROVIDERS.has(provider as BookingProvider)) {
      return paymentsBadRequest("provider must be duffel|nuitee|travala|direct");
    }

    const bookingType = body.bookingType;
    if (typeof bookingType !== "string" || !BOOKING_TYPES.has(bookingType as BookingType)) {
      return paymentsBadRequest("bookingType must be flight|stay|experience|esim|car");
    }

    const result = await createBookingHold(requireDb(), {
      tripId,
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      amountCents: body.amountCents as number,
      currency: body.currency as string,
      provider: provider as BookingProvider,
      bookingType: bookingType as BookingType,
      providerOrderId:
        typeof body.providerOrderId === "string" ? body.providerOrderId : null,
      cancellationPolicyJson:
        body.cancellationPolicyJson && typeof body.cancellationPolicyJson === "object"
          ? (body.cancellationPolicyJson as Record<string, unknown>)
          : {},
      metadataJson:
        body.metadataJson && typeof body.metadataJson === "object"
          ? (body.metadataJson as Record<string, unknown>)
          : {},
      refundableUntil:
        typeof body.refundableUntil === "string" ? new Date(body.refundableUntil) : null,
      description: typeof body.description === "string" ? body.description : undefined,
    });

    return paymentsOk({
      bookingId: result.bookingId,
      paymentIntentId: result.paymentIntentId,
      clientSecret: result.clientSecret,
    });
  } catch (error) {
    return paymentsError(error, "Failed to create booking PaymentIntent");
  }
}
