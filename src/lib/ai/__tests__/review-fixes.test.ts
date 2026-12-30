import { describe, expect, it } from "vitest";
import {
  extractProfilePatchFromText,
  parseNaturalMonthDayRange,
} from "@/lib/ai/intake-chat";
import {
  buildTripBrief,
  createEmptyTripProfile,
  mergeTripProfile,
  tripBriefToSearchMessage,
} from "@/lib/ai/trip-profile";
import { decodeHtmlEntities } from "@/lib/ai/area-guide";
import { buildTripCoverPrompt } from "@/lib/ai/image-router";
import {
  recommendationsToExploreItems,
  type TripPlanSnapshot,
} from "@/lib/trips/explore-persist";
import { enrichStayRankContext } from "@/lib/ai/search-orchestrator";

const TODAY = "2026-12-28";

describe("date ranges with a repeated or second month", () => {
  it("parses 'May 26 to May 31, 2027'", () => {
    expect(
      parseNaturalMonthDayRange(
        "I'm planning a trip to Madrid with 6 friends from Mexico City, May 26 to May 31, 2027.",
        TODAY,
      ),
    ).toMatchObject({ start: "2027-05-26", end: "2027-05-31" });
  });

  it("parses cross-month and year-wrapping ranges", () => {
    expect(parseNaturalMonthDayRange("May 30 to June 2, 2027", TODAY)).toMatchObject({
      start: "2027-05-30",
      end: "2027-06-02",
    });
    expect(
      parseNaturalMonthDayRange("December 28 to January 3, 2027", TODAY),
    ).toMatchObject({ start: "2027-12-28", end: "2028-01-03" });
  });

  it("keeps the old formats", () => {
    expect(parseNaturalMonthDayRange("Aspen Feb 14 to 18 2027", TODAY)).toEqual({
      start: "2027-02-14",
      end: "2027-02-18",
      label: "Feb 2027",
    });
    expect(parseNaturalMonthDayRange("February 14-18, 2027", TODAY)).toMatchObject({
      start: "2027-02-14",
      end: "2027-02-18",
    });
    expect(parseNaturalMonthDayRange("Going to Brazil in February", TODAY)).toBeNull();
  });

  it("puts the end date on the brief", () => {
    const patch = extractProfilePatchFromText(
      "Trip to Madrid, May 26 to May 31, 2027, 7 of us",
      createEmptyTripProfile(),
    );
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      ...patch,
      destination: "Madrid",
    });
    const brief = buildTripBrief(profile);
    expect(brief.startDate).toBe("2027-05-26");
    expect(brief.endDate).toBe("2027-05-31");
  });

  it("does not let a later undefined end erase a known end", () => {
    const base = mergeTripProfile(createEmptyTripProfile(), {
      dates: { start: "2027-05-26", end: "2027-05-31" },
    });
    const merged = mergeTripProfile(base, {
      dates: { start: "2027-05-26", end: undefined, label: "May 26 to May 31 2027" },
    });
    expect(merged.dates.end).toBe("2027-05-31");
  });
});

describe("budget unit", () => {
  it("keeps 'a night per room' instead of showing per person", () => {
    const patch = extractProfilePatchFromText(
      "Budget is around $200 a night per room",
      createEmptyTripProfile(),
    );
    expect(patch.budget?.unit).toBe("per_room_night");
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      ...patch,
      destination: "Madrid",
      budget: { ...(patch.budget || {}), perPerson: 200 },
    });
    const brief = buildTripBrief(profile);
    expect(brief.budgetCurrency).toContain("/night per room");
    expect(brief.budgetCurrency).not.toContain("/person");
    expect(tripBriefToSearchMessage(brief)).toContain("per night per room");
  });

  it("still treats per person budgets as per person", () => {
    const patch = extractProfilePatchFromText(
      "$1500/person for the trip",
      createEmptyTripProfile(),
    );
    expect(patch.budget?.perPerson).toBe(1500);
    expect(patch.budget?.unit).toBeUndefined();
  });
});

describe("brief vibe labels", () => {
  it("shows human-readable vibe values", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Madrid",
      vibe: "food_culture",
      occasion: "lively_central",
    });
    const brief = buildTripBrief(profile);
    expect(brief.vibePurpose.toLowerCase()).toContain("food culture");
    expect(brief.vibePurpose.toLowerCase()).toContain("lively central");
    expect(brief.vibePurpose).not.toContain("_");
  });
});

describe("area guide entities", () => {
  it("decodes named entities", () => {
    expect(decodeHtmlEntities("Malasa&ntilde;a")).toBe("Malasa\u00f1a");
    expect(decodeHtmlEntities("Sol-Gran V&iacute;a")).toBe("Sol-Gran V\u00eda");
    expect(decodeHtmlEntities("Guatap&#233;")).toBe("Guatap\u00e9");
  });
});

describe("cover prompt", () => {
  it("asks for the destination, not a coastline", () => {
    const prompt = buildTripCoverPrompt({ destination: "Madrid, Spain" });
    expect(prompt).not.toMatch(/coastline/i);
    expect(prompt).toContain("Madrid, Spain");
  });
});

