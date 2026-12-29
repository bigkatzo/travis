import { describe, expect, it } from "vitest";
import {
  cleanGuestName,
  extractProfilePatchFromText,
  normalizeRecommendationList,
  parseNaturalMonthDayRange,
} from "@/lib/ai/intake-chat";
import { createEmptyTripProfile } from "@/lib/ai/trip-profile";

describe("intake extract date + recommendation fixes", () => {
  it("parses explicit Feb 14 to 18 2027 without mid-month defaults", () => {
    const parsed = parseNaturalMonthDayRange(
      "Aspen Feb 14 to 18 2027",
      "2026-12-28",
    );
    expect(parsed).toEqual({
      start: "2027-02-14",
      end: "2027-02-18",
      label: "Feb 2027",
    });

    const patch = extractProfilePatchFromText(
      "Snowmass slopeside Feb 14 to 18 2027, $1500/person, Ajax Tavern, Guatape with Maia",
      createEmptyTripProfile(),
    );
    expect(patch.dates?.start).toBe("2027-02-14");
    expect(patch.dates?.end).toBe("2027-02-18");
    expect(patch.dates?.start).not.toBe("2027-02-15");
  });

  it("still uses fuzzy mid-month only for bare months", () => {
    const patch = extractProfilePatchFromText(
      "Going to Brazil in February with the boys",
      createEmptyTripProfile(),
    );
    expect(patch.dates?.start).toBeTruthy();
    expect(patch.dates?.label).toMatch(/2027|February/i);
    expect(patch.dates?.nights).toBeUndefined();
    expect(patch.dates?.end).toBeUndefined();
  });

  it("never coerces recommendation objects into [object Object]", () => {
    expect(
      normalizeRecommendationList([
        "Ajax Tavern",
        { name: "Guatapé" },
        { place: "Snowmass" },
        {},
        "[object Object]",
      ]),
    ).toEqual(["Ajax Tavern", "Guatapé", "Snowmass"]);
  });

  it("cleans partner names like Maia are -> Maia", () => {
    expect(cleanGuestName("Maia are")).toBe("Maia");
    expect(cleanGuestName("Rafa")).toBe("Rafa");
  });

  it("counts 1 couple + 1 solo + 5 shared as 8 travelers", () => {
    const patch = extractProfilePatchFromText(
      "Medellin with 1 couple, 1 solo, 5 shared, Guatape must-do",
      createEmptyTripProfile(),
    );
    expect(patch.travelerMix?.travelerCount).toBe(8);
    expect(patch.attendees?.travelerCount).toBe(8);
  });

  it("maps 5 days to nights=4 and with 4 friends to travelerCount=5", () => {
    const patch = extractProfilePatchFromText(
      "Tokyo for 5 days with 4 friends, great coffee",
      createEmptyTripProfile(),
    );
    expect(patch.dates?.nights).toBe(4);
    expect(patch.attendees?.travelerCount).toBe(5);
    expect(patch.activities).toEqual(
      expect.arrayContaining(["great coffee"]),
    );
    expect(patch.userRecommendations).toEqual(
      expect.arrayContaining(["great coffee"]),
    );
  });

  it("defaults bare $1500 budget to total scope, not per person", () => {
    const total = extractProfilePatchFromText(
      "Aspen with a $1500 budget",
      createEmptyTripProfile(),
    );
    expect(total.budget?.scope).toBe("total");
    expect(total.budget?.total).toBe(1500);
    expect(total.budget?.perPerson).toBeUndefined();

    const per = extractProfilePatchFromText(
      "Aspen at $1500/person",
      createEmptyTripProfile(),
    );
    expect(per.budget?.scope).toBe("per_person");
    expect(per.budget?.perPerson).toBe(1500);
  });
});
