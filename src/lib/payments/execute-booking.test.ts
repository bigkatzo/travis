import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  retrieveMock,
  captureMock,
  cancelMock,
  createDuffelOrderMock,
  refreshFlightOfferMock,
  bookStayOfferMock,
  findTripMembershipMock,
  notifyBookingConfirmedMock,
} = vi.hoisted(() => ({
  retrieveMock: vi.fn(),
  captureMock: vi.fn(),
  cancelMock: vi.fn(),
  createDuffelOrderMock: vi.fn(),
  refreshFlightOfferMock: vi.fn(),
  bookStayOfferMock: vi.fn(),
  findTripMembershipMock: vi.fn(),
  notifyBookingConfirmedMock: vi.fn(),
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
  createDuffelOrder: (...args: unknown[]) => createDuffelOrderMock(...args),
  refreshFlightOffer: (...args: unknown[]) => refreshFlightOfferMock(...args),
}));

vi.mock("@/lib/providers/nuitee", () => ({
  bookStayOffer: (...args: unknown[]) => bookStayOfferMock(...args),
}));

vi.mock("@/lib/trips/access", () => ({
  findTripMembership: (...args: unknown[]) => findTripMembershipMock(...args),
}));

vi.mock("@/lib/email/booking-confirmation", () => ({
  notifyBookingConfirmed: (...args: unknown[]) => notifyBookingConfirmedMock(...args),
}));

import { executeBooking, ExecuteBookingError } from "./execute-booking";

const BOOKING_ID = "11111111-1111-1111-1111-111111111111";
const TRIP_ID = "22222222-2222-2222-2222-222222222222";
const MEMBER_ID = "44444444-4444-4444-4444-444444444444";

type Row = Record<string, unknown>;

