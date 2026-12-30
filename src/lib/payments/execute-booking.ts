/**
 * Live supplier booking execution after a Stripe manual-capture hold.
 * Success path: provider book -> Stripe capture -> confirmation email.
 * Failure path: Stripe cancel/release -> status failed_released (never leave an orphaned hold).
 */
import { eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import {
  captureBookingHold,
  IdempotencyOwnershipError,
} from "@/lib/payments/booking-flow";
import {
  releasePaymentIntent,
  retrievePaymentIntent,
  type BookingProvider,
} from "@/lib/payments/stripe";
import {
  createDuffelOrder,
  refreshFlightOffer,
  type DuffelOrderPassenger,
} from "@/lib/providers/duffel";
import { ProviderHttpError } from "@/lib/providers/http";
import {
  bookStayOffer,
  findNuiteeBookingByClientReference,
} from "@/lib/providers/nuitee";
import { findTripMembership } from "@/lib/trips/access";
import type Stripe from "stripe";

type Booking = typeof schema.bookings.$inferSelect;

export class ExecuteBookingError extends Error {
  readonly code: string;
  readonly status: number;
  readonly released: boolean;

  constructor(code: string, message: string, status = 422, released = false) {
    super(message);
    this.name = "ExecuteBookingError";
    this.code = code;
    this.status = status;
    this.released = released;
  }
}

export type ExecuteTraveler = {
  givenName: string;
  familyName: string;
  email: string;
  phone: string;
  /** YYYY-MM-DD. Required for Duffel flights. */
  bornOn?: string;
  gender?: "m" | "f";
  title?: string;
};

export type ExecuteBookingInput = {
  bookingId: string;
  actorUserId: string;
  travelers: ExecuteTraveler[];
  /** Defaults to execute:{bookingId}. Retries with the same key never double-book. */
  idempotencyKey?: string;
  payerMemberId?: string;
  stripe?: Stripe;
};

export type ExecuteBookingResult = {
  bookingId: string;
  status: Booking["status"];
  provider: BookingProvider;
  bookingType: Booking["bookingType"];
  providerOrderId: string | null;
  confirmationCode: string | null;
  pnr: string | null;
  ledgerId: string | null;
  replayed: boolean;
  captured: boolean;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function metaString(meta: Record<string, unknown>, key: string): string | null {
  const value = meta[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function requireTravelers(travelers: ExecuteTraveler[]): ExecuteTraveler[] {
  if (!Array.isArray(travelers) || travelers.length === 0) {
    throw new ExecuteBookingError(
      "travelers_required",
      "At least one traveler is required to complete the booking",
    );
  }
  return travelers.map((t, index) => {
    const givenName = t.givenName?.trim() ?? "";
    const familyName = t.familyName?.trim() ?? "";
    const email = t.email?.trim() ?? "";
    const phone = t.phone?.trim() ?? "";
    if (!givenName || !familyName) {
      throw new ExecuteBookingError(
        "traveler_incomplete",
        `Traveler ${index + 1} needs a first and last name`,
      );
    }
    if (!email || !email.includes("@")) {
      throw new ExecuteBookingError(
        "traveler_incomplete",
        `Traveler ${index + 1} needs a valid email`,
      );
    }
    if (!phone) {
      throw new ExecuteBookingError(
        "traveler_incomplete",
        `Traveler ${index + 1} needs a phone number`,
      );
    }
    return {
      givenName,
      familyName,
      email,
      phone,
      bornOn: t.bornOn?.trim() || undefined,
      gender: t.gender === "f" ? "f" : t.gender === "m" ? "m" : undefined,
      title: t.title?.trim() || undefined,
    };
  });
}

async function loadBooking(db: TravisDb, bookingId: string): Promise<Booking> {
  const [booking] = await db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.id, bookingId))
    .limit(1);
  if (!booking) {
    throw new ExecuteBookingError("not_found", "Booking not found", 404);
  }
  return booking;
}

async function mergeBookingMetadata(
  db: TravisDb,
  booking: Booking,
  patch: Record<string, unknown>,
): Promise<Booking> {
  const next = { ...asRecord(booking.metadataJson), ...patch };
  const [updated] = await db
    .update(schema.bookings)
    .set({ metadataJson: next, updatedAt: new Date() })
    .where(eq(schema.bookings.id, booking.id))
    .returning();
  return updated ?? { ...booking, metadataJson: next };
}

async function markFailedReleased(
  db: TravisDb,
  booking: Booking,
  input: {
    paymentIntentId: string;
    idempotencyKey: string;
    reason: string;
    stripe?: Stripe;
  },
): Promise<Booking> {
  try {
    await releasePaymentIntent(input.paymentIntentId, { stripe: input.stripe });
  } catch (error) {
    // Already canceled holds are fine; anything else still marks the booking failed.
    const message = error instanceof Error ? error.message : String(error);
    if (!/already\s+(been\s+)?cancel/i.test(message) && !/status.*cancel/i.test(message)) {
      console.error("[travis/payments] release after provider failure", error);
    }
  }

  const meta = {
    ...asRecord(booking.metadataJson),
    executionIdempotencyKey: input.idempotencyKey,
    executionFailedAt: new Date().toISOString(),
    executionFailureReason: input.reason.slice(0, 500),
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

  return updated ?? { ...booking, status: "failed_released", metadataJson: meta };
}

async function ensureAuthorizedHold(
  db: TravisDb,
  booking: Booking,
  stripe?: Stripe,
): Promise<{ booking: Booking; paymentIntent: Stripe.PaymentIntent }> {
  if (!booking.stripePaymentIntentId) {
    throw new ExecuteBookingError(
      "missing_payment_intent",
      "Booking has no payment hold to capture",
    );
  }

  const paymentIntent = await retrievePaymentIntent(booking.stripePaymentIntentId, {
    stripe,
  });

  if (paymentIntent.status === "canceled") {
    throw new ExecuteBookingError(
      "hold_released",
      "The card hold was already released. Start checkout again.",
      409,
      true,
    );
  }

  if (paymentIntent.status === "succeeded") {
    return { booking, paymentIntent };
  }

  if (paymentIntent.status !== "requires_capture") {
    throw new ExecuteBookingError(
      "hold_not_ready",
      `Payment hold is ${paymentIntent.status}. Authorize the card before booking.`,
      409,
    );
  }

  if (booking.status === "pending_auth") {
    const [updated] = await db
      .update(schema.bookings)
      .set({ status: "authorized", updatedAt: new Date() })
      .where(eq(schema.bookings.id, booking.id))
      .returning();
    return { booking: updated ?? { ...booking, status: "authorized" }, paymentIntent };
  }

  if (booking.status !== "authorized") {
    throw new ExecuteBookingError(
      "invalid_status",
      `Booking status ${booking.status} cannot be executed`,
      409,
    );
  }

  return { booking, paymentIntent };
}

type SplitPartyRecord = { offerId: string; passengers: number; amountCents: number };
type SplitOrderRecord = { party: number; orderId: string; bookingReference: string | null; amountCents: number };

function splitPartiesFromMeta(meta: Record<string, unknown>): SplitPartyRecord[] {
  const raw = Array.isArray(meta.splitParties) ? meta.splitParties : [];
  return raw.flatMap((row) => {
    const r = asRecord(row);
    const offerId = typeof r.offerId === "string" ? r.offerId : "";
    const passengers = typeof r.passengers === "number" ? r.passengers : 0;
    const amountCents = typeof r.amountCents === "number" ? r.amountCents : 0;
    return offerId && passengers > 0 && amountCents > 0 ? [{ offerId, passengers, amountCents }] : [];
  });
}

function splitOrdersFromMeta(meta: Record<string, unknown>): SplitOrderRecord[] {
  const raw = Array.isArray(meta.splitOrders) ? meta.splitOrders : [];
  return raw.flatMap((row) => {
    const r = asRecord(row);
    return typeof r.party === "number" && typeof r.orderId === "string"
      ? [{ party: r.party, orderId: r.orderId, bookingReference: typeof r.bookingReference === "string" ? r.bookingReference : null, amountCents: typeof r.amountCents === "number" ? r.amountCents : 0 }]
      : [];
  });
}

/**
 * Groups over 9: one Duffel order per party, one after another, all on the matched flights.
 * Progress is saved after each order so a retry never books a party twice.
 * If a later party fails or its price changed, stop and report which parties are booked.
 */
async function executeDuffelSplit(
  db: TravisDb,
  booking: Booking,
  travelers: ExecuteTraveler[],
  idempotencyKey: string,
  parties: SplitPartyRecord[],
): Promise<{ providerOrderId: string; confirmationCode: string | null; pnr: string | null }> {
  const done = splitOrdersFromMeta(asRecord(booking.metadataJson));
  const needed = parties.reduce((n, p) => n + p.passengers, 0);
  if (travelers.length < needed) {
    throw new ExecuteBookingError("travelers_required", "This flight needs " + needed + " travelers");
  }
  let offset = 0;
  for (const [i, party] of parties.entries()) {
    const partyTravelers = travelers.slice(offset, offset + party.passengers);
    offset += party.passengers;
    if (done.some((d) => d.party === i)) continue;
    const label = "Ticket " + (i + 1) + " of " + parties.length;
    const report = (reason: string) => {
      if (!done.length) return reason;
      const booked = done.map((d) => "ticket " + (d.party + 1) + (d.bookingReference ? " (" + d.bookingReference + ")" : "")).join(", ");
      const notBooked = parties.map((_, k) => k).filter((k) => !done.some((d) => d.party === k)).map((k) => "ticket " + (k + 1)).join(", ");
      return reason + ". Booked so far: " + booked + ". Not booked: " + notBooked + ". The card hold is kept and nothing was charged yet; contact support to finish or cancel the booked tickets.";
    };
    try {
      const offer = await refreshFlightOffer(party.offerId);
      const cents = Math.round(Number(offer.totalAmount) * 100);
      if (!Number.isFinite(cents) || cents <= 0 || cents > party.amountCents) {
        throw new ExecuteBookingError(
          "price_increased",
          label + ": the live fare changed to " + offer.totalAmount + " " + (offer.totalCurrency || "") + ", which is higher than the approved price",
          409,
        );
      }
      if (offer.rawPassengerIds.length !== partyTravelers.length) {
        throw new ExecuteBookingError("travelers_required", label + " needs " + offer.rawPassengerIds.length + " travelers");
      }
      const passengers: DuffelOrderPassenger[] = offer.rawPassengerIds.map((id, index) => {
        const traveler = partyTravelers[index]!;
        if (!traveler.bornOn || !/^\d{4}-\d{2}-\d{2}$/.test(traveler.bornOn)) {
          throw new ExecuteBookingError("traveler_incomplete", "Traveler " + (offset - party.passengers + index + 1) + " needs a date of birth (YYYY-MM-DD)");
        }
        return {
          id,
          givenName: traveler.givenName,
          familyName: traveler.familyName,
          bornOn: traveler.bornOn,
          gender: traveler.gender ?? "m",
          title: traveler.title,
          email: traveler.email,
          phoneNumber: traveler.phone,
        };
      });
      const order = await createDuffelOrder({
        offerId: offer.id || party.offerId,
        amount: offer.totalAmount,
        currency: offer.totalCurrency,
        passengers,
        idempotencyKey: (idempotencyKey + ":party" + (i + 1)).slice(0, 200),
        type: "instant",
      });
      done.push({ party: i, orderId: order.orderId, bookingReference: order.bookingReference ?? order.pnr ?? null, amountCents: cents });
      await mergeBookingMetadata(db, booking, { splitOrders: [...done] });
      booking.metadataJson = { ...asRecord(booking.metadataJson), splitOrders: [...done] };
    } catch (error) {
      if (!done.length) throw error;
      const reason = error instanceof Error ? error.message : "Supplier booking failed";
      throw new ExecuteBookingError("partial_split_booking", report(label + " could not be booked: " + reason), 502, false);
    }
  }
  const ordered = [...done].sort((a, b) => a.party - b.party);
  const refs = ordered.map((d) => d.bookingReference).filter((r): r is string => Boolean(r));
  return {
    providerOrderId: ordered[0]?.orderId ?? "",
    confirmationCode: refs.length ? refs.join(", ") : null,
    pnr: refs.length ? refs.join(", ") : null,
  };
}

async function executeDuffel(
  db: TravisDb,
  booking: Booking,
  travelers: ExecuteTraveler[],
  idempotencyKey: string,
): Promise<{ providerOrderId: string; confirmationCode: string | null; pnr: string | null }> {
  const meta = asRecord(booking.metadataJson);
  const existingOrder = metaString(meta, "duffelOrderId");
  if (existingOrder) {
    return {
      providerOrderId: existingOrder,
      confirmationCode: metaString(meta, "bookingReference") ?? metaString(meta, "pnr"),
      pnr: metaString(meta, "pnr") ?? metaString(meta, "bookingReference"),
    };
  }

  const splitParties = splitPartiesFromMeta(meta);
  if (splitParties.length > 1) {
    return executeDuffelSplit(db, booking, travelers, idempotencyKey, splitParties);
  }

  const offerId =
    metaString(meta, "duffelOfferId") ||
    (booking.providerOrderId?.startsWith("off_") ? booking.providerOrderId : null);
  if (!offerId) {
    throw new ExecuteBookingError(
      "missing_offer",
      "This flight booking is missing a Duffel offer id",
    );
  }

  const offer = await refreshFlightOffer(offerId);
  const refreshedAmountCents = Math.round(Number(offer.totalAmount) * 100);
  const refreshedCurrency = (offer.totalCurrency || "").trim().toUpperCase();
  const approvedCurrency = (booking.currency || "").trim().toUpperCase();
  const approvedOfferCents =
    typeof meta.offerAmountCents === "number" && Number.isFinite(meta.offerAmountCents)
      ? meta.offerAmountCents
      : typeof meta.platformFeeCents === "number" && Number.isFinite(meta.platformFeeCents)
        ? Math.max(0, booking.amountCents - meta.platformFeeCents)
        : booking.amountCents;

  if (
    !Number.isFinite(refreshedAmountCents) ||
    refreshedAmountCents <= 0 ||
    (approvedCurrency && refreshedCurrency && refreshedCurrency !== approvedCurrency) ||
    refreshedAmountCents > approvedOfferCents
  ) {
    throw new ExecuteBookingError(
      "price_increased",
      `The live flight fare changed to ${offer.totalAmount} ${refreshedCurrency || approvedCurrency}, which is higher than the approved price. Please review and approve the new fare to book.`,
      409,
    );
  }

  if (!offer.rawPassengerIds.length) {
    throw new ExecuteBookingError(
      "missing_passengers",
      "This flight offer has no passenger slots",
    );
  }
  if (travelers.length < offer.rawPassengerIds.length) {
    throw new ExecuteBookingError(
      "travelers_required",
      `This flight needs ${offer.rawPassengerIds.length} travelers`,
    );
  }

  const passengers: DuffelOrderPassenger[] = offer.rawPassengerIds.map((id, index) => {
    const traveler = travelers[index]!;
    if (!traveler.bornOn || !/^\d{4}-\d{2}-\d{2}$/.test(traveler.bornOn)) {
      throw new ExecuteBookingError(
        "traveler_incomplete",
        `Traveler ${index + 1} needs a date of birth (YYYY-MM-DD)`,
      );
    }
    return {
      id,
      givenName: traveler.givenName,
      familyName: traveler.familyName,
      bornOn: traveler.bornOn,
      gender: traveler.gender ?? "m",
      title: traveler.title,
      email: traveler.email,
      phoneNumber: traveler.phone,
    };
  });

  const order = await createDuffelOrder({
    offerId: offer.id || offerId,
    amount: offer.totalAmount,
    currency: offer.totalCurrency,
    passengers,
    idempotencyKey,
    type: "instant",
  });

  return {
    providerOrderId: order.orderId,
    confirmationCode: order.bookingReference ?? order.pnr,
    pnr: order.pnr ?? order.bookingReference,
  };
}

async function executeNuitee(
  booking: Booking,
  travelers: ExecuteTraveler[],
): Promise<{ providerOrderId: string; confirmationCode: string | null; pnr: string | null }> {
  const meta = asRecord(booking.metadataJson);
  const existingBooking = metaString(meta, "nuiteeBookingId");
  if (existingBooking) {
    return {
      providerOrderId: existingBooking,
      confirmationCode:
        metaString(meta, "confirmationCode") ?? metaString(meta, "hotelConfirmationCode"),
      pnr: null,
    };
  }

  const prebookId =
    metaString(meta, "prebookId") ||
    (booking.providerOrderId && !booking.providerOrderId.startsWith("off_")
      ? booking.providerOrderId
      : null);
  if (!prebookId) {
    throw new ExecuteBookingError(
      "missing_prebook",
      "This stay booking is missing a Nuitee prebook id",
    );
  }

  const primary = travelers[0]!;
  // Nuitee requires exactly one primary guest per room with a valid 1-based occupancyNumber.
  const rawRoomCount =
    typeof meta.roomCount === "number" && meta.roomCount >= 1
      ? Math.round(meta.roomCount)
      : Array.isArray(meta.occupancies) && meta.occupancies.length >= 1
        ? meta.occupancies.length
        : 1;
  const guests = Array.from({ length: rawRoomCount }, (_, roomIndex) => {
    const guest = travelers[roomIndex] ?? primary;
    return {
      occupancyNumber: roomIndex + 1,
      firstName: guest.givenName,
      lastName: guest.familyName,
      email: guest.email,
      phone: guest.phone,
    };
  });

  let result;
  try {
    result = await bookStayOffer({
      prebookId,
      clientReference: booking.id,
      holder: {
        firstName: primary.givenName,
        lastName: primary.familyName,
        email: primary.email,
        phone: primary.phone,
      },
      guests,
    });
  } catch (error) {
    const isTimeout =
      (error instanceof ProviderHttpError && error.status === 504) ||
      (error instanceof Error && /timed out|timeout|abort/i.test(error.message));
    if (!isTimeout) throw error;

    // A book timeout leaves the supplier outcome unknown: check by clientReference before releasing the hold.
    const verified = await findNuiteeBookingByClientReference(booking.id).catch(() => null);
    if (verified?.bookingId) {
      result = verified;
    } else {
      throw new ExecuteBookingError(
        "booking_pending",
        "The hotel is still confirming your booking. Your card hold is kept active while we wait for confirmation.",
        202,
        false,
      );
    }
  }

  return {
    providerOrderId: result.bookingId,
    confirmationCode: result.confirmationCode ?? result.hotelConfirmationCode,
    pnr: null,
  };
}

/**
 * Book with Duffel or Nuitee after the Stripe hold is ready, then capture.
 * Retries with the same idempotency key never create a second supplier booking.
 */
export async function executeBooking(
  db: TravisDb,
  input: ExecuteBookingInput,
): Promise<ExecuteBookingResult> {
  const travelers = requireTravelers(input.travelers);
  const idempotencyKey =
    (input.idempotencyKey?.trim() || `execute:${input.bookingId}`).slice(0, 200);

  let booking = await loadBooking(db, input.bookingId);
  const meta = asRecord(booking.metadataJson);
  const priorKey = metaString(meta, "executionIdempotencyKey");

  if (booking.status === "confirmed") {
    if (priorKey && priorKey !== idempotencyKey) {
      throw new IdempotencyOwnershipError("idempotencyKey belongs to another execution");
    }
    return {
      bookingId: booking.id,
      status: booking.status,
      provider: booking.provider,
      bookingType: booking.bookingType,
      providerOrderId: booking.providerOrderId,
      confirmationCode:
        metaString(meta, "confirmationCode") ??
        metaString(meta, "bookingReference") ??
        metaString(meta, "pnr") ??
        booking.providerOrderId,
      pnr: metaString(meta, "pnr") ?? metaString(meta, "bookingReference"),
      ledgerId: null,
      replayed: true,
      captured: true,
    };
  }

  if (booking.status === "failed_released") {
    if (priorKey === idempotencyKey) {
      throw new ExecuteBookingError(
        "provider_failed",
        metaString(meta, "executionFailureReason") ||
          "The supplier could not complete this booking. Your card hold was released.",
        409,
        true,
      );
    }
    throw new ExecuteBookingError(
      "invalid_status",
      "This booking already failed and the card hold was released. Start checkout again.",
      409,
      true,
    );
  }

  const hold = await ensureAuthorizedHold(db, booking, input.stripe);
  booking = hold.booking;

  if (hold.paymentIntent.status === "succeeded" && booking.status === "confirmed") {
    return {
      bookingId: booking.id,
      status: "confirmed",
      provider: booking.provider,
      bookingType: booking.bookingType,
      providerOrderId: booking.providerOrderId,
      confirmationCode: booking.providerOrderId,
      pnr: metaString(asRecord(booking.metadataJson), "pnr"),
      ledgerId: null,
      replayed: true,
      captured: true,
    };
  }

  booking = await mergeBookingMetadata(db, booking, {
    executionIdempotencyKey: idempotencyKey,
    executionStartedAt: new Date().toISOString(),
  });

  let providerOrderId: string;
  let confirmationCode: string | null;
  let pnr: string | null;

  try {
    if (booking.provider === "duffel" && booking.bookingType === "flight") {
      const result = await executeDuffel(db, booking, travelers, idempotencyKey);
      providerOrderId = result.providerOrderId;
      confirmationCode = result.confirmationCode;
      pnr = result.pnr;
    } else if (booking.provider === "nuitee" && booking.bookingType === "stay") {
      const result = await executeNuitee(booking, travelers);
      providerOrderId = result.providerOrderId;
      confirmationCode = result.confirmationCode;
      pnr = result.pnr;
    } else {
      throw new ExecuteBookingError(
        "unsupported_provider",
        `Live booking is not available for ${booking.provider} ${booking.bookingType} yet`,
      );
    }
  } catch (error) {
    if (error instanceof ExecuteBookingError && error.released) throw error;
    if (error instanceof ExecuteBookingError && error.code === "partial_split_booking") throw error;
    if (error instanceof ExecuteBookingError && error.code === "booking_pending") {
      await mergeBookingMetadata(db, booking, {
        executionIdempotencyKey: idempotencyKey,
        nuiteePendingConfirmationAt: new Date().toISOString(),
      });
      throw error;
    }
    const reason =
      error instanceof ExecuteBookingError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Supplier booking failed";
    const failed = await markFailedReleased(db, booking, {
      paymentIntentId: booking.stripePaymentIntentId!,
      idempotencyKey,
      reason,
      stripe: input.stripe,
    });
    throw new ExecuteBookingError(
      error instanceof ExecuteBookingError ? error.code : "provider_failed",
      `${reason}. Your card hold was released and you were not charged.`,
      error instanceof ExecuteBookingError ? error.status : 502,
      true,
    );
  }

  booking = await mergeBookingMetadata(db, booking, {
    executionIdempotencyKey: idempotencyKey,
    ...(booking.provider === "duffel"
      ? {
          duffelOrderId: providerOrderId,
          bookingReference: confirmationCode,
          pnr,
        }
      : {
          nuiteeBookingId: providerOrderId,
          confirmationCode,
          hotelConfirmationCode: confirmationCode,
        }),
  });

  await db
    .update(schema.bookings)
    .set({
      providerOrderId,
      updatedAt: new Date(),
    })
    .where(eq(schema.bookings.id, booking.id));

  const member =
    input.payerMemberId
      ? { id: input.payerMemberId }
      : await findTripMembership(db, booking.tripId, input.actorUserId);
  if (!member?.id) {
    // Supplier booking already exists. Keep the hold and ask for a retry capture.
    throw new ExecuteBookingError(
      "membership_required",
      `Booking was created with the supplier (${confirmationCode || providerOrderId}) but trip membership is missing for capture. Contact support with this reference.`,
      403,
      false,
    );
  }

  try {
    const captured = await captureBookingHold(db, {
      bookingId: booking.id,
      payerMemberId: member.id,
      splits: [{ memberId: member.id, amountCents: booking.amountCents }],
      note: confirmationCode
        ? `Provider confirmation ${confirmationCode}`
        : `Provider order ${providerOrderId}`,
      idempotencyKey,
      actorUserId: input.actorUserId,
      stripe: input.stripe,
    });

    const confirmedMeta = asRecord(captured.booking.metadataJson);
    return {
      bookingId: captured.booking.id,
      status: captured.booking.status,
      provider: captured.booking.provider,
      bookingType: captured.booking.bookingType,
      providerOrderId: captured.booking.providerOrderId,
      confirmationCode:
        metaString(confirmedMeta, "confirmationCode") ??
        metaString(confirmedMeta, "bookingReference") ??
        metaString(confirmedMeta, "pnr") ??
        confirmationCode ??
        captured.booking.providerOrderId,
      pnr: metaString(confirmedMeta, "pnr") ?? pnr,
      ledgerId: captured.ledgerId,
      replayed: false,
      captured: true,
    };
  } catch (error) {
    // Provider already booked. Do not release the hold blindly; surface the capture error.
    const message = error instanceof Error ? error.message : "Failed to capture payment";
    throw new ExecuteBookingError(
      "capture_failed",
      `Booking was created with the supplier (${confirmationCode || providerOrderId}) but card capture failed: ${message}`,
      502,
      false,
    );
  }
}

export function isExecuteBookingError(error: unknown): error is ExecuteBookingError {
  return error instanceof ExecuteBookingError;
}
