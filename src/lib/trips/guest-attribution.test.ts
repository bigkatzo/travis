import { describe, expect, it } from "vitest";
import {
  normalizePhoneKey,
  openRosterSeats,
  resolveMemberAttribution,
} from "@/lib/trips/guest-attribution";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";

describe("WhatsApp phone attribution", () => {
  const members = [
    {
      id: "m1",
      displayName: "Eitan",
      travelerType: "solo" as const,
      phoneNumber: "+972501111111",
      whatsappPhone: "972501111111",
    },
    {
      id: "m2",
      displayName: "Rafa & Maia",
      travelerType: "couple" as const,
      phoneNumber: "+1 (415) 555-0100",
      whatsappPhone: "14155550100",
    },
  ];

  it("attributes WhatsApp requests by phone number with zero form", () => {
    const hit = resolveMemberAttribution(members, {
      channel: "whatsapp",
      phoneNumber: "+972-50-111-1111",
    });
    expect(hit?.id).toBe("m1");
    expect(hit?.displayName).toBe("Eitan");

    const couple = resolveMemberAttribution(members, {
      channel: "whatsapp",
      phoneNumber: "14155550100",
      whatsappPhone: "+1 415 555 0100",
    });
    expect(couple?.id).toBe("m2");
  });

  it("attributes web/app by claimed memberId", () => {
    const hit = resolveMemberAttribution(members, {
      channel: "web",
      memberId: "m2",
    });
    expect(hit?.displayName).toBe("Rafa & Maia");
  });

  it("normalizes phone keys", () => {
    expect(normalizePhoneKey("+972 50-111-1111")).toBe("972501111111");
    expect(normalizePhoneKey("00")).toBeNull();
  });
});

describe("open roster seats", () => {
  it("hides claimed seats from the picker", () => {
    const roster: GuestRosterEntry[] = [
      { id: "a", name: "Eitan", travelerType: "solo", claimStatus: "open" },
      {
        id: "b",
        name: "Rafa",
        travelerType: "couple",
        partnerName: "Maia",
        claimStatus: "claimed",
      },
    ];
    expect(openRosterSeats(roster).map((g) => g.name)).toEqual(["Eitan"]);
  });
});
