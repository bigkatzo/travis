/**
 * Manual-capture booking flow helpers (authorize / capture / release / refund).
 * Pure orchestration around Stripe + bookings / ledger_entries tables.
 */
import { and, eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import {
  assertPositiveIntegerCents,
  LedgerValidationError,
  type LedgerSplit,
  validateSplits,
} from "@/lib/ledger/tab";
import { sendBookingConfirmationForBooking } from "@/lib/email/booking-confirmation";
import {
  capturePaymentIntent,
  createManualCapturePaymentIntent,
  getOrCreateStripeCustomer,
  normalizeCurrency,
  refundPaymentIntent,
  releasePaymentIntent,
  type BookingProvider,
  type BookingType,
} from "@/lib/payments/stripe";
import type Stripe from "stripe";

type StripeClient = Stripe;

export class IdempotencyOwnershipError extends LedgerValidationError {
  constructor(message = "idempotencyKey is already in use for another booking or trip") {
    super(message);
    this.name = "IdempotencyOwnershipError";
  }
}

/** Ensure an existing ledger row belongs to the same trip + booking. */
export function assertLedgerIdempotencyOwnership(
  existing: {
    tripId: string;
    bookingId?: string | null;
    entryType?: string;
  },
  expected: {
    tripId: string;
    bookingId: string;
    entryType?: string;
  },
): void {
  if (existing.tripId !== expected.tripId) {
    throw new IdempotencyOwnershipError(
      "idempotencyKey is already in use for another trip",
    );
  }
  if (existing.bookingId && existing.bookingId !== expected.bookingId) {
    throw new IdempotencyOwnershipError(
      "idempotencyKey is already in use for another booking",
    );
  }
  if (
    expected.entryType &&
    existing.entryType &&
    existing.entryType !== expected.entryType
  ) {
    throw new IdempotencyOwnershipError(
      "idempotencyKey is already in use for a different ledger entry type",
    );
  }
}

export type CreateBookingHoldInput = {
  tripId: string;
  userId: string;
  email?: string | null;
  name?: string | null;
  amountCents: number;
  currency: string;
  provider: BookingProvider;
  bookingType: BookingType;
  providerOrderId?: string | null;
  cancellationPolicyJson?: Record<string, unknown>;
  metadataJson?: Record<string, unknown>;
  refundableUntil?: Date | null;
  description?: string;
  stripe?: StripeClient;
};

export async function createBookingHold(
  db: TravisDb,
  input: CreateBookingHoldInput,
): Promise<{
  bookingId: string;
  paymentIntentId: string;
  clientSecret: string;
}> {
  const amountCents = assertPositiveIntegerCents(input.amountCents);
  const currency = normalizeCurrency(input.currency);
  const stripe = input.stripe;

  const customer = await getOrCreateStripeCustomer({
    userId: input.userId,
    email: input.email,
    name: input.name,
    stripe,
  });

  const [booking] = await db
    .insert(schema.bookings)
    .values({
      tripId: input.tripId,
      userId: input.userId,
      provider: input.provider,
      providerOrderId: input.providerOrderId ?? null,
      bookingType: input.bookingType,
      status: "pending_auth",
      currency,
      amountCents,
      refundableUntil: input.refundableUntil ?? null,
      cancellationPolicyJson: input.cancellationPolicyJson ?? {},
      metadataJson: input.metadataJson ?? {},
    })
    .returning();

  try {
    const intent = await createManualCapturePaymentIntent({
      amountCents,
      currency,
      customerId: customer.id,
      tripId: input.tripId,
      bookingId: booking.id,
      userId: input.userId,
      bookingType: input.bookingType,
      provider: input.provider,
      description: input.description,
      stripe,
    });

    await db
      .update(schema.bookings)
      .set({
        stripePaymentIntentId: intent.paymentIntentId,
        updatedAt: new Date(),
      })
      .where(eq(schema.bookings.id, booking.id));

    return {
      bookingId: booking.id,
      paymentIntentId: intent.paymentIntentId,
      clientSecret: intent.clientSecret,
    };
  } catch (error) {
    await db
      .update(schema.bookings)
      .set({ status: "failed", updatedAt: new Date() })
      .where(eq(schema.bookings.id, booking.id));
    throw error;
  }
}

export async function captureBookingHold(
  db: TravisDb,
  input: {
    bookingId: string;
    payerMemberId: string;
    splits: LedgerSplit[];
    note?: string | null;
    idempotencyKey: string;
    amountToCapture?: number;
    stripe?: StripeClient;
  },
): Promise<{ booking: typeof schema.bookings.$inferSelect; ledgerId: string }> {
  const [booking] = await db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.id, input.bookingId))
    .limit(1);
  if (!booking) throw new Error("Booking not found");
  if (!booking.stripePaymentIntentId) {
    throw new Error("Booking has no PaymentIntent");
  }
  if (booking.status === "confirmed") {
    const [existing] = await db
      .select()
      .from(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.idempotencyKey, input.idempotencyKey))
      .limit(1);
    if (existing) {
      assertLedgerIdempotencyOwnership(existing, {
        tripId: booking.tripId,
        bookingId: booking.id,
        entryType: "booking_charge",
      });
      return { booking, ledgerId: existing.id };
    }
  }

  const amountCents = input.amountToCapture ?? booking.amountCents;
  const splits = validateSplits(amountCents, input.splits);

  await capturePaymentIntent(booking.stripePaymentIntentId, {
    amountToCapture: input.amountToCapture,
    stripe: input.stripe,
  });

  const [updated] = await db
    .update(schema.bookings)
    .set({ status: "confirmed", updatedAt: new Date() })
    .where(eq(schema.bookings.id, booking.id))
    .returning();

  const ledgerId = await insertLedgerIdempotent(db, {
    tripId: booking.tripId,
    bookingId: booking.id,
    entryType: "booking_charge",
    payerMemberId: input.payerMemberId,
    currency: booking.currency,
    amountCents,
    splitsJson: splits,
    stripePaymentIntentId: booking.stripePaymentIntentId,
    note: input.note ?? null,
    idempotencyKey: input.idempotencyKey,
  });

  // Confirmation email is also triggered from the Stripe webhook; fire here so
  // Captains who capture via the API still get a confirmation when webhooks lag.
  try {
    await sendBookingConfirmationForBooking(db, updated);
  } catch (error) {
    console.error("[travis/payments] confirmation email failed", error);
  }

  return { booking: updated, ledgerId };
}

