import { describe, expect, it } from "vitest";
import {
  normalizeWhatsAppExternalId,
  planWhatsAppSeatMerge,
} from "./whatsapp-merge";

describe("normalizeWhatsAppExternalId", () => {
  it("normalizes formatted phones to digits", () => {
    expect(normalizeWhatsAppExternalId("+972 50-111-1111")).toBe("972501111111");
    expect(normalizeWhatsAppExternalId("+1 (415) 555-0100")).toBe("14155550100");
    expect(normalizeWhatsAppExternalId("00 44 7700 900123")).toBe("447700900123");
  });

  it("rejects short or empty values", () => {
    expect(normalizeWhatsAppExternalId("")).toBeNull();
    expect(normalizeWhatsAppExternalId("123")).toBeNull();
    expect(normalizeWhatsAppExternalId(null)).toBeNull();
  });
});

describe("planWhatsAppSeatMerge", () => {
  it("claims phone seats on trips the user does not already occupy", () => {
    const plan = planWhatsAppSeatMerge({
      externalId: "972501111111",
      userId: "user_1",
      phoneMatchedSeats: [
        { id: "m_wa", tripId: "trip_a", userId: null },
        { id: "m_other", tripId: "trip_b", userId: "ghost" },
      ],
      userSeats: [],
    });
    expect(plan.claimMemberIds).toEqual(["m_wa", "m_other"]);
    expect(plan.mergeMemberIds).toEqual([]);
  });

  it("folds phone seats into the user's existing seat on the same trip", () => {
    const plan = planWhatsAppSeatMerge({
      externalId: "972501111111",
      userId: "user_1",
      phoneMatchedSeats: [{ id: "m_wa", tripId: "trip_a", userId: null }],
      userSeats: [{ id: "m_user", tripId: "trip_a" }],
    });
    expect(plan.claimMemberIds).toEqual([]);
    expect(plan.mergeMemberIds).toEqual(["m_wa"]);
  });

  it("skips seats already owned by the authenticated user", () => {
    const plan = planWhatsAppSeatMerge({
      externalId: "972501111111",
      userId: "user_1",
      phoneMatchedSeats: [{ id: "m_user", tripId: "trip_a", userId: "user_1" }],
      userSeats: [{ id: "m_user", tripId: "trip_a" }],
    });
    expect(plan.claimMemberIds).toEqual([]);
    expect(plan.mergeMemberIds).toEqual([]);
  });
});
