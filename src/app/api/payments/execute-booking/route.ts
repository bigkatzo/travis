import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  executeBooking,
  isBookingExecutionError,
  type ExecuteBookingGuest,
  type ExecuteBookingPassenger,
} from "@/lib/payments/execute-booking";
import { IdempotencyOwnershipError } from "@/lib/payments/booking-flow";
import { isStripeConfigured } from "@/lib/payments/stripe";
import {
  paymentsBadRequest,
  paymentsConflict,
  paymentsError,
  paymentsForbidden,
  paymentsNotFound,
  paymentsOk,
  paymentsUnauthorized,
  paymentsUnavailable,
  paymentsUnprocessable,
} from "@/lib/payments/responses";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = {
  bookingId?: unknown;
  idempotencyKey?: unknown;
  payerMemberId?: unknown;
  passengers?: unknown;
  holder?: unknown;
  guests?: unknown;
  phoneNumber?: unknown;
};

function asPassenger(value: unknown): ExecuteBookingPassenger | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (
    typeof row.givenName !== "string" ||
    typeof row.familyName !== "string" ||
    typeof row.bornOn !== "string" ||
    typeof row.email !== "string"
  ) {
    return null;
  }
  return {
    id: typeof row.id === "string" ? row.id : undefined,
    type:
      row.type === "adult" || row.type === "child" || row.type === "infant_without_seat"
        ? row.type
        : undefined,
    givenName: row.givenName,
    familyName: row.familyName,
    bornOn: row.bornOn,
    email: row.email,
    phoneNumber: typeof row.phoneNumber === "string" ? row.phoneNumber : undefined,
  };
}

function asGuest(value: unknown): ExecuteBookingGuest | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.firstName !== "string" || typeof row.lastName !== "string") return null;
  return {
    occupancyNumber: typeof row.occupancyNumber === "number" ? row.occupancyNumber : undefined,
    firstName: row.firstName,
    lastName: row.lastName,
    email: typeof row.email === "string" ? row.email : undefined,
  };
}

/**
 * POST /api/payments/execute-booking
 * After Stripe confirmPayment leaves a manual-capture hold in requires_capture,
 * create the live Duffel / Nuitee booking, capture the hold, and email confirmation.
 * Provider failure cancels the PaymentIntent and marks the booking failed_released.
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

    const body = ((await request.json()) ?? {}) as Body;
    const bookingId = typeof body.bookingId === "string" ? body.bookingId.trim() : "";
    if (!UUID_RE.test(bookingId)) return paymentsBadRequest("bookingId must be a UUID");

    const idempotencyKey =
      typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
    if (!idempotencyKey) return paymentsBadRequest("idempotencyKey is required");

    const passengers = Array.isArray(body.passengers)
      ? body.passengers.map(asPassenger).filter((p): p is ExecuteBookingPassenger => Boolean(p))
      : undefined;
    const guests = Array.isArray(body.guests)
      ? body.guests.map(asGuest).filter((g): g is ExecuteBookingGuest => Boolean(g))
      : undefined;

    let holder: { firstName: string; lastName: string; email: string; phone?: string } | undefined;
    if (body.holder && typeof body.holder === "object") {
      const row = body.holder as Record<string, unknown>;
      if (
        typeof row.firstName === "string" &&
        typeof row.lastName === "string" &&
        typeof row.email === "string"
      ) {
        holder = {
          firstName: row.firstName,
          lastName: row.lastName,
          email: row.email,
          phone: typeof row.phone === "string" ? row.phone : undefined,
        };
      }
    }

    const result = await executeBooking(requireDb(), {
      bookingId,
      actorUserId: session.user.id,
      idempotencyKey,
      payerMemberId: typeof body.payerMemberId === "string" ? body.payerMemberId : null,
      passengers,
      holder,
      guests,
      actorEmail: session.user.email,
      actorName: session.user.name,
      actorPhone: typeof body.phoneNumber === "string" ? body.phoneNumber : null,
    });

    return paymentsOk({
      bookingId: result.bookingId,
      status: result.status,
      provider: result.provider,
      bookingType: result.bookingType,
      confirmationCode: result.confirmationCode,
      bookingReference: result.bookingReference,
      providerOrderId: result.providerOrderId,
      ledgerId: result.ledgerId,
      replayed: result.replayed,
    });
  } catch (error) {
    if (error instanceof IdempotencyOwnershipError) {
      return paymentsConflict(error.message, "idempotency_conflict");
    }
    if (isBookingExecutionError(error)) {
      if (error.status === 404) return paymentsNotFound(error.message);
      if (error.status === 403) return paymentsForbidden(error.message);
      if (error.status === 409) return paymentsConflict(error.message, error.code, { released: error.released });
      if (error.status === 400) return paymentsBadRequest(error.message);
      if (error.status === 422) return paymentsUnprocessable(error.message, error.code);
      return paymentsConflict(error.message, error.code, {
        released: error.released,
        status: error.released ? "failed_released" : "failed",
      });
    }
    return paymentsError(error, "Failed to execute booking");
  }
}
