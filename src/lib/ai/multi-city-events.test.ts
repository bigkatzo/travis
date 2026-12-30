import { describe, it, expect } from "vitest";
import { alignEventCityDates, buildCityItinerary, syncMultiCity, tripStartForEvent } from "./multi-city";

const noDates: { start?: string; end?: string; nights?: number } = {};
const fair = { id: "canton-fair", title: "Canton Fair Phase 1", date: "2027-04-15", location: "Guangzhou", notes: "2027-04-15 to 2027-04-19. Phase 2: 2027-04-23 to 2027-04-27.", locked: true as const };
const base = {
  flightType: "multi_city",
  origin: "Mexico City",
  cityStops: [{ city: "Singapore", nights: 4 }, { city: "Guangzhou", nights: 14 }, { city: "Hong Kong", nights: 5 }],
  dates: { start: "2027-04-15", end: "2027-05-08" },
  anchorEvents: [fair],
};
const itinerary = (p: { cityStops: Array<{ city: string; nights?: number }>; dates: { start?: string; end?: string } }) =>
  buildCityItinerary({ stops: p.cityStops, start: p.dates.start!, end: p.dates.end }).map((s) => [s.city, s.checkIn, s.checkOut, s.nights]);

describe("multi-city event dates", () => {
  it("starts earlier cities before an event in a later city", () => {
    const p = alignEventCityDates(syncMultiCity(base));
    expect(p.dates).toMatchObject({ start: "2027-04-11", end: "2027-05-04", nights: 23 });
    expect(itinerary(p)).toEqual([
      ["Singapore", "2027-04-11", "2027-04-15", 4],
      ["Guangzhou", "2027-04-15", "2027-04-29", 14],
      ["Hong Kong", "2027-04-29", "2027-05-04", 5],
    ]);
    expect(alignEventCityDates(p)).toEqual(p);
    expect(tripStartForEvent({ ...base, dates: noDates }, fair)).toBe("2027-04-11");
    expect(alignEventCityDates({ ...base, dates: noDates }).dates.start).toBe("2027-04-11");
  });

  it("handles the last city, aliases, month boundaries, and dated legs", () => {
    const p = alignEventCityDates({
      ...base,
      dates: noDates,
      flightLegs: [
        { origin: "Mexico City", destination: "Singapore", date: "2027-01-10" },
        { origin: "Singapore", destination: "Guangzhou", date: "2027-01-14" },
        { origin: "Guangzhou", destination: "Hong Kong", date: "2027-01-28" },
        { origin: "Hong Kong", destination: "Mexico City", date: "2027-02-02" },
      ],
      anchorEvents: [{ title: "Art exhibition", date: "2027-01-10", location: "Central, HK" }],
    });
    expect(p.dates.start).toBe("2026-12-23");
    expect(p.dates.end).toBe("2027-01-15");
    expect(p.flightLegs?.map((l) => l.date)).toEqual(["2026-12-23", "2026-12-27", "2027-01-10", "2027-01-15"]);

    const shifted = alignEventCityDates({ ...base, flightLegs: [{ origin: "Mexico City", destination: "Singapore", date: "2027-04-15" }] });
    expect(shifted.flightLegs?.[0]?.date).toBe("2027-04-11");
  });

  it("keeps covering itineraries and leaves first-city and single-city dates alone", () => {
    const covered = { ...base, dates: { start: "2027-04-10", end: "2027-05-03" } };
    expect(alignEventCityDates(covered)).toBe(covered);
    const first = { ...base, anchorEvents: [{ ...fair, title: "Singapore Fair", location: "Singapore" }] };
    expect(alignEventCityDates(first)).toBe(first);
    const single = { ...base, flightType: "round_trip", cityStops: [] };
    expect(alignEventCityDates(single)).toBe(single);
    expect(tripStartForEvent(single, fair)).toBe("2027-04-15");
  });

  it.each([
    "Ends 2027-04-19",
    "End date: 2027-04-19; Phase 2: 2027-04-23 to 2027-04-27",
    "April 15 to 19, 2027",
    "15–19 April 2027",
  ])("covers the end of the event from notes: %s", (notes) => {
    // Guangzhou from April 3 to April 17 includes the opening day but not the whole fair.
    const partial = { ...base, dates: { start: "2027-03-30", end: "2027-04-22" }, anchorEvents: [{ ...fair, notes }] };
    expect(alignEventCityDates(partial).dates.start).toBe("2027-04-11");
  });

  it("keeps estimated city lengths when moving the trip", () => {
    const p = alignEventCityDates({
      ...base,
      cityStops: [{ city: "Singapore" }, { city: "Guangzhou", nights: 14 }, { city: "Hong Kong" }],
      dates: { start: "2027-04-15", end: "2027-05-08" },
    });
    expect(itinerary(p).map((s) => s[3])).toEqual(itinerary({
      cityStops: [{ city: "Singapore" }, { city: "Guangzhou", nights: 14 }, { city: "Hong Kong" }],
      dates: { start: "2027-04-15", end: "2027-05-08" },
    }).map((s) => s[3]));
  });
});
