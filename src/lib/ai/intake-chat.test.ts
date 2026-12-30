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
  contextChipsForBeat,
  extractProfilePatchFromText,
  normalizeNullableProfilePatch,
  parseIntakeLlmObject,
  runIntakeChatTurn,
} from "@/lib/ai/intake-chat";
import {
  buildTripBrief,
  createEmptyTripProfile,
  isSearchReady,
  mergeTripProfile,
  missingSearchFields,
  tripBriefToSearchMessage,
  userSignalsApproval,
} from "@/lib/ai/trip-profile";
import {
  TripDraftIncompleteError,
  heuristicDraftFromMessage,
} from "@/lib/ai/trip-planner";

describe("TripProfile extraction", () => {
  it("extracts origin, destination, dates, and party without inventing Madrid", () => {
    const patch = extractProfilePatchFromText(
      "Tel Aviv to Lisbon for 2027-06-10 to 2027-06-15, 3 couples, food & wine",
      createEmptyTripProfile(),
    );
    expect(patch.origin?.toLowerCase()).toContain("tel");
    expect(patch.destination?.toLowerCase()).toContain("lisbon");
    expect(patch.dates?.start).toBe("2027-06-10");
    expect(patch.dates?.end).toBe("2027-06-15");
    expect(patch.attendees?.couples).toBe(3);
    expect(patch.vibe).toBe("food_and_wine");
  });

  it("does not invent a destination when none is stated", () => {
    const patch = extractProfilePatchFromText(
      "We want a chill beach trip with 4 friends",
      createEmptyTripProfile(),
    );
    expect(patch.destination).toBeUndefined();
    expect(patch.destinations || []).toHaveLength(0);
    expect(patch.vibe).toBe("chill_beach");
    // "with 4 friends" includes the speaker => 5 travelers.
    expect(patch.attendees?.travelerCount).toBe(5);
    expect(patch.audience).toBe("friends");
  });

  it('recognizes "Tulum with the friends" destination and audience', () => {
    const patch = extractProfilePatchFromText(
      "Tulum with the friends",
      createEmptyTripProfile(),
    );
    expect(patch.destination).toBe("Tulum");
    expect(patch.destinations).toEqual(["Tulum"]);
    expect(patch.audience).toBe("friends");
  });

  it("recognizes known destinations and audience phrases", () => {
    expect(
      extractProfilePatchFromText("trip to Kyoto", createEmptyTripProfile())
        .destination,
    ).toBe("Kyoto");
    expect(
      extractProfilePatchFromText("going to Cartagena", createEmptyTripProfile())
        .destination,
    ).toBe("Cartagena");
    expect(
      extractProfilePatchFromText("Ibiza boys trip", createEmptyTripProfile()),
    ).toMatchObject({ destination: "Ibiza", purpose: "boys_trip" });
    expect(
      extractProfilePatchFromText("Bali girls trip", createEmptyTripProfile()),
    ).toMatchObject({ destination: "Bali", purpose: "girls_trip" });
    expect(
      extractProfilePatchFromText("solo Aspen", createEmptyTripProfile()),
    ).toMatchObject({ destination: "Aspen", audience: "solo" });
    expect(
      extractProfilePatchFromText(
        "family trip to Cancun",
        createEmptyTripProfile(),
      ),
    ).toMatchObject({ destination: "Cancun", audience: "family" });
  });

  it('extracts origin from "from / flying from / out of" phrases', () => {
    expect(
      extractProfilePatchFromText(
        "from Mexico City",
        createEmptyTripProfile(),
      ),
    ).toMatchObject({ origin: "Mexico City", origins: ["Mexico City"] });
    expect(
      extractProfilePatchFromText(
        "flying from CDMX",
        createEmptyTripProfile(),
      ).origin,
    ).toBe("Mexico City");
    expect(
      extractProfilePatchFromText(
        "leaving from Miami",
        createEmptyTripProfile(),
      ).origin,
    ).toBe("Miami");
    expect(
      extractProfilePatchFromText("out of NYC", createEmptyTripProfile())
        .origin,
    ).toBe("New York");
    expect(
      extractProfilePatchFromText(
        "Tulum with friends, flying from CDMX",
        createEmptyTripProfile(),
      ),
    ).toMatchObject({
      destination: "Tulum",
      origin: "Mexico City",
      audience: "friends",
    });
  });
});

