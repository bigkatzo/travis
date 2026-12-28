/**
 * Live provider booking execution after a Stripe manual-capture hold reaches
 * requires_capture. Books Duffel / Nuitee first, then captures the hold.
 * On provider failure, cancels the PaymentIntent so no orphaned card hold remains.
 */
import { eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { notifyBookingConfirmed } from "@/lib/email/booking-confirmation";
import {
  assertLedgerIdempotencyOwnership,
  IdempotencyOwnershipError,
  insertLedgerIdempotent,
} from "@/lib/payments/booking-flow";
import {
  capturePaymentIntent,
  getPaymentIntent,
  releasePaymentIntent,
} from "@/lib/payments/stripe";
import {
  createFlightOrder,
  refreshFlightOffer,
  type DuffelOrderPassenger,
} from "@/lib/providers/duffel";
import { bookStayOffer, type NuiteeBookGuest, type NuiteeBookHolder } from "@/lib/providers/nuitee";
import { assertBookingMutator, findTripMembership } from "@/lib/trips/access";
import type Stripe from "stripe";

export class BookingExecutionError extends Error {
  readonly code: string;
  readonly status: number;
  readonly released: boolean;

  constructor(code: string, message: string, status = 422, released = false) {
    super(message);
    this.name = "BookingExecutionError";
    this.code = code;
    this.status = status;
    this.released = released;
  }
}

export type ExecuteBookingPassenger = {
  id?: string;
  type?: "adult" | "child" | "infant_without_seat";
  givenName: string;
  familyName: string;
  bornOn: string;
  email: string;
  phoneNumber?: string;
  title?: DuffelOrderPassenger["title"];
  gender?: DuffelOrderPassenger["gender"];
};

export type ExecuteBookingGuest = {
  occupancyNumber?: number;
  firstName: string;
  lastName: string;
  email?: string;
};

export type ExecuteBookingInput = {
  bookingId: string;
  actorUserId: string;
  idempotencyKey: string;
  payerMemberId?: string | null;
  passengers?: ExecuteBookingPassenger[];
  holder?: NuiteeBookHolder | null;
  guests?: ExecuteBookingGuest[];
  /** Fallback contact when passengers / holder omit email or phone. */
  actorEmail?: string | null;
  actorName?: string | null;
  actorPhone?: string | null;
  stripe?: Stripe;
};

export type ExecuteBookingResult = {
  bookingId: string;
  status: string;
  provider: string;
  bookingType: string;
  confirmationCode: string | null;
  providerOrderId: string | null;
  bookingReference: string | null;
  ledgerId: string | null;
  replayed: boolean;
};

type BookingRow = typeof schema.bookings.$inferSelect;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function splitName(name: string | null | undefined): { given: string; family: string } {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { given: "Traveler", family: "Travis" };
  if (parts.length === 1) return { given: parts[0], family: parts[0] };
  return { given: parts[0], family: parts.slice(1).join(" ") };
}

function confirmationFromBooking(booking: BookingRow): string | null {
  const meta = asRecord(booking.metadataJson);
  const candidates = [
    meta.bookingReference,
    meta.confirmationCode,
    meta.hotelConfirmationCode,
    meta.pnr,
    booking.providerOrderId,
  ];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

async function resolvePayerMemberId(
  db: TravisDb,
  booking: BookingRow,
  preferred: string | null | undefined,
  actorUserId: string,
): Promise<string> {
  if (preferred && /^[0-9a-f-]{36}$/i.test(preferred)) return preferred;
  const member =
    (await findTripMembership(db, booking.tripId, booking.userId)) ??
    (await findTripMembership(db, booking.tripId, actorUserId));
  if (!member) {
    throw new BookingExecutionError(
      "membership_required",
      "Trip membership is required to finalize this booking",
      403,
    );
  }
  return member.id;
}

async function releaseHoldFailed(
  db: TravisDb,
  booking: BookingRow,
  reason: string,
  stripe?: Stripe,
): Promise<BookingRow> {
  if (booking.stripePaymentIntentId) {
    try {
      await releasePaymentIntent(booking.stripePaymentIntentId, { stripe });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Already canceled is fine; anything else still marks failed_released.
      if (!/already\s+cancel/i.test(message) && !/status.*cancel/i.test(message)) {
        console.error("[travis/execute-booking] Stripe release failed", error);
      }
    }
  }

  const meta = {
    ...asRecord(booking.metadataJson),
    executionError: reason,
    failedReleasedAt: new Date().toISOString(),
  };

  const [updated] = await db
    .update(schema.bookings)
    .set({
      status: "failed_released",
      metadataJson: meta,
      updatedAt: new Date(),
    })
    .where(eq(schema.bookings.id, booking.id))
    .returning();

  return updated;
}

function buildDuffelPassengers(
  booking: BookingRow,
  input: ExecuteBookingInput,
  passengerIds: string[],
): DuffelOrderPassenger[] {
  const fallback = splitName(input.actorName);
  const email = (input.actorEmail ?? "").trim() || "hello@travis.run";
  const phone = (input.actorPhone ?? "").trim() || "+10000000000";

  if (input.passengers?.length) {
    return input.passengers.map((p, index) => ({
      id: p.id || passengerIds[index],
      type: p.type,
      givenName: p.givenName,
      familyName: p.familyName,
      bornOn: p.bornOn,
      email: p.email || email,
      phoneNumber: p.phoneNumber || phone,
      title: p.title,
      gender: p.gender,
    }));
  }

  const count = Math.max(1, passengerIds.length || 1);
  return Array.from({ length: count }, (_, index) => ({
    id: passengerIds[index],
    type: "adult" as const,
    givenName: fallback.given,
    familyName: fallback.family,
    // Bootstrap DOB when checkout has not collected traveler forms yet.
    bornOn: "1990-01-01",
    email,
    phoneNumber: phone,
  }));
}

function buildNuiteeParties(
  input: ExecuteBookingInput,
): { holder: NuiteeBookHolder; guests: NuiteeBookGuest[] } {
  const fallback = splitName(input.actorName);
  const email = (input.actorEmail ?? "").trim() || "hello@travis.run";
  const holder: NuiteeBookHolder = input.holder ?? {
    firstName: fallback.given,
    lastName: fallback.family,
    email,
    phone: input.actorPhone ?? undefined,
  };

  const guests: NuiteeBookGuest[] =
    input.guests?.length
      ? input.guests.map((guest, index) => ({
          occupancyNumber: guest.occupancyNumber ?? index + 1,
          firstName: guest.firstName,
          lastName: guest.lastName,
          email: guest.email,
        }))
      : [
          {
            occupancyNumber: 1,
            firstName: holder.firstName,
            lastName: holder.lastName,
            email: holder.email,
          },
        ];

  return { holder, guests };
}

async function executeDuffelOrder(
  booking: BookingRow,
  input: ExecuteBookingInput,
): Promise<{ orderId: string; bookingReference: string | null; confirmationCode: string }> {
  const meta = asRecord(booking.metadataJson);
  const offerId =
    (typeof meta.duffelOfferId === "string" && meta.duffelOfferId.trim()) ||
    (booking.providerOrderId ?? "").trim();
  if (!offerId) {
    throw new BookingExecutionError("missing_offer", "This flight booking has no Duffel offer id");
  }

  const live = await refreshFlightOffer(offerId);
  const passengers = buildDuffelPassengers(booking, input, live.rawPassengerIds);
  const order = await createFlightOrder({
    offerId: live.id || offerId,
    passengers,
    amount: live.totalAmount,
    currency: live.totalCurrency,
    type: live.paymentRequirements?.requiresInstantPayment === false ? "hold" : "instant",
  });

  const confirmationCode = order.bookingReference || order.orderId;
  return {
    orderId: order.orderId,
    bookingReference: order.bookingReference,
    confirmationCode,
  };
}

async function executeNuiteeBook(
  booking: BookingRow,
  input: ExecuteBookingInput,
): Promise<{ bookingId: string; confirmationCode: string | null }> {
  const meta = asRecord(booking.metadataJson);
  const prebookId =
    (typeof meta.prebookId === "string" && meta.prebookId.trim()) ||
    (booking.providerOrderId ?? "").trim();
  if (!prebookId) {
    throw new BookingExecutionError("missing_prebook", "This stay booking has no Nuitee prebook id");
  }

  const { holder, guests } = buildNuiteeParties(input);
  const booked = await bookStayOffer({
    prebookId,
    holder,
    guests,
    clientReference: booking.id,
  });

  return {
    bookingId: booked.bookingId,
    confirmationCode: booked.confirmationCode || booked.hotelConfirmationCode || booked.bookingId,
  };
}

/**
 * After Stripe confirmPayment leaves the PaymentIntent in requires_capture,
 * book the supplier, capture the hold, and send the branded confirmation.
 */
export async function executeBooking(
  db: TravisDb,
  input: ExecuteBookingInput,
): Promise<ExecuteBookingResult> {
  const access = await assertBookingMutator(db, input.bookingId, input.actorUserId);
  if (!access.ok) {
    throw new BookingExecutionError(
      access.reason === "not_found" ? "not_found" : "forbidden",
      access.reason === "not_found" ? "Booking not found" : "Booking owner or trip Captain required",
      access.reason === "not_found" ? 404 : 403,
    );
  }

  let booking = access.booking;
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey) {
    throw new BookingExecutionError("idempotency_required", "idempotencyKey is required", 400);
  }

  const [existingLedger] = await db
    .select()
    .from(schema.ledgerEntries)
    .where(eq(schema.ledgerEntries.idempotencyKey, idempotencyKey))
    .limit(1);

  if (existingLedger) {
    assertLedgerIdempotencyOwnership(existingLedger, {
      tripId: booking.tripId,
      bookingId: booking.id,
      entryType: "booking_charge",
    });
    if (booking.userId !== input.actorUserId) {
      const captainAccess = await assertBookingMutator(db, booking.id, input.actorUserId);
      if (!captainAccess.ok) {
        throw new IdempotencyOwnershipError("idempotencyKey belongs to another user");
      }
    }
    return {
      bookingId: booking.id,
      status: booking.status,
      provider: booking.provider,
      bookingType: booking.bookingType,
      confirmationCode: confirmationFromBooking(booking),
      providerOrderId: booking.providerOrderId,
      bookingReference:
        typeof asRecord(booking.metadataJson).bookingReference === "string"
          ? String(asRecord(booking.metadataJson).bookingReference)
          : confirmationFromBooking(booking),
      ledgerId: existingLedger.id,
      replayed: true,
    };
  }

  if (booking.status === "confirmed") {
    return {
      bookingId: booking.id,
      status: booking.status,
      provider: booking.provider,
      bookingType: booking.bookingType,
      confirmationCode: confirmationFromBooking(booking),
      providerOrderId: booking.providerOrderId,
      bookingReference: confirmationFromBooking(booking),
      ledgerId: null,
      replayed: true,
    };
  }

  if (booking.status === "failed_released" || booking.status === "cancelled" || booking.status === "failed") {
    throw new BookingExecutionError(
      "booking_not_executable",
      "This booking can no longer be completed",
      409,
    );
  }

  const paymentIntentId = booking.stripePaymentIntentId;
  if (!paymentIntentId) {
    throw new BookingExecutionError("missing_payment_intent", "Booking has no PaymentIntent", 422);
  }

  const intent = await getPaymentIntent(paymentIntentId, { stripe: input.stripe });
  if (intent.status === "canceled") {
    throw new BookingExecutionError(
      "hold_released",
      "The card hold was already released. Start checkout again.",
      409,
    );
  }
  if (intent.status !== "requires_capture" && intent.status !== "succeeded") {
    throw new BookingExecutionError(
      "hold_not_ready",
      `PaymentIntent is ${intent.status}; expected requires_capture after authorization`,
      409,
    );
  }

  if (booking.status === "pending_auth") {
    const [authorized] = await db
      .update(schema.bookings)
      .set({ status: "authorized", updatedAt: new Date() })
      .where(eq(schema.bookings.id, booking.id))
      .returning();
    booking = authorized;
  }

  let providerOrderId = booking.providerOrderId;
  let bookingReference: string | null = null;
  let confirmationCode: string | null = null;
  const meta = asRecord(booking.metadataJson);

  try {
    if (booking.provider === "duffel" && booking.bookingType === "flight") {
      const ordered = await executeDuffelOrder(booking, input);
      providerOrderId = ordered.orderId;
      bookingReference = ordered.bookingReference;
      confirmationCode = ordered.confirmationCode;
      meta.duffelOrderId = ordered.orderId;
      meta.bookingReference = ordered.bookingReference;
      meta.pnr = ordered.bookingReference;
      meta.confirmationCode = ordered.confirmationCode;
    } else if (booking.provider === "nuitee" && booking.bookingType === "stay") {
      const booked = await executeNuiteeBook(booking, input);
      providerOrderId = booked.bookingId;
      confirmationCode = booked.confirmationCode;
      bookingReference = booked.confirmationCode;
      meta.nuiteeBookingId = booked.bookingId;
      meta.confirmationCode = booked.confirmationCode;
      meta.hotelConfirmationCode = booked.confirmationCode;
    } else {
      throw new BookingExecutionError(
        "provider_unsupported",
        `Live booking execution is not available for ${booking.provider} ${booking.bookingType}`,
        422,
      );
    }
  } catch (error) {
    if (error instanceof BookingExecutionError && error.code === "provider_unsupported") {
      throw error;
    }
    const reason = error instanceof Error ? error.message : "Provider booking failed";
    await releaseHoldFailed(db, booking, reason, input.stripe);
    throw new BookingExecutionError(
      "provider_booking_failed",
      `Booking with ${booking.provider} failed and your card hold was released. ${reason}`,
      502,
      true,
    );
  }

  const [withProvider] = await db
    .update(schema.bookings)
    .set({
      providerOrderId,
      metadataJson: meta,
      updatedAt: new Date(),
    })
    .where(eq(schema.bookings.id, booking.id))
    .returning();
  booking = withProvider;

  if (intent.status === "requires_capture") {
    try {
      await capturePaymentIntent(paymentIntentId, { stripe: input.stripe });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Stripe capture failed";
      // Supplier already booked: leave provider ids, mark failed for ops follow-up.
      await db
        .update(schema.bookings)
        .set({
          status: "failed",
          metadataJson: {
            ...asRecord(booking.metadataJson),
            captureError: reason,
          },
          updatedAt: new Date(),
        })
        .where(eq(schema.bookings.id, booking.id));
      throw new BookingExecutionError(
        "capture_failed",
        "The supplier booking succeeded but capturing the card hold failed. Support will finish confirmation.",
        502,
      );
    }
  }

  const payerMemberId = await resolvePayerMemberId(
    db,
    booking,
    input.payerMemberId,
    input.actorUserId,
  );

  const [confirmed] = await db
    .update(schema.bookings)
    .set({ status: "confirmed", updatedAt: new Date() })
    .where(eq(schema.bookings.id, booking.id))
    .returning();
  booking = confirmed;

  const ledgerId = await insertLedgerIdempotent(db, {
    tripId: booking.tripId,
    bookingId: booking.id,
    entryType: "booking_charge",
    payerMemberId,
    currency: booking.currency,
    amountCents: booking.amountCents,
    splitsJson: [{ memberId: payerMemberId, amountCents: booking.amountCents }],
    stripePaymentIntentId: paymentIntentId,
    note: "Live booking execution capture",
    idempotencyKey,
  });

  await notifyBookingConfirmed(db, booking);

  return {
    bookingId: booking.id,
    status: booking.status,
    provider: booking.provider,
    bookingType: booking.bookingType,
    confirmationCode,
    providerOrderId,
    bookingReference,
    ledgerId,
    replayed: false,
  };
}

export function isBookingExecutionError(error: unknown): error is BookingExecutionError {
  return error instanceof BookingExecutionError;
}
