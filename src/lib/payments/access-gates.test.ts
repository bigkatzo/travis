/**
 * Route-level auth / membership / ownership gates for ledger + payment mutations.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getSessionMock,
  isDatabaseConfiguredMock,
  isAuthConfiguredMock,
  isStripeConfiguredMock,
  requireDbMock,
  resolveTripBySlugOrIdMock,
  findTripMembershipMock,
  assertBookingMutatorMock,
  captureBookingHoldMock,
  releaseBookingHoldMock,
  refundBookingMock,
  createBookingHoldMock,
  resolveExploreItemPriceMock,
  executeBookingMock,
} = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
  isDatabaseConfiguredMock: vi.fn(),
  isAuthConfiguredMock: vi.fn(),
  isStripeConfiguredMock: vi.fn(),
  requireDbMock: vi.fn(),
  resolveTripBySlugOrIdMock: vi.fn(),
  findTripMembershipMock: vi.fn(),
  assertBookingMutatorMock: vi.fn(),
  captureBookingHoldMock: vi.fn(),
  releaseBookingHoldMock: vi.fn(),
  refundBookingMock: vi.fn(),
  createBookingHoldMock: vi.fn(),
  resolveExploreItemPriceMock: vi.fn(),
  executeBookingMock: vi.fn(),
}));

vi.mock("next/server", () => ({
  connection: async () => undefined,
  NextResponse: {
    json: (data: unknown, init?: { status?: number; headers?: HeadersInit }) =>
      Response.json(data, init),
  },
}));

vi.mock("@/db", () => ({
  isDatabaseConfigured: () => isDatabaseConfiguredMock(),
  isAuthConfigured: undefined,
  requireDb: () => requireDbMock(),
  schema: { ledgerEntries: {} },
}));

vi.mock("@/lib/auth", () => ({
  isAuthConfigured: () => isAuthConfiguredMock(),
  getAuth: () => ({
    api: {
      getSession: getSessionMock,
    },
  }),
}));

vi.mock("@/lib/trips/access", () => ({
  resolveTripBySlugOrId: (...args: unknown[]) => resolveTripBySlugOrIdMock(...args),
  findTripMembership: (...args: unknown[]) => findTripMembershipMock(...args),
  assertBookingMutator: (...args: unknown[]) => assertBookingMutatorMock(...args),
}));

vi.mock("@/lib/payments/stripe", () => ({
  isStripeConfigured: () => isStripeConfiguredMock(),
}));

vi.mock("@/lib/payments/booking-flow", () => ({
  captureBookingHold: (...args: unknown[]) => captureBookingHoldMock(...args),
  releaseBookingHold: (...args: unknown[]) => releaseBookingHoldMock(...args),
  refundBooking: (...args: unknown[]) => refundBookingMock(...args),
  createBookingHold: (...args: unknown[]) => createBookingHoldMock(...args),
}));

vi.mock("@/lib/payments/offer-pricing", async () => {
  const actual = await vi.importActual<typeof import("@/lib/payments/offer-pricing")>(
    "@/lib/payments/offer-pricing",
  );
  return {
    ...actual,
    resolveExploreItemPrice: (...args: unknown[]) => resolveExploreItemPriceMock(...args),
  };
});

vi.mock("@/lib/payments/execute-booking", async () => {
  const actual = await vi.importActual<typeof import("@/lib/payments/execute-booking")>(
    "@/lib/payments/execute-booking",
  );
  return {
    ...actual,
    executeBooking: (...args: unknown[]) => executeBookingMock(...args),
  };
});

import { GET as ledgerGet, POST as ledgerPost } from "@/app/api/trips/[slug]/ledger/route";
import { POST as capturePost } from "@/app/api/payments/capture/route";
import { POST as releasePost } from "@/app/api/payments/release/route";
import { POST as refundPost } from "@/app/api/payments/refund/route";
import { POST as bookingIntentPost } from "@/app/api/payments/booking-intent/route";
import { POST as executeBookingPost } from "@/app/api/payments/execute-booking/route";
import { OfferPricingError } from "@/lib/payments/offer-pricing";

const TRIP_ID = "22222222-2222-2222-2222-222222222222";
const BOOKING_ID = "11111111-1111-1111-1111-111111111111";
const MEMBER_ID = "44444444-4444-4444-4444-444444444444";

function jsonRequest(url: string, body?: unknown, headers?: HeadersInit) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(headers ?? {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
}

describe("ledger auth gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isDatabaseConfiguredMock.mockReturnValue(true);
    isAuthConfiguredMock.mockReturnValue(true);
    requireDbMock.mockReturnValue({
      select: () => ({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      }),
    });
  });

  it("GET returns 401 when unauthenticated", async () => {
    getSessionMock.mockResolvedValue(null);
    const res = await ledgerGet(new Request("http://localhost/api/trips/x/ledger") as never, {
      params: Promise.resolve({ slug: "mad-9k4x7p2q" }),
    });
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toMatchObject({ ok: false });
  });

  it("GET returns 403 when signed-in user is not a trip member", async () => {
    getSessionMock.mockResolvedValue({ user: { id: "user_1" } });
    resolveTripBySlugOrIdMock.mockResolvedValue({ id: TRIP_ID, slug: "mad-9k4x7p2q" });
    findTripMembershipMock.mockResolvedValue(null);

    const res = await ledgerGet(new Request("http://localhost/api/trips/x/ledger") as never, {
      params: Promise.resolve({ slug: "mad-9k4x7p2q" }),
    });
    expect(res.status).toBe(403);
  });

  it("POST returns 401 when unauthenticated", async () => {
    getSessionMock.mockResolvedValue(null);
    const res = await ledgerPost(
      jsonRequest("http://localhost/api/trips/x/ledger", {
        entryType: "group_expense",
        payerMemberId: MEMBER_ID,
        currency: "USD",
        amountCents: 100,
        splits: [{ memberId: MEMBER_ID, amountCents: 100 }],
        idempotencyKey: "k1",
      }),
      { params: Promise.resolve({ slug: TRIP_ID }) },
    );
    expect(res.status).toBe(401);
  });
});

describe("payment mutation ownership gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isDatabaseConfiguredMock.mockReturnValue(true);
    isAuthConfiguredMock.mockReturnValue(true);
    isStripeConfiguredMock.mockReturnValue(true);
    requireDbMock.mockReturnValue({});
  });

  it("capture returns 401 when unauthenticated", async () => {
    getSessionMock.mockResolvedValue(null);
    const res = await capturePost(
      jsonRequest("http://localhost/api/payments/capture", { bookingId: BOOKING_ID }),
    );
    expect(res.status).toBe(401);
  });

  it("capture returns 403 when caller neither owns booking nor is Captain", async () => {
    getSessionMock.mockResolvedValue({ user: { id: "user_other" } });
    assertBookingMutatorMock.mockResolvedValue({ ok: false, reason: "forbidden" });
    const res = await capturePost(
      jsonRequest("http://localhost/api/payments/capture", {
        bookingId: BOOKING_ID,
        payerMemberId: MEMBER_ID,
        splits: [{ memberId: MEMBER_ID, amountCents: 100 }],
        idempotencyKey: "cap-1",
      }),
    );
    expect(res.status).toBe(403);
    expect(captureBookingHoldMock).not.toHaveBeenCalled();
  });

  it("release returns 403 for non-owner non-captain", async () => {
    getSessionMock.mockResolvedValue({ user: { id: "user_other" } });
    assertBookingMutatorMock.mockResolvedValue({ ok: false, reason: "forbidden" });
    const res = await releasePost(
      jsonRequest("http://localhost/api/payments/release", { bookingId: BOOKING_ID }),
    );
    expect(res.status).toBe(403);
    expect(releaseBookingHoldMock).not.toHaveBeenCalled();
  });

  it("refund returns 401 when unauthenticated", async () => {
    getSessionMock.mockResolvedValue(null);
    const res = await refundPost(
      jsonRequest("http://localhost/api/payments/refund", {
        bookingId: BOOKING_ID,
        payerMemberId: MEMBER_ID,
        splits: [{ memberId: MEMBER_ID, amountCents: 100 }],
        idempotencyKey: "ref-1",
      }),
    );
    expect(res.status).toBe(401);
    expect(refundBookingMock).not.toHaveBeenCalled();
  });

  it("refund returns 403 when ownership check fails", async () => {
    getSessionMock.mockResolvedValue({ user: { id: "user_other" } });
    assertBookingMutatorMock.mockResolvedValue({ ok: false, reason: "forbidden" });
    const res = await refundPost(
      jsonRequest("http://localhost/api/payments/refund", {
        bookingId: BOOKING_ID,
        payerMemberId: MEMBER_ID,
        splits: [{ memberId: MEMBER_ID, amountCents: 100 }],
        idempotencyKey: "ref-1",
      }),
    );
    expect(res.status).toBe(403);
    expect(refundBookingMock).not.toHaveBeenCalled();
  });

  it("execute-booking returns 401 when unauthenticated", async () => {
    getSessionMock.mockResolvedValue(null);
    const res = await executeBookingPost(
      jsonRequest("http://localhost/api/payments/execute-booking", {
        bookingId: BOOKING_ID,
        traveler: {
          givenName: "Ada",
          familyName: "Lovelace",
          email: "ada@travis.run",
          phone: "+15551234567",
        },
      }),
    );
    expect(res.status).toBe(401);
    expect(executeBookingMock).not.toHaveBeenCalled();
  });

  it("execute-booking returns 403 when caller neither owns booking nor is Captain", async () => {
    getSessionMock.mockResolvedValue({ user: { id: "user_other" } });
    assertBookingMutatorMock.mockResolvedValue({ ok: false, reason: "forbidden" });
    const res = await executeBookingPost(
      jsonRequest("http://localhost/api/payments/execute-booking", {
        bookingId: BOOKING_ID,
        traveler: {
          givenName: "Ada",
          familyName: "Lovelace",
          email: "ada@travis.run",
          phone: "+15551234567",
        },
      }),
    );
    expect(res.status).toBe(403);
    expect(executeBookingMock).not.toHaveBeenCalled();
  });
});

const EXPLORE_ITEM_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("booking-intent server pricing gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isDatabaseConfiguredMock.mockReturnValue(true);
    isAuthConfiguredMock.mockReturnValue(true);
    isStripeConfiguredMock.mockReturnValue(true);
    requireDbMock.mockReturnValue({});
  });

  it("returns 401 when unauthenticated", async () => {
    getSessionMock.mockResolvedValue(null);
    const res = await bookingIntentPost(
      jsonRequest("http://localhost/api/payments/booking-intent", {
        tripId: TRIP_ID,
        exploreItemId: EXPLORE_ITEM_ID,
        amountCents: 1,
      }),
    );
    expect(res.status).toBe(401);
    expect(createBookingHoldMock).not.toHaveBeenCalled();
  });

  it("returns 403 when caller is not a trip member", async () => {
    getSessionMock.mockResolvedValue({ user: { id: "user_1", email: "a@t.run" } });
    resolveTripBySlugOrIdMock.mockResolvedValue({ id: TRIP_ID, slug: "mad-9k4x7p2q" });
    findTripMembershipMock.mockResolvedValue(null);

    const res = await bookingIntentPost(
      jsonRequest("http://localhost/api/payments/booking-intent", {
        tripId: TRIP_ID,
        exploreItemId: EXPLORE_ITEM_ID,
        amountCents: 1,
      }),
    );
    expect(res.status).toBe(403);
    expect(createBookingHoldMock).not.toHaveBeenCalled();
  });

  it("rejects tampered client amount with 409 and never creates a hold", async () => {
    getSessionMock.mockResolvedValue({
      user: { id: "user_1", email: "a@t.run", name: "A" },
    });
    resolveTripBySlugOrIdMock.mockResolvedValue({ id: TRIP_ID, slug: "mad-9k4x7p2q" });
    findTripMembershipMock.mockResolvedValue({ id: MEMBER_ID });
    resolveExploreItemPriceMock.mockRejectedValue(
      new OfferPricingError(409, "price_mismatch", "Client price does not match"),
    );

    const res = await bookingIntentPost(
      jsonRequest("http://localhost/api/payments/booking-intent", {
        tripId: TRIP_ID,
        exploreItemId: EXPLORE_ITEM_ID,
        amountCents: 100,
      }),
    );
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toMatchObject({
      ok: false,
      code: "price_mismatch",
    });
    expect(createBookingHoldMock).not.toHaveBeenCalled();
  });

  it("creates a hold using server-priced total, not client amountCents", async () => {
    getSessionMock.mockResolvedValue({
      user: { id: "user_1", email: "a@t.run", name: "A" },
    });
    resolveTripBySlugOrIdMock.mockResolvedValue({ id: TRIP_ID, slug: "mad-9k4x7p2q" });
    findTripMembershipMock.mockResolvedValue({ id: MEMBER_ID });
    resolveExploreItemPriceMock.mockImplementation(async (_db, input: { expectedAmountCents?: number | null }) => {
      if (input.expectedAmountCents != null && input.expectedAmountCents !== 19900) {
        throw new OfferPricingError(409, "price_mismatch", "Client price does not match");
      }
      return {
        exploreItemId: EXPLORE_ITEM_ID,
        tripId: TRIP_ID,
        title: "UX flight",
        provider: "duffel" as const,
        bookingType: "flight" as const,
        providerOrderId: "off_1",
        offerAmountCents: 19900,
        platformFeeCents: 0,
        taxCents: 0,
        totalCents: 19900,
        currency: "USD",
        cancellationPolicyJson: {},
        cancellationLabel: "Refundable",
        metadataJson: {},
        refundableUntil: null,
      };
    });
    createBookingHoldMock.mockResolvedValue({
      bookingId: BOOKING_ID,
      paymentIntentId: "pi_1",
      clientSecret: "pi_1_secret",
    });

    const tampered = await bookingIntentPost(
      jsonRequest("http://localhost/api/payments/booking-intent", {
        tripId: TRIP_ID,
        exploreItemId: EXPLORE_ITEM_ID,
        amountCents: 50,
      }),
    );
    expect(tampered.status).toBe(409);
    expect(createBookingHoldMock).not.toHaveBeenCalled();

    const res = await bookingIntentPost(
      jsonRequest("http://localhost/api/payments/booking-intent", {
        tripId: TRIP_ID,
        exploreItemId: EXPLORE_ITEM_ID,
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pricing.totalCents).toBe(19900);
    expect(createBookingHoldMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        amountCents: 19900,
        currency: "USD",
        provider: "duffel",
        bookingType: "flight",
      }),
    );
  });
});

describe("ledger idempotency ownership", () => {
  function replayDb(existing: Record<string, unknown>) {
    return {
      insert: () => ({
        values: () => ({
          returning: async () => {
            throw Object.assign(new Error("dup"), { code: "23505" });
          },
        }),
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [existing],
            orderBy: async () => [existing],
          }),
        }),
      }),
    };
  }

  async function post(existing: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    vi.clearAllMocks();
    isDatabaseConfiguredMock.mockReturnValue(true);
    isAuthConfiguredMock.mockReturnValue(true);
    getSessionMock.mockResolvedValue({ user: { id: "user_1" } });
    resolveTripBySlugOrIdMock.mockResolvedValue({ id: TRIP_ID, slug: "mad-9k4x7p2q" });
    findTripMembershipMock.mockResolvedValue({ id: MEMBER_ID });
    requireDbMock.mockReturnValue(replayDb(existing));
    return ledgerPost(
      jsonRequest("http://localhost/api/trips/x/ledger", {
        entryType: "group_expense",
        payerMemberId: MEMBER_ID,
        currency: "USD",
        amountCents: 100,
        splits: [{ memberId: MEMBER_ID, amountCents: 100 }],
        idempotencyKey: "k1",
        ...extra,
      }),
      { params: Promise.resolve({ slug: TRIP_ID }) },
    );
  }

  const entry = {
    id: "e1",
    tripId: TRIP_ID,
    bookingId: null,
    entryType: "group_expense",
    payerMemberId: MEMBER_ID,
    currency: "USD",
    amountCents: 100,
    splitsJson: [{ memberId: MEMBER_ID, amountCents: 100 }],
  };

  it("replays a matching entry", async () => {
    expect((await post(entry)).status).toBe(200);
  });

  it("rejects a key owned by another booking on the same trip", async () => {
    expect((await post({ ...entry, bookingId: BOOKING_ID })).status).toBe(409);
  });

  it("rejects a key owned by another trip", async () => {
    expect((await post({ ...entry, tripId: "99999999-9999-9999-9999-999999999999" })).status).toBe(409);
  });

  it("rejects ledger writes against a booking the caller does not own", async () => {
    assertBookingMutatorMock.mockResolvedValue({ ok: false, reason: "forbidden" });
    expect((await post(entry, { bookingId: BOOKING_ID })).status).toBe(403);
  });
});