describe("intake unavailable gateway", () => {
  it("reports ai-gateway-not-configured when offline", async () => {
    intakeModel.configured = false;
    await expect(runIntakeChatTurn({
      messages: [{ role: "user", content: "Tulum with the friends" }],
    })).rejects.toThrow("ai-gateway-not-configured");
    // No canned reply and no model request when the gateway is unavailable.
    expect(intakeModel.structured).toHaveLength(0);
    expect(intakeModel.voice).toHaveLength(0);
  });
});

describe("intake local voice", () => {
  it("does not open with Got it / Understood / echo filler", async () => {
    Object.assign(intakeModel, { reply: "Got it. Rio is lively during Carnival, which neighborhood would you like to stay in?" });
    const turn = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Going to brazil in february, 4 of the boys",
        },
      ],
    });
    expect(turn.assistantMessage).not.toMatch(
      /^(Understood|Got it|Noted|Sounds great)\b/i,
    );
    expect(turn.assistantMessage).not.toMatch(
      /large country with diverse experiences|offers something for everyone/i,
    );
    expect(turn.profile.dates?.start).toMatch(/^2027-02-/);
    expect(turn.profile.dates?.label).toMatch(/2027/);
    expect(turn.profile.dates?.label).not.toBe("February");
    expect(turn.profile.destination?.toLowerCase()).toMatch(/rio/);
    expect(turn.assistantMessage).not.toContain("\u2014");
    expect(turn.assistantMessage).not.toMatch(
      /immediately brings|incredible experience|Understood|Got it|Noted/i,
    );
    expect(turn.assistantMessage.toLowerCase()).toMatch(/carnival|rio/);
    expect(turn.readyToBuild).toBe(false);
    expect(turn.areaGuide?.city.toLowerCase()).toMatch(/rio/);
    expect(turn.areaGuide?.whatsappPollOptions?.length).toBeGreaterThanOrEqual(3);
  });
});

describe("Tulum with the friends intake turn", () => {
  it("does not ask Where are we headed and keeps concierge chips", async () => {
    Object.assign(intakeModel, { reply: "Understood. Tulum has La Veleta for quiet stays and cenotes nearby, which vibe suits your friends?", chips: ["Beach clubs + cenotes", "Quiet villa week", "Mix of both"] });
    const turn = await runIntakeChatTurn({
      messages: [{ role: "user", content: "Tulum with the friends" }],
    });

    expect(turn.profile.destination).toBe("Tulum");
    expect(turn.profile.audience).toBe("friends");
    expect(turn.assistantMessage).not.toMatch(
      /^(Understood|Got it|Noted|Sounds great)\b/i,
    );
    expect(turn.assistantMessage).not.toMatch(/Where are we headed/i);
    expect(turn.assistantMessage.toLowerCase()).toMatch(
      /aldea zama|la veleta|beach club|cenote|cun|tqo|villa/,
    );
    expect(turn.suggestions).toHaveLength(3);
    expect(turn.suggestions.join(" ")).not.toMatch(/Lisbon|Mexico City|somewhere warm/i);
    expect(turn.suggestions).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Beach clubs \+ cenotes|Quiet villa week|Mix of both/i),
      ]),
    );
  });

  it("drops destination chip walls after vibe is known", async () => {
    Object.assign(intakeModel, { chips: ["Beach clubs + cenotes", "Quiet villa week", "Mix of both"] });
    const first = await runIntakeChatTurn({
      messages: [{ role: "user", content: "Tulum with the friends" }],
    });
    Object.assign(intakeModel, { extract: { vibe: "chill_beach", stayStyle: "villa" }, reply: "A quiet villa sounds good. Where are you all flying from?", chips: [] });
    const second = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "Tulum with the friends" },
        { role: "assistant", content: first.assistantMessage },
        { role: "user", content: "Quiet villa week" },
      ],
      profile: first.profile,
    });
    expect(second.profile.vibe).toBeTruthy();
    // Mid-conversation: no destination walls; chips only for real choices or [].
    expect(second.suggestions.join(" ")).not.toMatch(
      /Lisbon|Mexico City|somewhere warm/i,
    );
    expect(second.suggestions.length).toBeLessThanOrEqual(3);
    expect(second.readyToBuild).toBe(false);
  });

  it("includes Mexico City on Tulum origin chips", () => {
    const chips = contextChipsForBeat("origin", {
      ...createEmptyTripProfile(),
      destination: "Tulum",
      destinations: ["Tulum"],
      audience: "friends",
    });
    expect(chips).toEqual(["Mexico City", "New York", "Miami"]);
  });
});