export async function releaseBookingHold(
  db: TravisDb,
  input: { bookingId: string; stripe?: StripeClient },
): Promise<typeof schema.bookings.$inferSelect> {
  const [booking] = await db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.id, input.bookingId))
    .limit(1);
  if (!booking) throw new Error("Booking not found");
  if (!booking.stripePaymentIntentId) {
    throw new Error("Booking has no PaymentIntent");
  }
  if (booking.status === "cancelled") return booking;

  await releasePaymentIntent(booking.stripePaymentIntentId, {
    stripe: input.stripe,
  });

  const [updated] = await db
    .update(schema.bookings)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(eq(schema.bookings.id, booking.id))
    .returning();
  return updated;
}

export async function refundBooking(
  db: TravisDb,
  input: {
    bookingId: string;
    payerMemberId: string;
    splits: LedgerSplit[];
    amountCents?: number;
    note?: string | null;
    idempotencyKey: string;
    reason?: Stripe.RefundCreateParams.Reason;
    stripe?: StripeClient;
  },
): Promise<{
  booking: typeof schema.bookings.$inferSelect;
  refundId: string;
  ledgerId: string;
}> {
  const [booking] = await db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.id, input.bookingId))
    .limit(1);
  if (!booking) throw new Error("Booking not found");
  if (!booking.stripePaymentIntentId) {
    throw new Error("Booking has no PaymentIntent");
  }

  // Idempotency: return an already-recorded refund before calling Stripe again.
  // Ownership check prevents cross-trip / cross-booking key collisions.
  const [existingRefund] = await db
    .select()
    .from(schema.ledgerEntries)
    .where(eq(schema.ledgerEntries.idempotencyKey, input.idempotencyKey))
    .limit(1);
  if (existingRefund) {
    assertLedgerIdempotencyOwnership(existingRefund, {
      tripId: booking.tripId,
      bookingId: booking.id,
      entryType: "refund",
    });
    if (existingRefund.entryType === "refund") {
      return {
        booking,
        refundId: existingRefund.stripeRefundId ?? "",
        ledgerId: existingRefund.id,
      };
    }
  }

  const amountCents = input.amountCents ?? booking.amountCents;
  const splits = validateSplits(amountCents, input.splits);

  const refund = await refundPaymentIntent({
    paymentIntentId: booking.stripePaymentIntentId,
    amountCents: input.amountCents,
    reason: input.reason,
    idempotencyKey: input.idempotencyKey,
    stripe: input.stripe,
  });

  const nextStatus =
    amountCents >= booking.amountCents ? "refunded" : booking.status;

  const [updated] = await db
    .update(schema.bookings)
    .set({ status: nextStatus, updatedAt: new Date() })
    .where(and(eq(schema.bookings.id, booking.id)))
    .returning();

  const ledgerId = await insertLedgerIdempotent(db, {
    tripId: booking.tripId,
    bookingId: booking.id,
    entryType: "refund",
    payerMemberId: input.payerMemberId,
    currency: booking.currency,
    amountCents,
    splitsJson: splits,
    stripePaymentIntentId: booking.stripePaymentIntentId,
    stripeRefundId: refund.id,
    note: input.note ?? null,
    idempotencyKey: input.idempotencyKey,
  });

  return { booking: updated, refundId: refund.id, ledgerId };
}

