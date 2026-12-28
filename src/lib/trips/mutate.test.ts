import { describe, expect, it } from "vitest";
import {
  buildReplanMessage,
  isCaptainMember,
  sanitizeAnonymousTripPayload,
} from "@/lib/trips/mutate";

describe("sanitizeAnonymousTripPayload", () => {
  it("strips guestOwnerId and member userIds for anonymous viewers", () => {
    const payload = sanitizeAnonymousTripPayload({
      trip: {
        metadata: {
          guestOwnerId: "guest-secret",
          coverImageUrl: "/images/trips/destination-coast.jpg",
          travelerCount: 6,
        },
      },
      members: [
        {
          id: "m1",
          displayName: "Captain",
          role: "captain",
          userId: "user-secret",
          avatarUrl: null,
        },
      ],
    });

    expect(payload.trip.metadata.guestOwnerId).toBeUndefined();
    expect(payload.trip.metadata.travelerCount).toBe(6);
    expect(payload.trip.metadata.coverImageUrl).toBe(
      "/images/trips/destination-coast.jpg",
    );
    expect(payload.members[0]?.userId).toBeUndefined();
    expect(payload.members[0]?.displayName).toBe("Captain");
    expect(payload.members[0]?.role).toBe("captain");
  });
});

describe("isCaptainMember", () => {
  it("requires captain role", () => {
    expect(isCaptainMember({ role: "captain" } as never)).toBe(true);
    expect(isCaptainMember({ role: "member" } as never)).toBe(false);
    expect(isCaptainMember(null)).toBe(false);
  });
});

describe("buildReplanMessage", () => {
  it("includes origin, destination, dates, travelers, and currency", () => {
    const msg = buildReplanMessage({
      origin: "MEX",
      destination: "Tulum",
      startDate: "2026-02-10",
      endDate: "2026-02-15",
      travelers: 6,
      currency: "MXN",
    });
    expect(msg).toContain("MEX to Tulum");
    expect(msg).toContain("2026-02-10 to 2026-02-15");
    expect(msg).toContain("6 travelers");
    expect(msg).toContain("MXN");
  });
});