describe("nullable LLM schema normalization", () => {
  it("parses partial nullable structured responses without wiping fields", () => {
    const parsed = parseIntakeLlmObject({
      assistantMessage: "Tulum with friends. Want a villa week or beach clubs?",
      profilePatch: {
        purpose: null,
        vibe: null,
        activities: null,
        audience: "friends",
        attendees: null,
        origin: null,
        origins: null,
        destination: "Tulum",
        destinations: ["Tulum"],
        destinationOpen: false,
        dates: null,
        budget: null,
        stayStyle: null,
        nonNegotiables: null,
        title: null,
      },
      suggestions: ["Beach clubs + cenotes", "Chill villa week", "4-5 days"],
      readyForApproval: false,
    });

    expect(parsed.profilePatch.destination).toBe("Tulum");
    expect(parsed.profilePatch.audience).toBe("friends");
    expect(parsed.profilePatch.origin).toBeNull();
    expect(parsed.profilePatch.dates).toBeNull();

    const patch = normalizeNullableProfilePatch(parsed.profilePatch);
    expect(patch.destination).toBe("Tulum");
    expect(patch.audience).toBe("friends");
    expect(patch.origin).toBeUndefined();
    expect(patch.dates).toBeUndefined();

    const prior = mergeTripProfile(createEmptyTripProfile(), {
      origin: "New York",
      origins: ["New York"],
    });
    const merged = mergeTripProfile(prior, patch);
    expect(merged.origin).toBe("New York");
    expect(merged.destination).toBe("Tulum");
    expect(merged.audience).toBe("friends");
  });

  it("accepts sparse objects missing nested keys via parseIntakeLlmObject", () => {
    const parsed = parseIntakeLlmObject({
      assistantMessage: "Got the friends trip vibe.",
      profilePatch: {
        destination: "Cabo",
      },
      suggestions: ["4-5 days"],
    });
    expect(parsed.profilePatch.destination).toBe("Cabo");
    expect(parsed.profilePatch.audience).toBeNull();
    expect(parsed.readyForApproval).toBe(false);
  });
});

describe("readyForApproval gating", () => {
  it("requires origin, destination, dates, and travelers", () => {
    let profile = createEmptyTripProfile();
    expect(missingSearchFields(profile)).toEqual(
      expect.arrayContaining(["origin", "destination", "dates", "travelers"]),
    );

    profile = mergeTripProfile(profile, {
      origin: "Tel Aviv",
      origins: ["Tel Aviv"],
      destination: "Madrid",
      destinations: ["Madrid"],
      dates: { start: "2027-05-26", end: "2027-05-31" },
      attendees: { travelerCount: 7, childrenAges: [] },
    });
    expect(isSearchReady(profile)).toBe(true);
    expect(userSignalsApproval("got it")).toBe(true);
    expect(userSignalsApproval("tell me more")).toBe(false);
  });

  it("builds a brief and search message from a full profile", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      title: "Madrid Wedding",
      origin: "Tel Aviv",
      origins: ["Tel Aviv"],
      destination: "Madrid",
      destinations: ["Madrid"],
      dates: {
        start: "2027-05-26",
        end: "2027-05-31",
        flexibility: "plus_minus_1",
      },
      attendees: { couples: 3, solos: 1, travelerCount: 7, childrenAges: [] },
      purpose: "wedding",
      occasion: "wedding",
      vibe: "culture_and_design",
      stayStyle: "boutique_hotel",
      preferredArea: "Malasaña",
      budget: { currency: "EUR", perPerson: 250, tier: "smart_saver" },
      splurgeFocus: "food",
      dailyRhythm: "late_nights",
      activities: ["group dinners", "Toledo day trip"],
    });
    const brief = buildTripBrief(profile);
    expect(brief.route).toMatch(/Tel Aviv/);
    expect(brief.route).toMatch(/Madrid/);
    expect(brief.travelerCount).toBe(7);
    const message = tripBriefToSearchMessage(brief);
    expect(message).toMatch(/Tel Aviv to Madrid/);
    expect(message).toMatch(/2027-05-26/);
    expect(message).toMatch(/wedding/i);
    expect(message).toMatch(/Malasaña|Malasana/i);
    expect(message).toMatch(/250|smart saver|EUR/i);
    expect(message).toMatch(/splurge on food/i);
    expect(message).toMatch(/late nights rhythm|late_nights/i);
  });

  it("multi-turn local intake soft-proposes only after people juice, then dives in", async () => {
    const first = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content:
            "Tel Aviv to Madrid, 2027-05-26 to 2027-05-31, give or take a day, 3 couples and 1 friend, boutique hotel, wedding vibe",
        },
      ],
    });
    expect(first.readyForApproval).toBe(false);
    expect(first.readyToBuild).toBe(false);
    expect(isSearchReady(first.profile)).toBe(true);

    const juicy = mergeTripProfile(first.profile, {
      stayDynamic: "boutique_rooms",
      separateHotelsOk: true,
      spendingStyle: "smart_saver",
      plannedSchedule: { hasPlans: true, notes: "wedding" },
      mustHaves: ["group dinners"],
      preferredArea: "Chamberí",
    });
    const second = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content:
            "Tel Aviv to Madrid, 2027-05-26 to 2027-05-31, give or take a day, 3 couples and 1 friend, boutique hotel, wedding vibe",
        },
        { role: "assistant", content: first.assistantMessage },
        {
          role: "user",
          content: "Separate boutique rooms are fine, smart saver, wedding is fixed",
        },
        { role: "assistant", content: "Ok, I think I've got a good read. Want me to build it?" },
        { role: "user", content: "Let's dive in" },
      ],
      profile: juicy,
    });
    expect(second.readyToBuild).toBe(true);
    expect(second.readyForApproval).toBe(true);
    expect(second.tripBrief).not.toBeNull();
    expect(second.tripBrief?.destination.toLowerCase()).toContain("madrid");
  });

  it("refines destination across turns", async () => {
    const first = await runIntakeChatTurn({
      messages: [{ role: "user", content: "We want to ski with 6 friends" }],
    });
    // "with 6 friends" includes the speaker => 7 travelers.
    expect(first.profile.attendees.travelerCount).toBe(7);
    expect(first.readyForApproval).toBe(false);

    const second = await runIntakeChatTurn({
      messages: [
        { role: "user", content: "We want to ski with 6 friends" },
        { role: "assistant", content: first.assistantMessage },
        {
          role: "user",
          content: "New York to Aspen, 2027-01-10 to 2027-01-17",
        },
      ],
      profile: first.profile,
    });
    expect(second.profile.destination?.toLowerCase()).toContain("aspen");
    expect(second.profile.origin?.toLowerCase()).toMatch(/new york/);
    expect(isSearchReady(second.profile)).toBe(true);
  });
});

