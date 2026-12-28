import { describe, expect, it } from "vitest";
import {
  CLOSER_HARD_CAP_TURN,
  countUserTurns,
  hasCloserEssentials,
  shouldForceClose,
  signalsTakeTheLead,
} from "@/lib/ai/intake-closer";
import { runIntakeChatTurn } from "@/lib/ai/intake-chat";
import {
  createEmptyTripProfile,
  mergeTripProfile,
  userSignalsApproval,
} from "@/lib/ai/trip-profile";

describe("intake closer state machine", () => {
  it("counts user turns only", () => {
    expect(
      countUserTurns([
        { role: "user", content: "one" },
        { role: "assistant", content: "hi" },
        { role: "user", content: "two" },
      ]),
    ).toBe(2);
  });

  it("treats destination + dates + group vibe as essentials (origin optional)", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Rio de Janeiro",
      destinations: ["Rio de Janeiro"],
      dates: { label: "February", nights: 5 },
      attendees: { travelerCount: 7, childrenAges: [] },
      audience: "friends",
      purpose: "boys_trip",
      vibe: "nightlife",
    });
    expect(hasCloserEssentials(profile)).toBe(true);
    // Turn 2 does NOT auto-close without a neighborhood/stay confirm or build cue.
    expect(shouldForceClose({ profile, userTurnCount: 2 })).toBe(false);
    expect(
      shouldForceClose({
        profile,
        userTurnCount: 2,
        userText: "Ipanema sounds right, keep it boutique",
      }),
    ).toBe(true);
    expect(shouldForceClose({ profile, userTurnCount: CLOSER_HARD_CAP_TURN })).toBe(
      true,
    );
    expect(shouldForceClose({ profile, userTurnCount: 1 })).toBe(false);
  });

  it("closes on You take the lead even on turn 1 when essentials exist", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Rio de Janeiro",
      destinations: ["Rio de Janeiro"],
      dates: { label: "Carnival", start: "2027-02-10", end: "2027-02-15" },
      attendees: { travelerCount: 7, childrenAges: [] },
      purpose: "boys_trip",
    });
    expect(
      shouldForceClose({
        profile,
        userTurnCount: 1,
        userText: "You take the lead",
      }),
    ).toBe(true);
    expect(signalsTakeTheLead("You take the lead")).toBe(true);
    expect(userSignalsApproval("Build my trip")).toBe(true);
  });

  it("hard-closes Rio Carnival boys trip by turn 3 without origin interrogation", async () => {
    const first = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Going to brazil in february, 7 of the boys, carnival party",
        },
      ],
    });
    expect(first.profile.destination?.toLowerCase()).toMatch(/rio/);
    expect(first.profile.attendees.travelerCount).toBe(7);
    expect(first.assistantMessage).not.toMatch(/cab|ride-share|car service/i);
    expect(first.assistantMessage).not.toContain("\u2014");

    // Turn 2: pick a base or take the lead should close.
    const second = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Going to brazil in february, 7 of the boys, carnival party",
        },
        { role: "assistant", content: first.assistantMessage },
        { role: "user", content: "You take the lead" },
      ],
      profile: first.profile,
    });
    expect(second.readyToBuild).toBe(true);
    expect(second.readyForApproval).toBe(true);
    expect(second.tripBrief).not.toBeNull();
    expect(second.assistantMessage.toLowerCase()).toMatch(
      /locking stays|home base|day plan|sequence|shape/,
    );
    expect(second.assistantMessage.toLowerCase()).not.toMatch(/blueprint/);
    expect(second.assistantMessage).not.toMatch(
      /lapa vs|zona sul\?|cab or|ride-share|immediately brings|incredible experience/i,
    );
  });

  it("re-shows a refined area guide when user asks for nightlife or Santa Teresa", async () => {
    const first = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Going to brazil in february, 4 of the boys",
        },
      ],
    });
    expect(first.areaGuide).not.toBeNull();
    expect(first.profile.orientedCity?.toLowerCase()).toMatch(/rio/);

    const second = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Going to brazil in february, 4 of the boys",
        },
        { role: "assistant", content: first.assistantMessage },
        { role: "user", content: "what about Santa Teresa?" },
      ],
      profile: first.profile,
    });
    expect(second.readyToBuild).toBe(false);
    expect(second.areaGuide).not.toBeNull();
    expect(second.areaGuide!.areas[0]?.name.toLowerCase()).toMatch(
      /santa teresa/,
    );
    expect(second.assistantMessage.toLowerCase()).toMatch(/santa teresa/);
    expect(second.assistantMessage).not.toMatch(
      /immediately brings|incredible experience/i,
    );
  });

  it("does not loop forever once essentials exist at hard cap", async () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Rio de Janeiro",
      destinations: ["Rio de Janeiro"],
      dates: { label: "February 2027", nights: 6 },
      attendees: { travelerCount: 7, childrenAges: [] },
      audience: "friends",
      purpose: "boys_trip",
      vibe: "nightlife",
      orientedCity: "Rio de Janeiro",
    });
    const turn = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "7 boys rio carnival february" },
        { role: "assistant", content: "Here is the map." },
        { role: "user", content: "sounds fun" },
        { role: "assistant", content: "Want a base?" },
        { role: "user", content: "sure" },
      ],
      profile,
    });
    expect(turn.readyToBuild).toBe(true);
    expect(turn.areaGuide).toBeNull();
  });
});