function traveler() {
  return {
    givenName: "Ada",
    familyName: "Lovelace",
    email: "ada@travis.run",
    phone: "+15551234567",
    bornOn: "1990-01-15",
    gender: "f" as const,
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
            // 1: loadBooking, 2: captureBookingHold booking, 3: ledger idempotency
            if (selectCount <= 2) return [booking];
            return ledger.slice(0, 1);
          },
        }),
      }),
    }),
    update: () => ({
      set: (values: Row) => ({
        where: () => {
          Object.assign(booking, values, { updatedAt: new Date() });
          return {
            returning: async () => [booking],
            then(
              onFulfilled: (value: unknown) => unknown,
              onRejected?: (reason: unknown) => unknown,
            ) {
              return Promise.resolve([]).then(onFulfilled, onRejected);
            },
          };
        },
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
    retrieveMock.mockResolvedValue({ id: "pi_123", status: "requires_capture" });
    captureMock.mockResolvedValue({ id: "pi_123", status: "succeeded" });
    cancelMock.mockResolvedValue({ id: "pi_123", status: "canceled" });
    findTripMembershipMock.mockResolvedValue({ id: MEMBER_ID });
    notifyBookingConfirmedMock.mockResolvedValue(undefined);
  });

  it("books Duffel, captures Stripe, and stores PNR on success", async () => {
    const booking: Row = {
      id: BOOKING_ID,
      tripId: TRIP_ID,
      userId: "user_1",
      provider: "duffel",
      bookingType: "flight",
      status: "authorized",
      currency: "USD",
      amountCents: 25000,
      stripePaymentIntentId: "pi_123",
      providerOrderId: "off_abc",
      metadataJson: { duffelOfferId: "off_abc" },
    };
    const ledger: Row[] = [];
    const db = makeDb(booking, ledger);

    refreshFlightOfferMock.mockResolvedValue({
      id: "off_abc",
      totalAmount: "250.00",
      totalCurrency: "USD",
      rawPassengerIds: ["pas_1"],
    });
    createDuffelOrderMock.mockResolvedValue({
      orderId: "ord_123",
      bookingReference: "ABCDEF",
      pnr: "ABCDEF",
      totalAmount: "250.00",
      totalCurrency: "USD",
      raw: {},
    });

    const result = await executeBooking(db as never, {
      bookingId: BOOKING_ID,
      actorUserId: "user_1",
      travelers: [traveler()],
      idempotencyKey: "execute:test-duffel",
    });

    expect(createDuffelOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        offerId: "off_abc",
        idempotencyKey: "execute:test-duffel",
      }),
    );
    expect(captureMock).toHaveBeenCalledWith("pi_123", {});
    expect(cancelMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      status: "confirmed",
      providerOrderId: "ord_123",
      confirmationCode: "ABCDEF",
      pnr: "ABCDEF",
      captured: true,
      replayed: false,
    });
    expect(booking.status).toBe("confirmed");
    expect(booking.providerOrderId).toBe("ord_123");
    expect(ledger[0]?.entryType).toBe("booking_charge");
    expect(notifyBookingConfirmedMock).toHaveBeenCalled();
  });

  it("books Nuitee stay, captures Stripe, and stores confirmation code", async () => {
    const booking: Row = {
      id: BOOKING_ID,
      tripId: TRIP_ID,
      userId: "user_1",
      provider: "nuitee",
      bookingType: "stay",
      status: "authorized",
      currency: "USD",
      amountCents: 48000,
      stripePaymentIntentId: "pi_123",
      providerOrderId: "prebook_1",
      metadataJson: { prebookId: "prebook_1" },
    };
    const db = makeDb(booking);

    bookStayOfferMock.mockResolvedValue({
      bookingId: "lite_99",
      confirmationCode: "HTL-555",
      status: "CONFIRMED",
      hotelConfirmationCode: "HTL-555",
      raw: {},
    });

    const result = await executeBooking(db as never, {
      bookingId: BOOKING_ID,
      actorUserId: "user_1",
      travelers: [traveler()],
      idempotencyKey: "execute:test-nuitee",
    });

    expect(bookStayOfferMock).toHaveBeenCalledWith(
      expect.objectContaining({
        prebookId: "prebook_1",
        clientReference: BOOKING_ID,
      }),
    );
    expect(captureMock).toHaveBeenCalled();
    expect(result.confirmationCode).toBe("HTL-555");
    expect(result.providerOrderId).toBe("lite_99");
    expect(booking.status).toBe("confirmed");
  });

  it("releases the Stripe hold and marks failed_released when the provider fails", async () => {
    const booking: Row = {
      id: BOOKING_ID,
      tripId: TRIP_ID,
      userId: "user_1",
      provider: "duffel",
      bookingType: "flight",
      status: "authorized",
      currency: "USD",
      amountCents: 25000,
      stripePaymentIntentId: "pi_123",
      providerOrderId: "off_abc",
      metadataJson: { duffelOfferId: "off_abc" },
    };
    const db = makeDb(booking);

    refreshFlightOfferMock.mockResolvedValue({
      id: "off_abc",
      totalAmount: "250.00",
      totalCurrency: "USD",
      rawPassengerIds: ["pas_1"],
    });
    createDuffelOrderMock.mockRejectedValue(new Error("offer expired at supplier"));

    await expect(
      executeBooking(db as never, {
        bookingId: BOOKING_ID,
        actorUserId: "user_1",
        travelers: [traveler()],
        idempotencyKey: "execute:test-fail",
      }),
    ).rejects.toMatchObject({
      name: "ExecuteBookingError",
      code: "provider_failed",
      released: true,
    });

    expect(cancelMock).toHaveBeenCalledWith("pi_123");
    expect(captureMock).not.toHaveBeenCalled();
    expect(booking.status).toBe("failed_released");
    expect((booking.metadataJson as Row).executionIdempotencyKey).toBe("execute:test-fail");
  });

  it("replays a confirmed booking for the same idempotency key without rebooking", async () => {
    const booking: Row = {
      id: BOOKING_ID,
      tripId: TRIP_ID,
      userId: "user_1",
      provider: "duffel",
      bookingType: "flight",
      status: "confirmed",
      currency: "USD",
      amountCents: 25000,
      stripePaymentIntentId: "pi_123",
      providerOrderId: "ord_123",
      metadataJson: {
        executionIdempotencyKey: "execute:replay",
        bookingReference: "ABCDEF",
        pnr: "ABCDEF",
      },
    };
    const db = makeDb(booking);

    const result = await executeBooking(db as never, {
      bookingId: BOOKING_ID,
      actorUserId: "user_1",
      travelers: [traveler()],
      idempotencyKey: "execute:replay",
    });

    expect(result.replayed).toBe(true);
    expect(result.confirmationCode).toBe("ABCDEF");
    expect(createDuffelOrderMock).not.toHaveBeenCalled();
    expect(bookStayOfferMock).not.toHaveBeenCalled();
    expect(captureMock).not.toHaveBeenCalled();
    expect(retrieveMock).not.toHaveBeenCalled();
  });

  it("returns the prior failure for a duplicate execute after failed_released", async () => {
    const booking: Row = {
      id: BOOKING_ID,
      tripId: TRIP_ID,
      userId: "user_1",
      provider: "nuitee",
      bookingType: "stay",
      status: "failed_released",
      currency: "USD",
      amountCents: 10000,
      stripePaymentIntentId: "pi_123",
      providerOrderId: "prebook_1",
      metadataJson: {
        executionIdempotencyKey: "execute:dup-fail",
        executionFailureReason: "rate gone",
      },
    };
    const db = makeDb(booking);

    await expect(
      executeBooking(db as never, {
        bookingId: BOOKING_ID,
        actorUserId: "user_1",
        travelers: [traveler()],
        idempotencyKey: "execute:dup-fail",
      }),
    ).rejects.toBeInstanceOf(ExecuteBookingError);

    expect(bookStayOfferMock).not.toHaveBeenCalled();
    expect(cancelMock).not.toHaveBeenCalled();
  });
});
