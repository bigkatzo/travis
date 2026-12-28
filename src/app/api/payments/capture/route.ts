import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  captureBookingHold,
  releaseBookingHold,
} from "@/lib/payments/booking-flow";
import { isStripeConfigured } from "@/lib/payments/stripe";
import type { LedgerSplit } from "@/lib/ledger/tab";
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

type Body = {
  action?: unknown;
  bookingId?: unknown;
  payerMemberId?: unknown;
  splits?: unknown;
  note?: unknown;
  idempotencyKey?: unknown;
  amountToCapture?: unknown;
};

/**
 * POST /api/payments/capture
 * Captures an authorized PaymentIntent after supplier confirmation, or
 * `action: "release"` to cancel the hold if the supplier fails.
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

    const body = (await request.json()) as Body;
    const bookingId = typeof body.bookingId === "string" ? body.bookingId : "";
    if (!UUID_RE.test(bookingId)) return paymentsBadRequest("bookingId must be a UUID");

    const access = await assertBookingMutator(requireDb(), bookingId, session.user.id);
    if (!access.ok) {
      return access.reason === "not_found"
        ? paymentsNotFound("Booking not found")
        : paymentsForbidden("Booking owner or trip Captain required");
    }

    if (body.action === "release") {
      const booking = await releaseBookingHold(requireDb(), { bookingId });
      return paymentsOk({
        bookingId: booking.id,
        status: booking.status,
        released: true,
      });
    }

    const payerMemberId =
      typeof body.payerMemberId === "string" ? body.payerMemberId : "";
    if (!UUID_RE.test(payerMemberId)) {
      return paymentsBadRequest("payerMemberId must be a UUID");
    }
    const idempotencyKey =
      typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
    if (!idempotencyKey) return paymentsBadRequest("idempotencyKey is required");

    const result = await captureBookingHold(requireDb(), {
      bookingId,
      payerMemberId,
      splits: (body.splits as LedgerSplit[]) ?? [],
      note: typeof body.note === "string" ? body.note : null,
      idempotencyKey,
      actorUserId: session.user.id,
      amountToCapture:
        typeof body.amountToCapture === "number" ? body.amountToCapture : undefined,
    });

    return paymentsOk({
      bookingId: result.booking.id,
      status: result.booking.status,
      ledgerId: result.ledgerId,
    });
  } catch (error) {
    return paymentsError(error, "Failed to capture booking");
  }
}
