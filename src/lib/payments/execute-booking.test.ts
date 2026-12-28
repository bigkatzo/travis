import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  retrieveMock,
  captureMock,
  cancelMock,
  createFlightOrderMock,
  refreshFlightOfferMock,
  bookStayOfferMock,
  notifyMock,
  assertBookingMutatorMock,
  findTripMembershipMock,
} = vi.hoisted(() => ({
  retrieveMock: vi.fn(),
  captureMock: vi.fn(),
  cancelMock: vi.fn(),
  createFlightOrderMock: vi.fn(),
  refreshFlightOfferMock: vi.fn(),
  bookStayOfferMock: vi.fn(),
  notifyMock: vi.fn(),
  assertBookingMutatorMock: vi.fn(),
  findTripMembershipMock: vi.fn(),
}));

vi.mock("stripe", () => {
  class StripeMock {
    paymentIntents = {
      retrieve: retrieveMock,
      capture: captureMock,
      cancel: cancelMock,
    };
  }
  return { default: StripeMock };
});

vi.mock("@/lib/providers/duffel", () => ({
  createFlightOrder: (...args: unknown[]) => createFlightOrderMock(...args),
  refreshFlightOffer: (...args: unknown[]) => refreshFlightOfferMock(...args),
}));

vi.mock("@/lib/providers/nuitee", () => ({
  bookStayOffer: (...args: unknown[]) => bookStayOfferMock(...args),
}));

vi.mock("@/lib/email/booking-confirmation", () => ({
  notifyBookingConfirmed: (...args: unknown[]) => notifyMock(...args),
}));

vi.mock("@/lib/trips/access", () => ({
  assertBookingMutator: (...args: unknown[]) => assertBookingMutatorMock(...args),
  findTripMembership: (...args: unknown[]) => findTripMembershipMock(...args),
}));

import { BookingExecutionError, executeBooking } from "./execute-booking";

type Row = Record<string, unknown>;

function makeBooking(overrides: Row = {}): Row {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    tripId: "22222222-2222-2222-2222-222222222222",
    userId: "user_1",
    provider: "duffel",
    bookingType: "flight",
    status: "authorized",
    currency: "USD",
    amountCents: 41250,
    providerOrderId: "off_testOffer",
    stripePaymentIntentId: "pi_123",
    metadataJson: { duffelOfferId: "off_testOffer", title: "AA · JFK to MAD" },
    ...overrides,
  };
}

function makeDb(booking: Row, ledger: Row[] = []) {
  let selectCount = 0;
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            selectCount += 1;
            // 1: ledger idempotency lookup
            if (selectCount === 1) return ledger.slice(0, 1);
            return ledger.slice(0, 1);
          },
        }),
      }),
    }),
    update: () => ({
      set: (values: Row) => ({
        where: () => ({
          returning: async () => {
            Object.assign(booking, values);
            return [booking];
          },
        }),
      }),
    }),
    insert: () => ({
      values: (values: Row) => ({
        returning: async () => {
          const row = { id: "33333333-3333-3333-3333-333333333333", ...values };
          ledger.push(row);
          return [{ id: row.id }];
        },
      }),
    }),
  };
}

