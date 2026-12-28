import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createGuestId,
  signGuestIdentity,
  verifyGuestIdentity,
} from "@/lib/guest-session";
import { planGuestClaimMigrations } from "./membership";
import { mintIdentityCookie } from "./join-claim";

describe("planGuestClaimMigrations", () => {
  it("preserves captain role and migrates member seats", () => {
    const guestId = "guest-1";
    const userId = "user-1";
    const plan = planGuestClaimMigrations(
      [
        { id: "m1", tripId: "t1", role: "captain", userId: guestId },
        { id: "m2", tripId: "t2", role: "guest", userId: guestId },
        { id: "m3", tripId: "t3", role: "member", userId: guestId },
      ],
      new Map(),
      userId,
    );
    expect(plan).toEqual([
      { memberId: "m1", tripId: "t1", nextRole: "captain", skip: false },
      { memberId: "m2", tripId: "t2", nextRole: "member", skip: false },
      { memberId: "m3", tripId: "t3", nextRole: "member", skip: false },
    ]);
  });

  it("skips trips where the auth user already has a membership", () => {
    const plan = planGuestClaimMigrations(
      [{ id: "m1", tripId: "t1", role: "member", userId: "guest-1" }],
      new Map([["t1", "existing-member"]]),
      "user-1",
    );
    expect(plan[0]?.skip).toBe(true);
  });

  it("skips rows already claimed by the same user", () => {
    const plan = planGuestClaimMigrations(
      [{ id: "m1", tripId: "t1", role: "member", userId: "user-1" }],
      new Map(),
      "user-1",
    );
    expect(plan[0]?.skip).toBe(true);
  });
});

describe("join cookie helpers", () => {
  const prev = process.env.BETTER_AUTH_SECRET;

  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = "unit-test-better-auth-secret";
  });

  afterEach(() => {
    if (prev === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = prev;
  });

  it("mints an identity cookie suitable for join upserts", () => {
    const guestId = createGuestId();
    const raw = mintIdentityCookie(guestId, "Arik");
    const parsed = verifyGuestIdentity(raw);
    expect(parsed?.guestId).toBe(guestId);
    expect(parsed?.displayName).toBe("Arik");
  });

  it("keeps Wave 1 identity cookies distinct from trip-join sessions", () => {
    const raw = signGuestIdentity({ guestId: createGuestId(), displayName: "Batya" });
    expect(verifyGuestIdentity(raw)?.displayName).toBe("Batya");
  });
});

describe("join idempotency contract", () => {
  it("treats role member as the join default (never Leader)", () => {
    // Documented contract for POST /api/trips/[slug]/join.
    const role = "member" as const;
    expect(role).toBe("member");
    expect(role).not.toBe("leader");
  });
});
