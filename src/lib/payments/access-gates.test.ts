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
  schema: {},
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

vi.mock("@/lib/trips/membership", async () => {
  const actual = await vi.importActual<typeof import("@/lib/trips/membership")>(
    "@/lib/trips/membership",
  );
  return {
    ...actual,
    resolveTripActor: async (request: { cookies?: { get?: (name: string) => { value?: string } | undefined } }) => {
      const rawGuest =
        typeof request.cookies?.get === "function"
          ? (request.cookies.get("travis_guest")?.value ?? null)
          : null;
      const session = await getSessionMock({ headers: new Headers() });
      if (session?.user?.id) {
        return {
          actor: {
            kind: "user" as const,
            userId: session.user.id as string,
            displayName: "Tester",
          },
          rawGuest,
        };
      }
      return { actor: null, rawGuest };
    },
    findActorMembership: async (
      _db: unknown,
      tripId: string,
      actor: { kind: string; userId?: string; guestId?: string } | null,
    ) => {
      if (!actor) return null;
      const userId = actor.kind === "user" ? actor.userId : actor.guestId;
      if (!userId) return null;
      return findTripMembershipMock(_db, tripId, userId);
    },
  };
});

vi.mock("@/lib/payments/stripe", () => ({
  isStripeConfigured: () => isStripeConfiguredMock(),
}));

vi.mock("@/lib/payments/booking-flow", () => ({
  captureBookingHold: (...args: unknown[]) => captureBookingHoldMock(...args),
  releaseBookingHold: (...args: unknown[]) => releaseBookingHoldMock(...args),
  refundBooking: (...args: unknown[]) => refundBookingMock(...args),
}));

import { GET as ledgerGet, POST as ledgerPost } from "@/app/api/trips/[slug]/ledger/route";
import { POST as capturePost } from "@/app/api/payments/capture/route";
import { POST as releasePost } from "@/app/api/payments/release/route";
import { POST as refundPost } from "@/app/api/payments/refund/route";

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
});
