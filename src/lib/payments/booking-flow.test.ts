import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  captureMock,
  cancelMock,
  refundCreateMock,
  customersSearchMock,
  customersCreateMock,
  paymentIntentsCreateMock,
} = vi.hoisted(() => ({
  captureMock: vi.fn(),
  cancelMock: vi.fn(),
  refundCreateMock: vi.fn(),
  customersSearchMock: vi.fn(),
  customersCreateMock: vi.fn(),
  paymentIntentsCreateMock: vi.fn(),
}));

vi.mock("stripe", () => {
  class StripeMock {
    customers = {
      search: customersSearchMock,
      create: customersCreateMock,
    };
    paymentIntents = {
      create: paymentIntentsCreateMock,
      capture: captureMock,
      cancel: cancelMock,
    };
    refunds = {
      create: refundCreateMock,
    };
    webhooks = {
      constructEvent: vi.fn(),
    };
  }
  return { default: StripeMock };
});

import {
  assertLedgerIdempotencyOwnership,
  captureBookingHold,
  createBookingHold,
  IdempotencyOwnershipError,
  refundBooking,
  releaseBookingHold,
} from "./booking-flow";

vi.mock("@/lib/email/booking-confirmation", () => ({
  notifyBookingConfirmed: vi.fn().mockResolvedValue(undefined),
}));

type Row = Record<string, unknown>;