describe("executeBooking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test_travis";
    findTripMembershipMock.mockResolvedValue({
      id: "44444444-4444-4444-4444-444444444444",
    });
    retrieveMock.mockResolvedValue({ id: "pi_123", status: "requires_capture" });
    captureMock.mockResolvedValue({ id: "pi_123", status: "succeeded" });
    cancelMock.mockResolvedValue({ id: "pi_123", status: "canceled" });
    notifyMock.mockResolvedValue(undefined);
    refreshFlightOfferMock.mockResolvedValue({
      id: "off_testOffer",
      totalAmount: "412.50",
      totalCurrency: "USD",
      rawPassengerIds: ["pas_1"],
      paymentRequirements: { requiresInstantPayment: true },
    });
    createFlightOrderMock.mockResolvedValue({
      orderId: "ord_live_1",
      bookingReference: "ABC123",
      totalAmount: "412.50",
      totalCurrency: "USD",
      raw: {},
    });
    bookStayOfferMock.mockResolvedValue({
      bookingId: "lite_book_1",
      confirmationCode: "HTL-778",
      status: "CONFIRMED",
      hotelConfirmationCode: "HTL-778",
      raw: {},
    });
  });

  it("books Duffel, captures Stripe, and returns the PNR", async () => {
    const booking = makeBooking();
    const ledger: Row[] = [];
    assertBookingMutatorMock.mockResolvedValue({ ok: true, booking });

    const result = await executeBooking(makeDb(booking, ledger) as never, {
      bookingId: booking.id as string,
      actorUserId: "user_1",
      idempotencyKey: "execute:11111111-1111-1111-1111-111111111111",
      actorEmail: "a@travis.run",
      actorName: "Ada Lovelace",
    });

    expect(createFlightOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        offerId: "off_testOffer",
        amount: "412.50",
        currency: "USD",
      }),
    );
    expect(captureMock).toHaveBeenCalledWith("pi_123", {});
    expect(cancelMock).not.toHaveBeenCalled();
    expect(notifyMock).toHaveBeenCalled();
    expect(result).toMatchObject({
      status: "confirmed",
      confirmationCode: "ABC123",
      bookingReference: "ABC123",
      providerOrderId: "ord_live_1",
      replayed: false,
    });
    expect(booking.status).toBe("confirmed");
    expect(booking.providerOrderId).toBe("ord_live_1");
    expect(ledger[0].entryType).toBe("booking_charge");
  });

  it("books Nuitee stays then captures the Stripe hold", async () => {
    const booking = makeBooking({
      provider: "nuitee",
      bookingType: "stay",
      providerOrderId: "pb_123",
      metadataJson: { prebookId: "pb_123", title: "Hotel Coral" },
    });
    assertBookingMutatorMock.mockResolvedValue({ ok: true, booking });

    const result = await executeBooking(makeDb(booking) as never, {
      bookingId: booking.id as string,
      actorUserId: "user_1",
      idempotencyKey: "execute:stay-1",
      actorEmail: "a@travis.run",
      actorName: "Ada Lovelace",
    });

    expect(bookStayOfferMock).toHaveBeenCalledWith(
      expect.objectContaining({
        prebookId: "pb_123",
        clientReference: booking.id,
      }),
    );
    expect(captureMock).toHaveBeenCalledWith("pi_123", {});
    expect(result.confirmationCode).toBe("HTL-778");
    expect(booking.providerOrderId).toBe("lite_book_1");
    expect(booking.status).toBe("confirmed");
  });

  it("releases the Stripe hold and marks failed_released when Duffel fails", async () => {
    const booking = makeBooking();
    assertBookingMutatorMock.mockResolvedValue({ ok: true, booking });
    createFlightOrderMock.mockRejectedValue(new Error("offer expired"));

    await expect(
      executeBooking(makeDb(booking) as never, {
        bookingId: booking.id as string,
        actorUserId: "user_1",
        idempotencyKey: "execute:fail-1",
        actorEmail: "a@travis.run",
        actorName: "Ada Lovelace",
      }),
    ).rejects.toMatchObject({
      name: "BookingExecutionError",
      code: "provider_booking_failed",
      released: true,
    });

    expect(cancelMock).toHaveBeenCalledWith("pi_123");
    expect(captureMock).not.toHaveBeenCalled();
    expect(booking.status).toBe("failed_released");
  });

  it("releases the Stripe hold when Nuitee book fails", async () => {
    const booking = makeBooking({
      provider: "nuitee",
      bookingType: "stay",
      providerOrderId: "pb_123",
      metadataJson: { prebookId: "pb_123" },
    });
    assertBookingMutatorMock.mockResolvedValue({ ok: true, booking });
    bookStayOfferMock.mockRejectedValue(new Error("rate gone"));

    await expect(
      executeBooking(makeDb(booking) as never, {
        bookingId: booking.id as string,
        actorUserId: "user_1",
        idempotencyKey: "execute:fail-stay",
        actorEmail: "a@travis.run",
        actorName: "Ada Lovelace",
      }),
    ).rejects.toBeInstanceOf(BookingExecutionError);

    expect(cancelMock).toHaveBeenCalledWith("pi_123");
    expect(booking.status).toBe("failed_released");
  });

  it("is idempotent on duplicate execution keys", async () => {
    const booking = makeBooking({
      status: "confirmed",
      providerOrderId: "ord_live_1",
      metadataJson: { bookingReference: "ABC123", confirmationCode: "ABC123" },
    });
    const ledger = [
      {
        id: "33333333-3333-3333-3333-333333333333",
        tripId: booking.tripId,
        bookingId: booking.id,
        entryType: "booking_charge",
        idempotencyKey: "execute:dup",
      },
    ];
    assertBookingMutatorMock.mockResolvedValue({ ok: true, booking });

    const result = await executeBooking(makeDb(booking, ledger) as never, {
      bookingId: booking.id as string,
      actorUserId: "user_1",
      idempotencyKey: "execute:dup",
    });

    expect(createFlightOrderMock).not.toHaveBeenCalled();
    expect(captureMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      replayed: true,
      confirmationCode: "ABC123",
      ledgerId: ledger[0].id,
    });
  });
});
