import { vi } from "vitest";
import { intakeModel } from "@/lib/ai/__tests__/intake-model-mock";

vi.mock("@/lib/ai/gateway", async (original) => {
  return (await import("@/lib/ai/__tests__/intake-model-mock")).mockGateway(original);
});
vi.mock("@/lib/browse/research", async (original) => {
  return (await import("@/lib/ai/__tests__/intake-model-mock")).mockResearch(original);
});

import { describe, expect, it } from "vitest";
import {
  CLOSER_HARD_CAP_TURN,
  buildCoreJuiceAskMessage,
  buildSoftProposeMessage,
  closerSuggestionChips,
  coreJuiceSuggestionChips,
  countUserTurns,
  hasCloserEssentials,
  hasEnoughCuratedJuice,
  hasSoftProposeBasics,
  extractPreferredAreaFromText,
  hasTripLength,
  isPlausiblePreferredArea,
  looksLikeAhaSynthesis,
  looksLikeGroupSynthesis,
  missingCoreJuice,
  userStatedTripSpan,
  shouldForceClose,
  isBuildSuggestionChip,
  previousAssistantOfferedBuild,
  signalsBuildOfferConfirm,
  userSignalsExplicitBuild,
  shouldSoftPropose,
  signalsExcitedExpansion,
  signalsTakeTheLead,
  unaskedMissingCoreJuice,
} from "@/lib/ai/intake-closer";
import {
  capAreaGuideOverview,
  sanitizeLiveIntakeProfile,
} from "@/lib/ai/intake-chat";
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
import { intakeReadiness } from "@/lib/ai/engagement";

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
    expect(TRAVIS_VOICE_LAWS.toLowerCase()).toMatch(/conversationalist/);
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
      expect.arrayContaining(["departure", "group_dynamics", "stay_dynamic"]),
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
      separateHotelsOk: false,
      spendingStyle: "smart_saver",
      splurgeFocus: "nightlife",
      plannedSchedule: { hasPlans: false },
      mustHaves: ["one big night out"],
      preferredArea: "Ipanema",
      travelerMix: computeTravelerMix({ shared: 7, travelerCount: 7 }),
    });
    expect(hasEnoughCuratedJuice(juicy)).toBe(true);
    // Juice soft-proposes only after enough turns; never force-closes alone.
    expect(
      shouldForceClose({
        profile: juicy,
        userTurnCount: 3,
        userText: "Ipanema sounds right, keep it boutique",
      }),
    ).toBe(false);
    expect(
      shouldSoftPropose({
        profile: juicy,
        userTurnCount: 2,
        userText: "Ipanema sounds right, keep it boutique",
        voiceAha: true,
      }),
    ).toBe(false);
    expect(
      shouldSoftPropose({
        profile: juicy,
        userTurnCount: 3,
        userText: "Ipanema sounds right, keep it boutique",
        voiceAha: true,
      }),
    ).toBe(true);
    expect(
      shouldSoftPropose({
        profile: juicy,
        userTurnCount: 3,
        userText: "Ipanema sounds right, keep it boutique",
        voiceAha: false,
      }),
    ).toBe(false);
    // Hard cap with juice still only soft-proposes when voice flagged aha.
    expect(
      shouldForceClose({ profile: juicy, userTurnCount: CLOSER_HARD_CAP_TURN }),
    ).toBe(false);
    expect(
      shouldSoftPropose({
        profile: juicy,
        userTurnCount: CLOSER_HARD_CAP_TURN,
        voiceAha: true,
      }),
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
      expect.arrayContaining(["length", "departure", "group_dynamics"]),
    );

    // People-first ask when group dynamics are missing.
    const ask = buildCoreJuiceAskMessage(thin, missingCoreJuice(thin));
    expect(ask.toLowerCase()).toMatch(/crew|room|couples|sharing|guess/i);
    expect(ask).toMatch(/\?/);
    expect(ask).not.toContain("\u2014");
    expect(ask.split("?").length - 1).toBeLessThanOrEqual(2);
  });

  it("soft-proposes with estimated spending/schedule after people understanding", () => {
    const askedSpendSchedule = [
      { role: "user" as const, content: "7 friends Madrid wedding late May from Tel Aviv" },
      {
        role: "assistant" as const,
        content:
          "Seven for a Madrid wedding, love it. Who's the crew and rooming? Budget af, smart saver, or luxury only, and anything locked on the calendar?",
      },
      {
        role: "user" as const,
        content:
          "Me and my fiancée plus friends, couples want their own rooms, shared villa vibe",
      },
      {
        role: "assistant" as const,
        content: "I'm guessing a walkable Malasaña base. How many nights?",
      },
      {
        role: "user" as const,
        content: "About a week late May 2027, wedding is fixed",
      },
    ];
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Madrid",
      destinations: ["Madrid"],
      origin: "Tel Aviv",
      dates: { start: "2027-05-24", end: "2027-05-31", nights: 7, label: "May 2027" },
      attendees: { travelerCount: 7, childrenAges: [] },
      occasion: "wedding",
      purpose: "wedding",
      vibe: "friends",
      stayDynamic: "shared_villa",
      separateHotelsOk: false,
      preferredArea: "Malasaña",
      plannedSchedule: { hasPlans: true, notes: "wedding" },
      travelerMix: computeTravelerMix({ couples: 2, shared: 3, travelerCount: 7 }),
      // Spending still estimated / asked, not explicitly filled.
    });
    expect(hasSoftProposeBasics(profile, askedSpendSchedule)).toBe(true);
    expect(
      shouldSoftPropose({
        profile,
        userTurnCount: 3,
        messages: askedSpendSchedule,
        voiceAha: true,
      }),
    ).toBe(true);
    expect(
      shouldForceClose({
        profile,
        userTurnCount: 3,
        userText: "sounds good",
        messages: askedSpendSchedule,
      }),
    ).toBe(false);
  });

  it("reaches AHA without banned spending/schedule phrases; confirm then builds", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Madrid",
      destinations: ["Madrid"],
      origin: "Tel Aviv",
      dates: { start: "2027-05-24", end: "2027-05-31", nights: 7, label: "May 2027" },
      attendees: { travelerCount: 7, couples: 1, childrenAges: [] },
      occasion: "wedding",
      purpose: "wedding",
      stayDynamic: "shared_villa",
      preferredArea: "Malasaña",
      travelerMix: computeTravelerMix({ couples: 1, shared: 5, travelerCount: 7 }),
    });
    const natural = [
      { role: "user" as const, content: "madrid for a wedding, 7 of us" },
      {
        role: "assistant" as const,
        content: "Seven for a wedding, love it. Who's coming with you?",
      },
      {
        role: "user" as const,
        content: "Me and my fiancée plus friends. We're obsessed with tapas.",
      },
      {
        role: "user" as const,
        content: "Want to come in Thursday and stay through Sunday? Yes.",
      },
    ];
    expect(
      shouldSoftPropose({
        profile,
        userTurnCount: 4,
        userText: "Couples want their own rooms, shared villa near Malasaña",
        messages: natural,
        voiceAha: true,
      }),
    ).toBe(true);
    expect(
      shouldSoftPropose({
        profile,
        userTurnCount: 4,
        userText: "Couples want their own rooms, shared villa near Malasaña",
        messages: natural,
        voiceAha: false,
      }),
    ).toBe(false);
    expect(
      shouldSoftPropose({
        profile,
        userTurnCount: 4,
        userText:
          "We're obsessed with tapas and little wine bars, we have to do a crawl through Malasaña and try every vermouth spot we can find",
        messages: natural,
        voiceAha: true,
      }),
    ).toBe(false);
    expect(signalsExcitedExpansion(
      "We're obsessed with tapas and little wine bars, we have to do a crawl through Malasaña and try every vermouth spot we can find",
    )).toBe(true);
    const singleDate = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Madrid",
      destinations: ["Madrid"],
      dates: { start: "2027-05-28", label: "May 2027" },
      attendees: { travelerCount: 7, couples: 1, childrenAges: [] },
      occasion: "wedding",
      travelerMix: computeTravelerMix({ couples: 1, shared: 5, travelerCount: 7 }),
    });
    expect(
      shouldSoftPropose({
        profile: singleDate,
        userTurnCount: 4,
        userText: "Yeah build it",
        messages: [
          { role: "user", content: "madrid for a wedding, 7 of us" },
          { role: "user", content: "Wedding is Friday May 28." },
        ],
        voiceAha: true,
      }),
    ).toBe(false);
    expect(
      shouldForceClose({
        profile,
        userTurnCount: 5,
        userText: "Build my Madrid trip",
        messages: natural,
      }),
    ).toBe(true);
    expect(signalsTakeTheLead("Build my Madrid trip")).toBe(true);
  });

  it("does not treat 'that sounds right' as a neighborhood", () => {
    expect(extractPreferredAreaFromText("Yeah, that sounds right.")).toBeNull();
    expect(extractPreferredAreaFromText("That still sounds right.")).toBeNull();
    expect(isPlausiblePreferredArea("that")).toBe(false);
    expect(extractPreferredAreaFromText("Ipanema sounds right")).toBe("Ipanema");
    const cleaned = sanitizeLiveIntakeProfile(
      mergeTripProfile(createEmptyTripProfile(), {
        destination: "Madrid",
        preferredArea: "that",
        dates: { start: "2027-05-28", end: "2027-05-30", nights: 2, label: "May 2027" },
      }),
      [{ role: "user", content: "Wedding is Friday the 28th." }],
    );
    expect(cleaned.preferredArea).toBe("");
    expect(cleaned.dates.end).toBeUndefined();
    expect(cleaned.dates.nights).toBeUndefined();
    expect(cleaned.dates.start).toBe("2027-05-28");
    const invented = sanitizeLiveIntakeProfile(
      mergeTripProfile(createEmptyTripProfile(), {
        destination: "Madrid",
        dates: { start: "2027-05-15", label: "May 2027" },
      }),
      [{ role: "user", content: "The wedding is Friday, May 28 2027." }],
    );
    expect(invented.dates.start).toBeUndefined();
    expect(invented.dates.label).toBe("May 2027");
    const restored = sanitizeLiveIntakeProfile(
      mergeTripProfile(createEmptyTripProfile(), {
        destination: "Madrid",
        dates: { start: "2027-05-15", label: "May 2027" },
      }),
      [{ role: "user", content: "The wedding is Friday, May 28 2027." }],
      mergeTripProfile(createEmptyTripProfile(), {
        dates: { start: "2027-05-28", label: "May 2027" },
      }),
    );
    expect(restored.dates.start).toBe("2027-05-28");
    expect(
      userStatedTripSpan([
        { role: "user", content: "We fly in Thursday and leave Monday." },
      ]),
    ).toBe(true);
    const madridStay = mergeTripProfile(createEmptyTripProfile(), {
      destination: "madrid",
      destinations: ["madrid"],
      orientedCity: "Madrid",
      stayStyle: "boutique_rooms",
      stayDynamic: "boutique_rooms",
    });
    expect(closerSuggestionChips(false, madridStay, { softPropose: true })).toEqual(
      ["Let's dive in", "Build my Madrid trip", "Refine the stay"],
    );
  });

  it("treats only a real build offer as an AHA synthesis", () => {
    expect(
      looksLikeAhaSynthesis(
        "I love that: food as the anchor. I'll make sure those tapas crawls and long Sunday lunches are epic.",
      ),
    ).toBe(false);
    expect(
      looksLikeAhaSynthesis(
        "I hear you loud and clear: a wedding for you and Maya in Madrid. This trip will be special.",
      ),
    ).toBe(false);
    expect(
      looksLikeAhaSynthesis(
        "Okay, I know what you need: seven for Madrid, wedding with you and Maya, food-led long weekend. Want me to build it?",
      ),
    ).toBe(true);
    expect(
      looksLikeAhaSynthesis(
        "I'd base you in Malasaña for a food-led long weekend around the wedding. Want me to build it?",
      ),
    ).toBe(true);
    expect(
      looksLikeAhaSynthesis(
        "Thursday to Monday in Madrid around the wedding. I can definitely build this.",
      ),
    ).toBe(true);
    expect(
      looksLikeGroupSynthesis(
        "A Madrid trip for the wedding sounds great.",
        { destination: "Madrid", occasion: "wedding" },
      ),
    ).toBe(false);
  });

  it("returns no field chips mid-conversation (LLM / geo only)", () => {
    expect(coreJuiceSuggestionChips(["taste"])).toEqual([]);
    expect(coreJuiceSuggestionChips(["goals"])).toEqual([]);
    expect(coreJuiceSuggestionChips(["spending"])).toEqual([]);
    expect(coreJuiceSuggestionChips(["group_dynamics"])).toEqual([]);
  });

  it("synthesizes a specific AHA soft-propose, not a generic good-read", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Madrid",
      destinations: ["Madrid"],
      occasion: "wedding",
      purpose: "wedding",
      preferredArea: "Malasaña",
      stayDynamic: "shared_villa",
      attendees: { travelerCount: 7, couples: 1, childrenAges: [] },
      travelerMix: computeTravelerMix({ couples: 1, shared: 5, travelerCount: 7 }),
      mustHaves: ["tapas crawl"],
    });
    const msg = buildSoftProposeMessage(profile);
    expect(msg.toLowerCase()).toMatch(/madrid/);
    expect(msg.toLowerCase()).toMatch(/wedding|malasaña|malasana|villa|tapas|partner|7/);
    expect(msg.toLowerCase()).not.toMatch(/good read/);
    expect(msg).toMatch(/\?/);
    expect(msg).not.toContain("\u2014");
  });

  it("caps area-guide overview to a short Travis reaction", () => {
    const long =
      "Madrid is a vibrant European capital bursting with world-class museums, endless tapas bars, royal palaces, leafy parks, and buzzing nightlife that rewards late dinners and long walks through every barrio.";
    const capped = capAreaGuideOverview(long, "Madrid");
    expect(capped.length).toBeLessThanOrEqual(160);
    expect(capped).not.toContain("\u2014");
    expect(capped.toLowerCase()).toMatch(/madrid|vibrant|museum|tapas/);
  });

  it("does not hard-close on take-the-lead without group dynamics", () => {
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
    ).toBe(false);
    expect(signalsTakeTheLead("You take the lead")).toBe(true);
    expect(signalsTakeTheLead("Let's dive in")).toBe(true);
    expect(userSignalsApproval("Build my trip")).toBe(true);

    const withPeople = mergeTripProfile(profile, {
      stayDynamic: "shared_villa",
      separateHotelsOk: false,
      travelerMix: computeTravelerMix({ shared: 7, travelerCount: 7 }),
    });
    // "Let's dive in" only confirms an offer Travis already made.
    expect(
      shouldForceClose({
        profile: withPeople,
        userTurnCount: 2,
        userText: "Let's dive in",
      }),
    ).toBe(false);
    expect(
      shouldForceClose({
        profile: withPeople,
        userTurnCount: 2,
        userText: "Let's dive in",
        messages: [
          { role: "assistant", content: "I'd base you in Ipanema. Want me to build it?" },
          { role: "user", content: "Let's dive in" },
        ],
      }),
    ).toBe(true);
    expect(
      shouldForceClose({
        profile: withPeople,
        userTurnCount: 1,
        userText: "You take the lead",
      }),
    ).toBe(false);

    const ready = mergeTripProfile(withPeople, {
      origin: "New York",
      occasion: "carnival",
      vibe: "nightlife",
      spendingStyle: "smart_saver",
      plannedSchedule: { hasPlans: false },
      mustHaves: ["blocos"],
    });
    expect(
      shouldForceClose({
        profile: ready,
        userTurnCount: 2,
        userText: "Let's dive in",
        messages: [
          { role: "assistant", content: "Want me to build it?" },
          { role: "user", content: "Let's dive in" },
        ],
      }),
    ).toBe(true);
  });

  it("refuses early take-the-lead on Rio boys trip until rooming is known", async () => {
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
    expect(first.readyToBuild).toBe(false);
    expect(first.assistantMessage).not.toMatch(/cab|ride-share|car service/i);
    expect(first.assistantMessage).not.toContain("\u2014");

    Object.assign(intakeModel, { reply: "I would recommend a shared villa for your crew. Who is coming along?" });
    const rushed = await runIntakeChatTurn({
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
    expect(rushed.readyToBuild).toBe(false);
    expect(rushed.assistantMessage.toLowerCase()).toMatch(
      /crew|room|couples|sharing|villa|guess|who/i,
    );

    const withRooming = mergeTripProfile(first.profile, {
      stayDynamic: "shared_villa",
      separateHotelsOk: false,
      origin: "New York",
      spendingStyle: "smart_saver",
      splurgeFocus: "nightlife",
      plannedSchedule: { hasPlans: false },
      mustHaves: ["blocos"],
      preferredArea: "Ipanema",
      occasion: "carnival",
      travelerMix: computeTravelerMix({ shared: 7, travelerCount: 7 }),
    });
    const unconfirmed = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "Going to brazil in february, 7 of the boys, carnival party" },
        { role: "assistant", content: "I'd base you in Ipanema. Want me to build it?" },
        { role: "user", content: "Let's dive in" },
      ],
      profile: withRooming,
    });
    expect(unconfirmed.readyToBuild).toBe(false);
    expect(unconfirmed.readiness?.missing).toContain("duration");

    const closed = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Going to brazil in february, 7 of the boys, carnival party",
        },
        { role: "assistant", content: first.assistantMessage },
        {
          role: "user",
          content: "Shared villa under one roof, flying from NYC, February 10 to February 16, 2027",
        },
        { role: "assistant", content: "I'd base you in Ipanema. Want me to build it?" },
        { role: "user", content: "Let's dive in" },
      ],
      profile: withRooming,
    });
    expect(closed.readyToBuild).toBe(true);
    expect(closed.readyForApproval).toBe(true);
    expect(closed.tripBrief).not.toBeNull();
    expect(closed.assistantMessage.toLowerCase()).not.toMatch(/blueprint/);
    expect(closed.assistantMessage).not.toMatch(
      /lapa vs|zona sul\?|cab or|ride-share|immediately brings|incredible experience/i,
    );
  });

  it("re-shows a refined area guide when user asks for nightlife or Santa Teresa", async () => {
    Object.assign(intakeModel, { reply: "Ipanema and Lapa are lively neighborhoods in Rio, which neighborhood suits you best?" });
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

    Object.assign(intakeModel, { reply: "Santa Teresa has hillside streets and a quieter neighborhood feel, would you stay there?" });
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
    // The city guide is shown once; follow-up questions about an area are answered in chat.
    expect(second.areaGuide).toBeNull();
    expect(second.assistantMessage.toLowerCase()).toMatch(/santa teresa/);
    expect(second.assistantMessage).not.toMatch(
      /immediately brings|incredible experience/i,
    );
  });

  it("keeps asking people/juice at hard cap until curated; soft-proposes then needs confirm", async () => {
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
    Object.assign(intakeModel, { reply: "How does your crew know each other?" });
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
    // Without take-the-lead or full juice, stay open and dig into people.
    expect(turn.readyToBuild).toBe(false);
    expect(turn.assistantMessage.toLowerCase()).toMatch(
      /crew|room|couples|sharing|villa|guess|flying|hub|who|occasion|wedding|birthday/i,
    );

    const juicy = mergeTripProfile(profile, {
      origin: "New York",
      stayDynamic: "shared_villa",
      separateHotelsOk: false,
      spendingStyle: "smart_saver",
      splurgeFocus: "nightlife",
      plannedSchedule: { hasPlans: false },
      mustHaves: ["blocos"],
      preferredArea: "Ipanema",
      travelerMix: computeTravelerMix({ shared: 7, travelerCount: 7 }),
    });
    // Without confirmation, stay in chat.
    const proposed = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "7 boys rio carnival february" },
        { role: "assistant", content: turn.assistantMessage },
        { role: "user", content: "just the boys sharing" },
        { role: "assistant", content: "Nice, one roof then?" },
        {
          role: "user",
          content: "NYC hub, shared villa, go big on nightlife",
        },
      ],
      profile: juicy,
    });
    expect(proposed.readyToBuild).toBe(false);
    expect(proposed.readyForApproval).toBe(false);

    const unconfirmed = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "7 boys rio carnival february" },
        { role: "assistant", content: "I'd base you in Ipanema. Want me to build it?" },
        { role: "user", content: "Let's dive in" },
      ],
      profile: juicy,
    });
    expect(unconfirmed.readyToBuild).toBe(false);
    expect(unconfirmed.readiness?.missing).toContain("duration");

    const dated = mergeTripProfile(juicy, {
      dates: { start: "2027-02-10", end: "2027-02-16", nights: 6 },
    });
    Object.assign(intakeModel, {
      reply: "I'd base you in Ipanema for your six nights. Want me to build it?",
      flags: "ready=false; aha=true; guide=false; focus=-",
    });
    const offerMessages = [
      { role: "user" as const, content: "7 boys rio carnival, February 10 to February 16, 2027" },
      { role: "assistant" as const, content: "Are you all sharing?" },
      { role: "user" as const, content: "yes, shared villa" },
      { role: "assistant" as const, content: "What activities are you interested in?" },
      { role: "user" as const, content: "beach and nightlife" },
      { role: "assistant" as const, content: "What food do you enjoy?" },
      { role: "user" as const, content: "street food" },
      { role: "assistant" as const, content: "What pace do you prefer?" },
      { role: "user" as const, content: "late nights" },
      { role: "assistant" as const, content: "What is your budget?" },
      { role: "user" as const, content: "moderate budget" },
    ];
    const offer = await runIntakeChatTurn({ messages: offerMessages, profile: dated });
    expect(offer.readyToBuild).toBe(false);
    expect(offer.readiness?.nextAction).toBe("confirm_build");

    Object.assign(intakeModel, {
      reply: "I'm putting your Rio trip together now.",
      flags: "ready=true; aha=false; guide=false; focus=-",
    });
    const closed = await runIntakeChatTurn({
      messages: [
        ...offerMessages,
        { role: "assistant", content: offer.assistantMessage },
        { role: "user", content: "Let's dive in" },
      ],
      profile: offer.profile,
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
    Object.assign(intakeModel, { reply: "How many nights will you stay, and where are you flying from?" });
    const turn = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Rio in February, 5 of us, carnival energy",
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
      /crew|room|couples|sharing|villa|guess|nights|flying|hub|splurge|dinner|rhythm|early|late|bloco|sambadrome|who/i,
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
      separateHotelsOk: false,
      splurgeFocus: "dining",
      dailyRhythm: "late_night",
      discoveryStyle: "insider",
      vibe: "nightlife",
      occasion: "boys trip",
      spendingStyle: "smart_saver",
      userRecommendations: ["Guatape"],
      dietary: "one vegetarian",
      mustDos: ["Guatape"],
      mustNots: ["no tourist traps"],
      plannedScheduleHasPlans: false,
      plannedScheduleNotes: null,
      wishList: null,
      anchorEvents: null,
      interests: null,
    });
    expect(patch.travelerMix).toBeUndefined();
    expect(patch.originFlexible).toBe(true);
    expect(patch.origins).toEqual(["New York", "Miami"]);
    expect(patch.stayDynamic).toBe("shared_villa");
    expect(patch.separateHotelsOk).toBe(false);
    expect(patch.splurgeFocus).toBe("dining");
    expect(patch.dailyRhythm).toBe("late_night");
    expect(patch.discoveryStyle).toBe("insider");
    expect(patch.occasion).toBe("boys trip");
    expect(patch.spendingStyle).toBe("smart_saver");
    expect(patch.mustNots).toContain("no tourist traps");
    expect(patch.plannedSchedule?.hasPlans).toBe(false);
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
      separateHotelsOk: null,
      splurgeFocus: null,
      dailyRhythm: null,
      discoveryStyle: null,
      vibe: null,
      occasion: null,
      spendingStyle: null,
      userRecommendations: null,
      dietary: null,
      mustDos: null,
      mustNots: null,
      plannedScheduleHasPlans: null,
      plannedScheduleNotes: null,
      wishList: null,
      anchorEvents: null,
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

