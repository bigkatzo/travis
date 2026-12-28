import { describe, expect, it } from "vitest";
import {
  CLOSER_HARD_CAP_TURN,
  buildCoreJuiceAskMessage,
  countUserTurns,
  hasCloserEssentials,
  hasEnoughCuratedJuice,
  hasTripLength,
  missingCoreJuice,
  shouldForceClose,
  shouldSoftPropose,
  signalsTakeTheLead,
  unaskedMissingCoreJuice,
} from "@/lib/ai/intake-closer";
import {
  runIntakeChatTurn,
  signalsExplicitRoomingChange,
} from "@/lib/ai/intake-chat";
import { computeTravelerMix } from "@/lib/ai/traveler-mix";
import {
  TRAVIS_CORE_SOUL,
  TRAVIS_VOICE_LAWS,
} from "@/lib/ai/prompts";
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

  it("keeps mochilero world-traveler soul in the portable voice base", () => {
    expect(TRAVIS_CORE_SOUL.toLowerCase()).toMatch(/mochilero/);
    expect(TRAVIS_CORE_SOUL.toLowerCase()).toMatch(/avid world traveler/);
    expect(TRAVIS_CORE_SOUL).toMatch(/NOT a corporate concierge/);
    expect(TRAVIS_CORE_SOUL).toMatch(/small colorful cultural delights/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/First person only/);
    expect(TRAVIS_CORE_SOUL).not.toContain("\u2014");
    expect(TRAVIS_VOICE_LAWS).not.toContain("\u2014");
  });

  it("soft-proposes when juice is ready; never auto-builds without user confirm", () => {
    const thin = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Rio de Janeiro",
      destinations: ["Rio de Janeiro"],
      dates: { label: "February", nights: 5 },
      attendees: { travelerCount: 7, childrenAges: [] },
      audience: "friends",
      purpose: "boys_trip",
      vibe: "nightlife",
    });
    expect(hasCloserEssentials(thin)).toBe(true);
    expect(hasTripLength(thin)).toBe(true);
    expect(hasEnoughCuratedJuice(thin)).toBe(false);
    expect(missingCoreJuice(thin)).toEqual(
      expect.arrayContaining(["departure", "stay_dynamic"]),
    );
    expect(
      shouldForceClose({
        profile: thin,
        userTurnCount: 2,
        userText: "Ipanema sounds right, keep it boutique",
        messages: [
          { role: "user", content: "rio february 7 boys" },
          { role: "assistant", content: "I'd base you in Ipanema." },
          { role: "user", content: "Ipanema sounds right, keep it boutique" },
        ],
      }),
    ).toBe(false);
    // Hard cap alone does NOT force-close without curated juice or user confirm.
    expect(
      shouldForceClose({ profile: thin, userTurnCount: CLOSER_HARD_CAP_TURN }),
    ).toBe(false);
    expect(
      shouldSoftPropose({ profile: thin, userTurnCount: CLOSER_HARD_CAP_TURN }),
    ).toBe(false);

    const juicy = mergeTripProfile(thin, {
      origin: "New York",
      stayDynamic: "shared_villa",
      splurgeFocus: "nightlife",
      travelerMix: computeTravelerMix({ shared: 7, travelerCount: 7 }),
    });
    expect(hasEnoughCuratedJuice(juicy)).toBe(true);
    // Juice + neighborhood confirm soft-proposes; does NOT force-close.
    expect(
      shouldForceClose({
        profile: juicy,
        userTurnCount: 2,
        userText: "Ipanema sounds right, keep it boutique",
      }),
    ).toBe(false);
    expect(
      shouldSoftPropose({
        profile: juicy,
        userTurnCount: 2,
        userText: "Ipanema sounds right, keep it boutique",
      }),
    ).toBe(true);
    // Hard cap with juice still only soft-proposes.
    expect(
      shouldForceClose({ profile: juicy, userTurnCount: CLOSER_HARD_CAP_TURN }),
    ).toBe(false);
    expect(
      shouldSoftPropose({ profile: juicy, userTurnCount: CLOSER_HARD_CAP_TURN }),
    ).toBe(true);

    // Bare month without nights is not trip length yet.
    const monthOnly = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Rio de Janeiro",
      dates: { label: "February 2027" },
      attendees: { travelerCount: 5, childrenAges: [] },
      purpose: "boys_trip",
    });
    expect(hasTripLength(monthOnly)).toBe(false);
    expect(unaskedMissingCoreJuice(monthOnly, [])).toEqual(
      expect.arrayContaining(["length", "departure", "stay_dynamic"]),
    );

    const ask = buildCoreJuiceAskMessage(thin, missingCoreJuice(thin));
    expect(ask.toLowerCase()).toMatch(/bloco|sambadrome|rio/i);
    expect(ask).toMatch(/\?/);
    expect(ask).not.toContain("\u2014");
    expect(ask.split("?").length - 1).toBeLessThanOrEqual(2);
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

  it("closes Rio Carnival boys trip when user takes the lead", async () => {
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

  it("keeps asking savvy juice at hard cap until curated; soft-proposes then needs confirm", async () => {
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
    // Without take-the-lead or full juice, stay open and ask juice.
    expect(turn.readyToBuild).toBe(false);
    expect(turn.assistantMessage.toLowerCase()).toMatch(
      /nights|flying|hub|villa|rooms|splurge|dinner|rhythm|early|late|bloco|sambadrome|guatap/,
    );

    const juicy = mergeTripProfile(profile, {
      origin: "New York",
      stayDynamic: "shared_villa",
      splurgeFocus: "nightlife",
      travelerMix: computeTravelerMix({ shared: 7, travelerCount: 7 }),
    });
    const proposed = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "7 boys rio carnival february" },
        { role: "assistant", content: turn.assistantMessage },
        {
          role: "user",
          content: "NYC hub, shared villa, go big on nightlife",
        },
      ],
      profile: juicy,
    });
    expect(proposed.readyToBuild).toBe(false);
    expect(proposed.readyForApproval).toBe(true);
    expect(proposed.tripBrief).not.toBeNull();
    expect(proposed.assistantMessage.toLowerCase()).toMatch(
      /build|tweak|trip card|lock/,
    );

    const closed = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "7 boys rio carnival february" },
        { role: "assistant", content: proposed.assistantMessage },
        { role: "user", content: "Build it" },
      ],
      profile: juicy,
    });
    expect(closed.readyToBuild).toBe(true);
  });

  it("asks for savvy trip juice before closing when length/departure are unasked", async () => {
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
      /nights|how long|flying|hub|cities|villa|rooms|splurge|dinner|boat|rhythm|early|late|bloco|sambadrome/,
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

  it("extracts stay dynamic, splurge, rhythm, and flexible departure juice", () => {
    const patch = extractObjectToPatch({
      destination: "Medellin",
      origin: null,
      originFlexible: true,
      origins: ["New York", "Miami"],
      dates: { start: null, end: null, label: "March 2027", nights: 5 },
      travelersCount: 6,
      travelerMix: { couples: null, solos: null, shared: null },
      guestRoster: null,
      budgetAmount: null,
      budgetScope: null,
      budgetTier: "balanced",
      stayStyle: "villa",
      stayDynamic: "shared_villa",
      splurgeFocus: "dining",
      dailyRhythm: "late_night",
      discoveryStyle: "insider",
      vibe: "nightlife",
      userRecommendations: ["Guatape"],
      dietary: "one vegetarian",
      mustDos: ["Guatape"],
      interests: null,
    });
    expect(patch.travelerMix).toBeUndefined();
    expect(patch.originFlexible).toBe(true);
    expect(patch.origins).toEqual(["New York", "Miami"]);
    expect(patch.stayDynamic).toBe("shared_villa");
    expect(patch.splurgeFocus).toBe("dining");
    expect(patch.dailyRhythm).toBe("late_night");
    expect(patch.discoveryStyle).toBe("insider");
    expect(patch.budget?.tier).toBe("balanced");
    expect(patch.dates?.nights).toBe(5);

    const wiped = extractObjectToPatch({
      destination: "Rio de Janeiro",
      origin: null,
      originFlexible: null,
      origins: null,
      dates: null,
      travelersCount: 5,
      travelerMix: { couples: null, solos: null, shared: null },
      guestRoster: null,
      budgetAmount: null,
      budgetScope: null,
      budgetTier: null,
      stayStyle: "boutique",
      stayDynamic: null,
      splurgeFocus: null,
      dailyRhythm: null,
      discoveryStyle: null,
      vibe: null,
      userRecommendations: null,
      dietary: null,
      mustDos: null,
      interests: null,
    });
    expect(wiped.travelerMix).toBeUndefined();
    expect(wiped.stayStyle).toMatch(/boutique/i);
  });

  it("parses local chips into stay dynamic and rhythm without flipping rooming", async () => {
    const prior = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Rio de Janeiro",
      destinations: ["Rio de Janeiro"],
      dates: { label: "February 2027", nights: 5 },
      attendees: { travelerCount: 5, shared: 5, childrenAges: [] },
      travelerMix: computeTravelerMix({ shared: 5, travelerCount: 5 }),
      audience: "friends",
      purpose: "boys_trip",
      vibe: "nightlife",
    });
    const turn = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "rio february 5 friends" },
        {
          role: "assistant",
          content:
            "I'd lock Ipanema. Shared villa under one roof vs separate boutique rooms, and early-riser mornings vs late-night slow starts?",
        },
        {
          role: "user",
          content: "Shared villa with pool, late-night crew, go big on dinners",
        },
      ],
      profile: prior,
    });
    expect(turn.profile.stayDynamic).toMatch(/shared_villa|villa/i);
    expect(turn.profile.dailyRhythm).toMatch(/late_night/i);
    expect(turn.profile.splurgeFocus).toMatch(/dining/i);
    expect(turn.profile.travelerMix?.shared).toBe(5);
    expect(turn.profile.travelerMix?.solos || 0).toBe(0);
  });
});