describe("area guide pins for the chosen base", () => {
  it("adds the chosen area coordinates to the search message", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      origin: "Mexico City",
      destination: "Madrid",
      preferredArea: "Malasa\u00f1a",
      dates: { start: "2027-05-26", end: "2027-05-31" },
      areaPins: [
        { name: "Malasa\u00f1a", lat: 40.4265, lng: -3.7038 },
        { name: "Retiro", lat: 40.4153, lng: -3.6844 },
      ],
    });
    const msg = tripBriefToSearchMessage(buildTripBrief(profile));
    expect(msg).toContain("area pin 40.4265,-3.7038");
  });

  it("uses curated area guide coordinates when the preferred area has no anchor", async () => {
    const plan = {
      destination: { label: "Madrid, Spain", raw: "Madrid" },
      stays: { neighborhoods: ["Malasa\u00f1a"], anchors: [] },
      activities: { interests: [], lockedAnchors: [] },
      vibe: [],
    } as unknown as Parameters<typeof enrichStayRankContext>[1];
    const ctx = await enrichStayRankContext(
      { preferredNeighborhoods: ["Malasa\u00f1a"], preferredAreaLabel: "Malasa\u00f1a", locationAnchors: [] },
      plan,
      [],
    );
    expect(
      (ctx.locationAnchors || []).some(
        (a) => Math.abs(a.latitude - 40.4265) < 0.001 && Math.abs(a.longitude + 3.7038) < 0.001,
      ),
    ).toBe(true);
  });
});

describe("hotels are never activities", () => {
  it("drops lodging pins from activity and food items", () => {
    const snapshot = {
      plan: { currency: "USD" },
      recommendations: {
        flights: { best_overall: [], cheapest: [], fastest_nonstop: [], best_refundable_value: [] },
        stays: { best_overall: [], cheapest: [], best_refundable_value: [] },
        places: [
          {
            placeId: "stay:lp38109",
            name: "Hotel Puerta America",
            lat: 40.44,
            lng: -3.67,
            types: ["lodging"],
            source: "stay",
          },
          {
            placeId: "p-prado",
            name: "Prado Museum",
            lat: 40.41,
            lng: -3.69,
            types: ["museum"],
            source: "engine",
          },
        ],
        friendPicks: [],
      },
      dateMatrix: [],
      advocacyHighlights: [],
    } as unknown as TripPlanSnapshot;
    const items = recommendationsToExploreItems(snapshot);
    expect(items.some((i) => i.title === "Hotel Puerta America")).toBe(false);
    expect(items.find((i) => i.title === "Prado Museum")?.category).toBe("activity");
  });
});

describe("follow-up review fixes", () => {
  it("does not let a later null end erase a known end", () => {
    const base = mergeTripProfile(createEmptyTripProfile(), {
      dates: { start: "2027-05-26", end: "2027-05-31" },
    });
    const merged = mergeTripProfile(base, {
      dates: { start: "2027-05-26", end: null, label: "May 2027" } as never,
    });
    expect(merged.dates.end).toBe("2027-05-31");
    expect(merged.dates.start).toBe("2027-05-26");
  });

  it("does not print undefined in the vibe label", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      occasion: "food_culture",
      purpose: null as never,
      vibe: "nightlife",
    });
    const brief = buildTripBrief(profile);
    expect(brief.vibePurpose).toBe("Food culture · nightlife");
    expect(brief.vibePurpose).not.toContain("undefined");

    const withoutOccasion = buildTripBrief(mergeTripProfile(createEmptyTripProfile(), {
      archetype: "food_culture",
      purpose: null as never,
      vibe: "nightlife",
    }));
    expect(withoutOccasion.vibePurpose).toBe("Nightlife");
    expect(withoutOccasion.vibePurpose).not.toContain("undefined");
  });

  it("drops a vague friend pick with no coordinates", () => {
    const snapshot = {
      plan: { currency: "USD" },
      recommendations: {
        flights: { best_overall: [], cheapest: [], fastest_nonstop: [], best_refundable_value: [] },
        stays: { best_overall: [], cheapest: [], best_refundable_value: [] },
        places: [],
        friendPicks: [
          {
            placeId: "friend:art-museums",
            name: "art museums",
            lat: null,
            lng: null,
            types: ["friend_recommendation"],
            source: "friend_rec",
          },
          {
            placeId: "friend:prado",
            name: "Prado Museum",
            lat: null,
            lng: null,
            types: ["friend_recommendation"],
            source: "friend_rec",
          },
        ],
      },
      dateMatrix: [],
      advocacyHighlights: [],
    } as unknown as TripPlanSnapshot;
    const items = recommendationsToExploreItems(snapshot);
    expect(items.some((i) => i.title === "art museums")).toBe(false);
    expect(items.some((i) => i.title === "Prado Museum")).toBe(true);
  });
});

describe("hex area entities", () => {
  it("decodes hex entities, including a swallowed following letter", () => {
    expect(decodeHtmlEntities("Malasa&#xf1a;")).toBe("Malasaña");
    expect(decodeHtmlEntities("Sol-Gran V&#xed;a")).toBe("Sol-Gran Vía");
    expect(decodeHtmlEntities("Malasa#xf1a")).toBe("Malasaña");
    expect(decodeHtmlEntities("Sol-Gran V#xed a")).toBe("Sol-Gran Vía");
  });
});