describe("low-info conversationalist intake (founder philosophy)", () => {
  it("asks about people/occasion after terse Madrid headcount, never readyToBuild", async () => {
    Object.assign(intakeModel, { reply: "Who is in your group, and what is the occasion?" });
    const turn = await runIntakeChatTurn({
      messages: [{ role: "user", content: "7 of us going to Madrid in May." }],
    });
    expect(turn.readyToBuild).toBe(false);
    expect(turn.readyForApproval).toBe(false);
    expect(turn.profile.destination?.toLowerCase()).toMatch(/madrid/);
    expect(turn.profile.attendees.travelerCount || turn.profile.travelerMix?.travelerCount).toBe(7);
    expect(turn.assistantMessage.toLowerCase()).toMatch(
      /crew|who|wedding|birthday|bachelor|boys|occasion|friends/i,
    );
    expect(turn.assistantMessage.split("?").length - 1).toBeLessThanOrEqual(2);
    expect(turn.assistantMessage).not.toMatch(
      /checklist|understood|got it, captain|immediately brings/i,
    );
  });

  it("digs into wedding + partner after terse occasion, still not readyToBuild", async () => {
    const prior = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Madrid",
      destinations: ["Madrid"],
      dates: { label: "May 2027" },
      attendees: { travelerCount: 7, childrenAges: [] },
      audience: "friends",
    });
    Object.assign(intakeModel, { extract: { occasion: "wedding" }, reply: "A wedding in Madrid sounds fun. Are you bringing a partner?" });
    const turn = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "7 of us going to Madrid in May." },
        {
          role: "assistant",
          content: "Seven, love it. Who's the crew? Bachelor party, birthday, just the boys?",
        },
        { role: "user", content: "My friend's wedding." },
      ],
      profile: prior,
    });
    expect(turn.readyToBuild).toBe(false);
    expect(turn.profile.occasion || turn.profile.purpose).toMatch(/wedding/i);
    expect(turn.profile.engagement?.level).not.toBe("low");
    expect(turn.assistantMessage.toLowerCase()).toMatch(
      /married|fianc|partner|who|crew|room|into|eat|chill|adventure/i,
    );
  });

  it("infers couple rooming from fiancée without jumping to trip creation", async () => {
    const prior = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Madrid",
      destinations: ["Madrid"],
      dates: { label: "May 2027", nights: 4 },
      attendees: { travelerCount: 7, childrenAges: [] },
      occasion: "wedding",
      purpose: "wedding",
      audience: "friends",
    });
    Object.assign(intakeModel, { extract: { travelerMix: { couples: 1, solos: 0, shared: 5 } }, reply: "Are you two into long dinners or a more adventurous week?" });
    const turn = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "7 of us going to Madrid in May." },
        { role: "assistant", content: "Seven, love it. Who's the crew?" },
        { role: "user", content: "My friend's wedding." },
        { role: "assistant", content: "That's sick. Who's getting married? You going with your fiancée?" },
        { role: "user", content: "Yeah, with my fiancée." },
      ],
      profile: prior,
    });
    expect(turn.readyToBuild).toBe(false);
    expect(turn.profile.travelerMix?.couples || turn.profile.attendees.couples).toBeGreaterThanOrEqual(1);
    expect(turn.profile.attendees.travelerCount).toBe(7);
    expect(turn.assistantMessage.toLowerCase()).toMatch(
      /into|eat|chill|adventure|guess|room|read/i,
    );
  });
});

