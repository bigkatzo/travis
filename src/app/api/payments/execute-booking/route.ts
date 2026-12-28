import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  executeBooking,
  isExecuteBookingError,
  type ExecuteTraveler,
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
import { assertBookingMutator } from "@/lib/trips/access";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = {
  bookingId?: unknown;
  idempotencyKey?: unknown;
  payerMemberId?: unknown;
  travelers?: unknown;
  /** Alias for a single primary traveler. */
  traveler?: unknown;
};

function parseTraveler(raw: unknown): ExecuteTraveler | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const givenName =
    (typeof t.givenName === "string" && t.givenName) ||
    (typeof t.firstName === "string" && t.firstName) ||
    "";
  const familyName =
    (typeof t.familyName === "string" && t.familyName) ||
    (typeof t.lastName === "string" && t.lastName) ||
    "";
  const email = typeof t.email === "string" ? t.email : "";
  const phone =
    (typeof t.phone === "string" && t.phone) ||
    (typeof t.phoneNumber === "string" && t.phoneNumber) ||
    "";
  if (!givenName && !familyName && !email) return null;
  return {
    givenName,
    familyName,
    email,
    phone,
    bornOn: typeof t.bornOn === "string" ? t.bornOn : undefined,
    gender: t.gender === "f" || t.gender === "m" ? t.gender : undefined,
    title: typeof t.title === "string" ? t.title : undefined,
  };
}

/**
 * POST /api/payments/execute-booking
 * After Stripe confirmPayment reaches requires_capture, book with Duffel or Nuitee,
 * capture the hold on success, or auto-release on supplier failure.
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

    const access = await assertBookingMutator(requireDb(), bookingId, session.user.id);
    if (!access.ok) {
      return access.reason === "not_found"
        ? paymentsNotFound("Booking not found")
        : paymentsForbidden("Booking owner or trip Captain required");
    }

    const travelers: ExecuteTraveler[] = [];
    if (Array.isArray(body.travelers)) {
      for (const row of body.travelers) {
        const parsed = parseTraveler(row);
        if (parsed) travelers.push(parsed);
      }
    }
    if (!travelers.length) {
      const single = parseTraveler(body.traveler);
      if (single) travelers.push(single);
    }
    if (!travelers.length) {
      return paymentsBadRequest("traveler or travelers is required");
    }

    const result = await executeBooking(requireDb(), {
      bookingId,
      actorUserId: session.user.id,
      travelers,
      idempotencyKey:
        typeof body.idempotencyKey === "string" ? body.idempotencyKey : undefined,
      payerMemberId:
        typeof body.payerMemberId === "string" && UUID_RE.test(body.payerMemberId)
          ? body.payerMemberId
          : undefined,
    });

    return paymentsOk({
      bookingId: result.bookingId,
      status: result.status,
      provider: result.provider,
      bookingType: result.bookingType,
      providerOrderId: result.providerOrderId,
      confirmationCode: result.confirmationCode,
      pnr: result.pnr,
      ledgerId: result.ledgerId,
      replayed: result.replayed,
      captured: result.captured,
    });
  } catch (error) {
    if (error instanceof IdempotencyOwnershipError) {
      return paymentsConflict(error.message, "idempotency_conflict");
    }
    if (isExecuteBookingError(error)) {
      if (error.status === 404) return paymentsNotFound(error.message);
      if (error.status === 403) return paymentsForbidden(error.message);
      if (error.status === 409) {
        return paymentsConflict(error.message, error.code, { released: error.released });
      }
      if (error.status === 422) {
        return paymentsUnprocessable(error.message, error.code);
      }
      return paymentsError(error, error.message);
    }
    return paymentsError(error, "Failed to execute booking");
  }
}
