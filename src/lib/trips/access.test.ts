import { describe, expect, it } from "vitest";
import {
  assertBookingMutator,
  findTripMembership,
  isUuid,
  resolveTripBySlugOrId,
} from "./access";

const TRIP_ID = "22222222-2222-2222-2222-222222222222";
const BOOKING_ID = "11111111-1111-1111-1111-111111111111";
const OWNER_ID = "user_owner";
const CAPTAIN_ID = "user_captain";
const STRANGER_ID = "user_stranger";

describe("isUuid", () => {
  it("accepts UUID strings", () => {
    expect(isUuid(TRIP_ID)).toBe(true);
  });

  it("rejects share codes", () => {
    expect(isUuid("mad-9k4x7p2q")).toBe(false);
  });
});

describe("resolveTripBySlugOrId", () => {
  it("resolves by UUID id", async () => {
    const trip = { id: TRIP_ID, slug: "mad-9k4x7p2q", title: "Madrid" };
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [trip],
          }),
        }),
      }),
    };

    const found = await resolveTripBySlugOrId(fakeDb as never, TRIP_ID);
    expect(found?.id).toBe(TRIP_ID);
  });

  it("resolves by public slug", async () => {
    const trip = { id: TRIP_ID, slug: "mad-9k4x7p2q", title: "Madrid" };
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: async () => [trip],
        }),
      }),
    };

    const found = await resolveTripBySlugOrId(fakeDb as never, "mad-9k4x7p2q");
    expect(found?.slug).toBe("mad-9k4x7p2q");
  });
});

describe("findTripMembership", () => {
  it("returns the member row when present", async () => {
    const member = { id: "m1", tripId: TRIP_ID, userId: OWNER_ID, role: "member" };
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [member],
          }),
        }),
      }),
    };
    const found = await findTripMembership(fakeDb as never, TRIP_ID, OWNER_ID);
    expect(found?.userId).toBe(OWNER_ID);
  });

  it("returns null when the user is not a member", async () => {
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      }),
    };
    const found = await findTripMembership(fakeDb as never, TRIP_ID, STRANGER_ID);
    expect(found).toBeNull();
  });
});

describe("assertBookingMutator", () => {
  it("allows the booking owner", async () => {
    const booking = {
      id: BOOKING_ID,
      tripId: TRIP_ID,
      userId: OWNER_ID,
    };
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [booking],
          }),
        }),
      }),
    };
    const result = await assertBookingMutator(fakeDb as never, BOOKING_ID, OWNER_ID);
    expect(result).toEqual({ ok: true, booking });
  });

  it("allows the trip Captain when not the booking owner", async () => {
    const booking = {
      id: BOOKING_ID,
      tripId: TRIP_ID,
      userId: OWNER_ID,
    };
    let selectCount = 0;
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              selectCount += 1;
              if (selectCount === 1) return [booking];
              return [{ id: "captain-member" }];
            },
          }),
        }),
      }),
    };
    const result = await assertBookingMutator(fakeDb as never, BOOKING_ID, CAPTAIN_ID);
    expect(result.ok).toBe(true);
  });

  it("returns forbidden for non-owner non-captain members", async () => {
    const booking = {
      id: BOOKING_ID,
      tripId: TRIP_ID,
      userId: OWNER_ID,
    };
    let selectCount = 0;
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              selectCount += 1;
              if (selectCount === 1) return [booking];
              return [];
            },
          }),
        }),
      }),
    };
    const result = await assertBookingMutator(fakeDb as never, BOOKING_ID, STRANGER_ID);
    expect(result).toEqual({ ok: false, reason: "forbidden" });
  });

  it("returns not_found when the booking is missing", async () => {
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      }),
    };
    const result = await assertBookingMutator(fakeDb as never, BOOKING_ID, OWNER_ID);
    expect(result).toEqual({ ok: false, reason: "not_found" });
  });
});
