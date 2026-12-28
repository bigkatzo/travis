import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { releaseBookingHold } from "@/lib/payments/booking-flow";
import { isStripeConfigured } from "@/lib/payments/stripe";
import {
  paymentsBadRequest,
  paymentsError,
  paymentsForbidden,
  paymentsNotFound,
  paymentsOk,
  paymentsUnauthorized,
  paymentsUnavailable,
} from "@/lib/payments/responses";
import { assertBookingMutator } from "@/lib/trips/access";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/payments/release
 * Cancels an uncaptured PaymentIntent when the supplier booking fails.
 * Requires booking owner or trip Captain.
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

    const body = (await request.json()) as { bookingId?: unknown };
    const bookingId = typeof body.bookingId === "string" ? body.bookingId : "";
    if (!UUID_RE.test(bookingId)) return paymentsBadRequest("bookingId must be a UUID");

    const access = await assertBookingMutator(requireDb(), bookingId, session.user.id);
    if (!access.ok) {
      return access.reason === "not_found"
        ? paymentsNotFound("Booking not found")
        : paymentsForbidden("Booking owner or trip Captain required");
    }

    const booking = await releaseBookingHold(requireDb(), { bookingId });
    return paymentsOk({
      bookingId: booking.id,
      status: booking.status,
      released: true,
    });
  } catch (error) {
    return paymentsError(error, "Failed to release booking hold");
  }
}
