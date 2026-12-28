import { describe, expect, it } from "vitest";
import {
  CLOSER_HARD_CAP_TURN,
  countUserTurns,
  hasCloserEssentials,
  hasTripLength,
  missingCoreJuice,
  shouldForceClose,
  signalsTakeTheLead,
  unaskedMissingCoreJuice,
} from "@/lib/ai/intake-closer";
import {
  runIntakeChatTurn,
  signalsExplicitRoomingChange,
} from "@/lib/ai/intake-chat";
import { computeTravelerMix } from "@/lib/ai/traveler-mix";
import {
  createEmptyTripProfile,
  mergeTripProfile,
  userSignalsApproval,
} from "@/lib/ai/trip-profile";
import { extractObjectToPatch } from "@/lib/ai/intake-roles";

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

  it("treats destination + dates + group vibe as essentials but waits for juice asks", () => {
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
    expect(hasTripLength(profile)).toBe(true);
    // Departure still missing and unasked → Turn 2 neighborhood confirm must wait.
    expect(missingCoreJuice(profile)).toContain("departure");
    expect(
      shouldForceClose({
        profile,
        userTurnCount: 2,
        userText: "Ipanema sounds right, keep it boutique",
        messages: [
          { role: "user", content: "rio february 7 boys" },
          { role: "assistant", content: "I'd base you in Ipanema." },
          { role: "user", content: "Ipanema sounds right, keep it boutique" },
        ],
      }),
    ).toBe(false);
    // After Travis asked departure once, neighborhood confirm can close.
    expect(
      shouldForceClose({
        profile,
        userTurnCount: 2,
        userText: "Ipanema sounds right, keep it boutique",
        messages: [
          { role: "user", content: "rio february 7 boys" },
          {
            role: "assistant",
            content: "I'd lock Ipanema. Where is everyone flying from?",
          },
          { role: "user", content: "Ipanema sounds right, keep it boutique" },
        ],
      }),
    ).toBe(true);
    expect(shouldForceClose({ profile, userTurnCount: CLOSER_HARD_CAP_TURN })).toBe(
      true,
    );
    expect(shouldForceClose({ profile, userTurnCount: 1 })).toBe(false);
    // Bare month without nights is not trip length yet.
    const monthOnly = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Rio de Janeiro",
      dates: { label: "February 2027" },
      attendees: { travelerCount: 5, childrenAges: [] },
      purpose: "boys_trip",
    });
    expect(hasTripLength(monthOnly)).toBe(false);
    expect(unaskedMissingCoreJuice(monthOnly, [])).toEqual(
      expect.arrayContaining(["length", "departure"]),
    );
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

  it("asks for core trip juice before closing when length/departure are unasked", async () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Rio de Janeiro",
      destinations: ["Rio de Janeiro"],
      dates: { label: "February 2027" },
      attendees: {
        travelerCount: 5,
        shared: 5,
        childrenAges: [],
      },
      travelerMix: computeTravelerMix({ shared: 5, travelerCount: 5 }),
      audience: "friends",
      purpose: "boys_trip",
      vibe: "nightlife",
      orientedCity: "Rio de Janeiro",
      preferredArea: "Ipanema",
    });
    const turn = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Rio in February with 5 friends, carnival energy",
        },
        {
          role: "assistant",
          content: "I'd base you in Ipanema for beach-to-bar nights.",
        },
        { role: "user", content: "Ipanema sounds right, keep it boutique" },
      ],
      profile,
    });
    expect(turn.readyToBuild).toBe(false);
    expect(turn.assistantMessage.toLowerCase()).toMatch(
      /nights|how long|flying from|departure|budget|spend|vibe/,
    );
    expect(turn.assistantMessage).not.toMatch(/cab|car service|Got it\.|Understood/i);
    expect(turn.assistantMessage).not.toContain("\u2014");
    // Rooming must stay shared — boutique confirm is not "own rooms".
    expect(turn.profile.travelerMix?.shared).toBe(5);
    expect(turn.profile.travelerMix?.solos || 0).toBe(0);
    expect(signalsExplicitRoomingChange("Ipanema sounds right, keep it boutique")).toBe(
      false,
    );
  });

  it("does not let a null extract travelerMix wipe 5 shared into solos", () => {
    const patch = extractObjectToPatch({
      destination: "Rio de Janeiro",
      origin: null,
      dates: null,
      travelersCount: 5,
      travelerMix: { couples: null, solos: null, shared: null },
      guestRoster: null,
      budgetAmount: null,
      budgetScope: null,
      stayStyle: "boutique",
      vibe: null,
      userRecommendations: null,
      dietary: null,
      mustDos: null,
      interests: null,
    });
    expect(patch.travelerMix).toBeUndefined();
    expect(patch.stayStyle).toMatch(/boutique/i);
  });
});
