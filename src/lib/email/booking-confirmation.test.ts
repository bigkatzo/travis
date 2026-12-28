import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendTravisEmailMock, renderMock } = vi.hoisted(() => ({
  sendTravisEmailMock: vi.fn(),
  renderMock: vi.fn(),
}));

vi.mock("@/lib/mail", () => ({
  sendTravisEmail: (...args: unknown[]) => sendTravisEmailMock(...args),
}));

vi.mock("@/lib/email/templates", () => ({
  renderBookingConfirmationEmail: (...args: unknown[]) => renderMock(...args),
}));

import { sendBookingConfirmationForBooking } from "./booking-confirmation";

const BOOKING = {
  id: "11111111-1111-1111-1111-111111111111",
  tripId: "22222222-2222-2222-2222-222222222222",
  userId: "user_1",
  provider: "duffel",
  providerOrderId: "ord_1",
  bookingType: "flight",
  status: "confirmed",
  currency: "USD",
  amountCents: 19900,
  stripePaymentIntentId: "pi_123",
  metadataJson: { title: "UX TLV-MAD" },
  createdAt: new Date("2026-06-01T12:00:00Z"),
  updatedAt: new Date("2026-06-01T12:00:00Z"),
};

function fakeDb(opts: {
  trip?: Record<string, unknown> | null;
  user?: Record<string, unknown> | null;
  alreadySent?: boolean;
}) {
  let selectCount = 0;
  return {
    update: () => ({
      set: () => ({
        where: () => ({
          returning: async () => (opts.alreadySent ? [] : [{ id: BOOKING.id }]),
        }),
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            selectCount += 1;
            if (selectCount === 1) return opts.trip ? [opts.trip] : [];
            return opts.user ? [opts.user] : [];
          },
        }),
      }),
    }),
  };
}

describe("sendBookingConfirmationForBooking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.TRAVIS_ALLOW_EMAIL_IN_TEST;
    delete process.env.RESEND_API_KEY;
    renderMock.mockReturnValue({
      subject: "Booking confirmed · UX TLV-MAD",
      html: "<p>ok</p>",
      text: "ok",
    });
  });

  afterEach(() => {
    delete process.env.TRAVIS_ALLOW_EMAIL_IN_TEST;
    delete process.env.RESEND_API_KEY;
  });

  it("never sends live email in test env even when RESEND_API_KEY is set", async () => {
    process.env.RESEND_API_KEY = "re_test_key";

    const result = await sendBookingConfirmationForBooking(fakeDb({
      trip: { id: BOOKING.tripId, title: "Madrid", slug: "mad-9k4x7p2q", destination: "Madrid" },
      user: { id: "user_1", email: "a@travis.run" },
    }) as never, BOOKING as never);

    expect(result).toEqual({ sent: false, reason: "test_env" });
    expect(sendTravisEmailMock).not.toHaveBeenCalled();
  });

  it("no-ops gracefully when RESEND_API_KEY is missing", async () => {
    process.env.TRAVIS_ALLOW_EMAIL_IN_TEST = "1";

    const result = await sendBookingConfirmationForBooking(fakeDb({
      trip: { id: BOOKING.tripId, title: "Madrid", slug: "mad-9k4x7p2q", destination: "Madrid" },
      user: { id: "user_1", email: "a@travis.run" },
    }) as never, BOOKING as never);

    expect(result.sent).toBe(false);
    expect(result.reason).toBe("resend_unset");
    expect(sendTravisEmailMock).not.toHaveBeenCalled();
  });

  it("sends branded confirmation when Resend is configured", async () => {
    process.env.TRAVIS_ALLOW_EMAIL_IN_TEST = "1";
    process.env.RESEND_API_KEY = "re_live_key";
    sendTravisEmailMock.mockResolvedValue(undefined);

    const result = await sendBookingConfirmationForBooking(fakeDb({
      trip: { id: BOOKING.tripId, title: "Madrid wedding", slug: "mad-9k4x7p2q", destination: "Madrid" },
      user: { id: "user_1", email: "captain@travis.run", name: "Kat" },
    }) as never, BOOKING as never);

    expect(result).toEqual({ sent: true });
    expect(renderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tripTitle: "Madrid wedding",
        itemType: "Flight",
        title: "UX TLV-MAD",
        confirmationCode: "ord_1",
      }),
    );
    expect(sendTravisEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "captain@travis.run",
        subject: "Booking confirmed · UX TLV-MAD",
      }),
    );
  });

  it("does not send a second confirmation for the same booking", async () => {
    process.env.TRAVIS_ALLOW_EMAIL_IN_TEST = "1";
    process.env.RESEND_API_KEY = "re_live_key";
    const result = await sendBookingConfirmationForBooking(fakeDb({
      trip: { id: BOOKING.tripId, title: "Madrid", slug: "mad-9k4x7p2q" },
      user: { id: "user_1", email: "a@travis.run" },
      alreadySent: true,
    }) as never, BOOKING as never);
    expect(result).toEqual({ sent: false, reason: "already_sent" });
    expect(sendTravisEmailMock).not.toHaveBeenCalled();
  });
});
