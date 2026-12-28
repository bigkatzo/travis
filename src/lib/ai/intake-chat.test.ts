import { describe, expect, it } from "vitest";
import {
  extractProfilePatchFromText,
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
    expect(patch.attendees?.travelerCount).toBe(4);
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
      vibe: "culture_and_design",
      stayStyle: "boutique_hotel",
      activities: ["group dinners", "Toledo day trip"],
    });
    const brief = buildTripBrief(profile);
    expect(brief.route).toMatch(/Tel Aviv/);
    expect(brief.route).toMatch(/Madrid/);
    expect(brief.travelerCount).toBe(7);
    const message = tripBriefToSearchMessage(brief);
    expect(message).toMatch(/Tel Aviv to Madrid/);
    expect(message).toMatch(/2027-05-26/);
  });

  it("multi-turn local intake reaches readyForApproval on GOT IT", async () => {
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
    expect(isSearchReady(first.profile)).toBe(true);

    const second = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content:
            "Tel Aviv to Madrid, 2027-05-26 to 2027-05-31, give or take a day, 3 couples and 1 friend, boutique hotel, wedding vibe",
        },
        { role: "assistant", content: first.assistantMessage },
        { role: "user", content: "got it" },
      ],
      profile: first.profile,
    });
    expect(second.readyForApproval).toBe(true);
    expect(second.tripBrief).not.toBeNull();
    expect(second.tripBrief?.destination.toLowerCase()).toContain("madrid");
  });

  it("refines destination across turns", async () => {
    const first = await runIntakeChatTurn({
      messages: [{ role: "user", content: "We want to ski with 6 friends" }],
    });
    expect(first.profile.attendees.travelerCount).toBe(6);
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