describe("premature login close", () => {
  const ready = mergeTripProfile(createEmptyTripProfile(), {
    destination: "Madrid",
    destinations: ["Madrid"],
    dates: { start: "2027-05-26", end: "2027-05-31", label: "May 26 to May 31, 2027" },
    attendees: { travelerCount: 7, childrenAges: [] },
    stayDynamic: "shared_villa",
    travelerMix: computeTravelerMix({ shared: 7, travelerCount: 7 }),
    origin: "Mexico City",
  });

  it("does not close when the traveler says You take the lead", () => {
    expect(
      shouldForceClose({
        profile: ready,
        userTurnCount: 2,
        userText: "You take the lead",
        messages: [
          { role: "user", content: "Madrid in May with 6 friends" },
          { role: "assistant", content: "Want me to build it?" },
          { role: "user", content: "You take the lead" },
        ],
      }),
    ).toBe(false);
  });

  it("does not close on generic enthusiasm before an offer", () => {
    // An explicit "build it" skips optional questions, but still requires all trip details.
    expect(shouldForceClose({ profile: ready, userTurnCount: 2, userText: "build it" })).toBe(true);
    expect(intakeReadiness(ready, [
      { role: "user", content: "Madrid in May with 6 friends" },
      { role: "assistant", content: "Which neighborhood feels right?" },
      { role: "user", content: "build it" },
    ]).nextAction).toBe("ask_required");

    for (const text of ["let's go", "do it", "dive in", "Let's dive in"]) {
      expect(
        shouldForceClose({
          profile: ready,
          userTurnCount: 2,
          userText: text,
          messages: [
            { role: "user", content: "Madrid in May with 6 friends" },
            { role: "assistant", content: "Which neighborhood feels right?" },
            { role: "user", content: text },
          ],
        }),
      ).toBe(false);
    }
  });

  it("closes when enthusiasm confirms an offer to build", () => {
    expect(
      shouldForceClose({
        profile: ready,
        userTurnCount: 4,
        userText: "Let's dive in",
        messages: [
          { role: "assistant", content: "Malasana fits this crew. Want me to build it?" },
          { role: "user", content: "Let's dive in" },
        ],
      }),
    ).toBe(true);
    expect(previousAssistantOfferedBuild([
      { role: "assistant", content: "Which neighborhood feels right?" },
      { role: "user", content: "do it" },
    ])).toBe(false);
    expect(signalsBuildOfferConfirm("You take the lead")).toBe(false);
  });

  it("closes on an explicit build request", () => {
    expect(userSignalsExplicitBuild("Build my Malasana trip")).toBe(true);
    expect(userSignalsExplicitBuild("please build the trip")).toBe(true);
    expect(userSignalsExplicitBuild("let's go")).toBe(false);
    expect(
      shouldForceClose({
        profile: ready,
        userTurnCount: 3,
        userText: "Build my Malasana trip",
      }),
    ).toBe(true);
  });

  it("treats build and dive-in chips as build chips", () => {
    expect(isBuildSuggestionChip("Build my Malasana trip")).toBe(true);
    expect(isBuildSuggestionChip("Let's dive in")).toBe(true);
    expect(isBuildSuggestionChip("Refine the stay")).toBe(false);
  });

  it("does not jump to build when You take the lead is clicked early", async () => {
    const turn = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content:
            "I'm planning a trip to Madrid with 6 friends from Mexico City, May 26 to May 31, 2027. We want great food and a lively central neighborhood.",
        },
        { role: "assistant", content: "Here are a few areas." },
        { role: "user", content: "You take the lead" },
      ],
      profile: ready,
    });
    expect(turn.readyToBuild).toBe(false);
    if (!turn.readyForApproval) {
      expect(turn.suggestions.some((chip) => isBuildSuggestionChip(chip))).toBe(false);
    }
  });
});