describe("taste engine intake wiring", () => {
  it("detects friends weekend archetype without inventing couples", () => {
    const patch = extractProfilePatchFromText(
      "Tulum with the friends, 6 of us, mid February",
      createEmptyTripProfile(),
      { today: "2026-12-28" },
    );
    expect(patch.archetype).toBe("friends_weekend");
    expect(patch.attendees?.travelerCount).toBe(6);
    expect(patch.attendees?.couples || 0).toBe(0);
    expect(patch.dates?.start).toMatch(/^2027-02-/);
    const brief = buildTripBrief(
      mergeTripProfile(createEmptyTripProfile(), patch),
    );
    expect(brief.travelersLabel.toLowerCase()).not.toMatch(/couples/);
  });

  it("detects mixed dietary group for Buenos Aires", () => {
    const patch = extractProfilePatchFromText(
      "Buenos Aires with a mixed group, two vegans",
      createEmptyTripProfile(),
    );
    expect(patch.dietary?.mixedGroup).toBe(true);
    expect(patch.dietary?.profiles).toEqual(
      expect.arrayContaining(["vegan", "mixed_group"]),
    );
  });
});

describe("silent Madrid heuristic fallback is gone", () => {
  it("throws TripDraftIncompleteError instead of inventing Madrid dates", () => {
    expect(() => heuristicDraftFromMessage("we want a trip somewhere")).toThrow(
      TripDraftIncompleteError,
    );
    try {
      heuristicDraftFromMessage("plan something fun for the crew");
      expect.fail("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(TripDraftIncompleteError);
      const incomplete = err as TripDraftIncompleteError;
      expect(incomplete.missingFields).toEqual(
        expect.arrayContaining(["origin", "destination", "dates"]),
      );
      expect(incomplete.code).toBe("missing_fields");
    }
  });

  it("still parses an explicit TLV-MAD message", () => {
    const draft = heuristicDraftFromMessage(
      "Tel Aviv to Madrid, 2027-05-26 to 2027-05-31, give or take a day, 3 couples and 2 friends",
    );
    expect(draft.originRaw.toLowerCase()).toContain("tel");
    expect(draft.destinationRaw.toLowerCase()).toContain("madrid");
    expect(draft.anchorDepart).toBe("2027-05-26");
    expect(draft.anchorReturn).toBe("2027-05-31");
  });
});