describe("booking-flow (mocked Stripe)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test_travis";
    customersSearchMock.mockResolvedValue({ data: [] });
    customersCreateMock.mockResolvedValue({ id: "cus_123" });
    paymentIntentsCreateMock.mockResolvedValue({
      id: "pi_123",
      client_secret: "pi_123_secret",
    });
    captureMock.mockResolvedValue({ id: "pi_123", status: "succeeded" });
    cancelMock.mockResolvedValue({ id: "pi_123", status: "canceled" });
    refundCreateMock.mockResolvedValue({ id: "re_123", amount: 5000 });
  });

  it("createBookingHold records pending_auth and returns clientSecret", async () => {
    const bookings: Row[] = [];
    const fakeDb = {
      insert: () => ({
        values: (values: Row) => ({
          returning: async () => {
            const row = {
              id: "11111111-1111-1111-1111-111111111111",
              ...values,
            };
            bookings.push(row);
            return [row];
          },
        }),
      }),
      update: () => ({
        set: (values: Row) => ({
          where: async () => {
            Object.assign(bookings[0], values);
          },
        }),
      }),
    };

    const result = await createBookingHold(fakeDb as never, {
      tripId: "22222222-2222-2222-2222-222222222222",
      userId: "user_1",
      email: "a@travis.run",
      amountCents: 12500,
      currency: "usd",
      provider: "duffel",
      bookingType: "flight",
    });

    expect(result).toEqual({
      bookingId: "11111111-1111-1111-1111-111111111111",
      paymentIntentId: "pi_123",
      clientSecret: "pi_123_secret",
    });
    expect(paymentIntentsCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 12500,
        currency: "usd",
        capture_method: "manual",
      }),
    );
    expect(bookings[0].status).toBe("pending_auth");
    expect(bookings[0].stripePaymentIntentId).toBe("pi_123");
  });

  it("captureBookingHold captures Stripe hold and writes ledger", async () => {
    const booking = {
      id: "11111111-1111-1111-1111-111111111111",
      tripId: "22222222-2222-2222-2222-222222222222",
      status: "authorized",
      currency: "USD",
      amountCents: 5000,
      stripePaymentIntentId: "pi_123",
    };
    const ledger: Row[] = [];

    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              if (ledger.length && ledger[0].idempotencyKey) {
                return ledger.slice(0, 1);
              }
              return [booking];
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

    // First select returns booking; idempotent select uses same chain - seed carefully.
    let selectCount = 0;
    fakeDb.select = () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            selectCount += 1;
            if (selectCount === 1) return [booking];
            return ledger.slice(0, 1);
          },
        }),
      }),
    });

    const result = await captureBookingHold(fakeDb as never, {
      bookingId: booking.id,
      payerMemberId: "44444444-4444-4444-4444-444444444444",
      splits: [
        { memberId: "44444444-4444-4444-4444-444444444444", amountCents: 2500 },
        { memberId: "55555555-5555-5555-5555-555555555555", amountCents: 2500 },
      ],
      idempotencyKey: "capture:pi_123",
    });

    expect(captureMock).toHaveBeenCalledWith("pi_123", {});
    expect(result.booking.status).toBe("confirmed");
    expect(result.ledgerId).toBe("33333333-3333-3333-3333-333333333333");
    expect(ledger[0].entryType).toBe("booking_charge");
    expect(ledger[0].amountCents).toBe(5000);
  });

  it("releaseBookingHold cancels the PaymentIntent", async () => {
    const booking = {
      id: "11111111-1111-1111-1111-111111111111",
      status: "authorized",
      stripePaymentIntentId: "pi_123",
    };
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [booking],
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
    };

    const updated = await releaseBookingHold(fakeDb as never, {
      bookingId: booking.id,
    });
    expect(cancelMock).toHaveBeenCalledWith("pi_123");
    expect(updated.status).toBe("cancelled");
  });

  it("refundBooking creates a Stripe refund and refund ledger row", async () => {
    const booking = {
      id: "11111111-1111-1111-1111-111111111111",
      tripId: "22222222-2222-2222-2222-222222222222",
      status: "confirmed",
      currency: "USD",
      amountCents: 5000,
      stripePaymentIntentId: "pi_123",
    };
    const ledger: Row[] = [];
    let selectCount = 0;
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              selectCount += 1;
              // 1: booking lookup, 2: pre-Stripe idempotency check (empty)
              if (selectCount === 1) return [booking];
              if (selectCount === 2) return [];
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
            const row = { id: "66666666-6666-6666-6666-666666666666", ...values };
            ledger.push(row);
            return [{ id: row.id }];
          },
        }),
      }),
    };

    const result = await refundBooking(fakeDb as never, {
      bookingId: booking.id,
      payerMemberId: "44444444-4444-4444-4444-444444444444",
      splits: [
        { memberId: "44444444-4444-4444-4444-444444444444", amountCents: 5000 },
      ],
      idempotencyKey: "refund:pi_123",
    });

    expect(refundCreateMock).toHaveBeenCalledWith(
      { payment_intent: "pi_123" },
      { idempotencyKey: "refund:pi_123" },
    );
    expect(result.refundId).toBe("re_123");
    expect(result.booking.status).toBe("refunded");
    expect(ledger[0].entryType).toBe("refund");
    expect(ledger[0].stripeRefundId).toBe("re_123");
  });

  it("refundBooking returns existing ledger refund before calling Stripe", async () => {
    const booking = {
      id: "11111111-1111-1111-1111-111111111111",
      tripId: "22222222-2222-2222-2222-222222222222",
      status: "refunded",
      currency: "USD",
      amountCents: 5000,
      stripePaymentIntentId: "pi_123",
    };
    const existingLedger = {
      id: "66666666-6666-6666-6666-666666666666",
      entryType: "refund",
      tripId: booking.tripId,
      bookingId: booking.id,
      idempotencyKey: "refund:pi_123",
      stripeRefundId: "re_existing",
    };
    let selectCount = 0;
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              selectCount += 1;
              if (selectCount === 1) return [booking];
              return [existingLedger];
            },
          }),
        }),
      }),
    };

    const result = await refundBooking(fakeDb as never, {
      bookingId: booking.id,
      payerMemberId: "44444444-4444-4444-4444-444444444444",
      splits: [
        { memberId: "44444444-4444-4444-4444-444444444444", amountCents: 5000 },
      ],
      idempotencyKey: "refund:pi_123",
    });

    expect(refundCreateMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      booking,
      refundId: "re_existing",
      ledgerId: existingLedger.id,
    });
  });

  it("refundBooking rejects idempotency keys owned by another booking", async () => {
    const booking = {
      id: "11111111-1111-1111-1111-111111111111",
      tripId: "22222222-2222-2222-2222-222222222222",
      status: "confirmed",
      currency: "USD",
      amountCents: 5000,
      stripePaymentIntentId: "pi_123",
    };
    const foreignLedger = {
      id: "66666666-6666-6666-6666-666666666666",
      entryType: "refund",
      tripId: "99999999-9999-9999-9999-999999999999",
      bookingId: "88888888-8888-8888-8888-888888888888",
      idempotencyKey: "refund:shared-key",
      stripeRefundId: "re_foreign",
    };
    let selectCount = 0;
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              selectCount += 1;
              if (selectCount === 1) return [booking];
              return [foreignLedger];
            },
          }),
        }),
      }),
    };

    await expect(
      refundBooking(fakeDb as never, {
        bookingId: booking.id,
        payerMemberId: "44444444-4444-4444-4444-444444444444",
        splits: [
          { memberId: "44444444-4444-4444-4444-444444444444", amountCents: 5000 },
        ],
        idempotencyKey: "refund:shared-key",
      }),
    ).rejects.toBeInstanceOf(IdempotencyOwnershipError);
    expect(refundCreateMock).not.toHaveBeenCalled();
  });
});

describe("assertLedgerIdempotencyOwnership", () => {
  it("allows matching trip and booking", () => {
    expect(() =>
      assertLedgerIdempotencyOwnership(
        { tripId: "t1", bookingId: "b1", entryType: "refund" },
        { tripId: "t1", bookingId: "b1", entryType: "refund" },
      ),
    ).not.toThrow();
  });

  it("rejects a replay onto an entry with no booking", () => {
    expect(() =>
      assertLedgerIdempotencyOwnership(
        { tripId: "t1", bookingId: null, entryType: "refund" },
        { tripId: "t1", bookingId: "b1", entryType: "refund" },
      ),
    ).toThrow(IdempotencyOwnershipError);
  });

  it("rejects cross-trip collisions", () => {
    expect(() =>
      assertLedgerIdempotencyOwnership(
        { tripId: "t-other", bookingId: "b1" },
        { tripId: "t1", bookingId: "b1" },
      ),
    ).toThrow(IdempotencyOwnershipError);
  });
});