export async function insertLedgerIdempotent(
  db: TravisDb,
  values: typeof schema.ledgerEntries.$inferInsert,
): Promise<string> {
  try {
    const [row] = await db.insert(schema.ledgerEntries).values(values).returning({
      id: schema.ledgerEntries.id,
    });
    return row.id;
  } catch (error) {
    const err = error as { code?: string; cause?: { code?: string } };
    if (err?.code !== "23505" && err?.cause?.code !== "23505") throw error;
    const [existing] = await db
      .select()
      .from(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.idempotencyKey, values.idempotencyKey!))
      .limit(1);
    if (!existing) throw error;
    if (values.tripId && values.bookingId) {
      assertLedgerIdempotencyOwnership(existing, {
        tripId: values.tripId,
        bookingId: values.bookingId,
        entryType: values.entryType,
      });
    } else if (values.tripId && existing.tripId !== values.tripId) {
      throw new IdempotencyOwnershipError(
        "idempotencyKey is already in use for another trip",
      );
    }
    return existing.id;
  }
}

/** Mark booking authorized once Stripe reports amount capturable. */
export async function markBookingAuthorizedByPaymentIntent(
  db: TravisDb,
  paymentIntentId: string,
): Promise<void> {
  await db
    .update(schema.bookings)
    .set({ status: "authorized", updatedAt: new Date() })
    .where(
      and(
        eq(schema.bookings.stripePaymentIntentId, paymentIntentId),
        eq(schema.bookings.status, "pending_auth"),
      ),
    );
}

export async function markBookingFailedByPaymentIntent(
  db: TravisDb,
  paymentIntentId: string,
): Promise<void> {
  await db
    .update(schema.bookings)
    .set({ status: "failed", updatedAt: new Date() })
    .where(eq(schema.bookings.stripePaymentIntentId, paymentIntentId));
}

export async function markBookingCancelledByPaymentIntent(
  db: TravisDb,
  paymentIntentId: string,
): Promise<void> {
  await db
    .update(schema.bookings)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(eq(schema.bookings.stripePaymentIntentId, paymentIntentId));
}

export async function markBookingConfirmedByPaymentIntent(
  db: TravisDb,
  paymentIntentId: string,
): Promise<void> {
  await db
    .update(schema.bookings)
    .set({ status: "confirmed", updatedAt: new Date() })
    .where(eq(schema.bookings.stripePaymentIntentId, paymentIntentId));
}

export async function markBookingRefundedByPaymentIntent(
  db: TravisDb,
  paymentIntentId: string,
): Promise<void> {
  await db
    .update(schema.bookings)
    .set({ status: "refunded", updatedAt: new Date() })
    .where(eq(schema.bookings.stripePaymentIntentId, paymentIntentId));
}
