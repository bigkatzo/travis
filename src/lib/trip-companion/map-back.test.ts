import { describe, expect, it } from "vitest";
import { mapBackFallback, mapBackSteps, tripForMapLocation } from "./map-back";
import { DEMO_TRIP_CONTEXT } from "./trip-nav";

const origin = "https://travis.run";

describe("map back navigation", () => {
  it("recognizes demo, trip, legacy, and embedded map URLs", () => {
    expect(tripForMapLocation("/demo/madrid/map", origin)).toBe(DEMO_TRIP_CONTEXT);
    expect(tripForMapLocation("/demo/madrid/map?embed=1", origin)).toBe(DEMO_TRIP_CONTEXT);
    expect(tripForMapLocation("/t/abc123/map", origin)).toBe("abc123");
    expect(tripForMapLocation("/map?trip=abc123", origin)).toBe("abc123");
    expect(mapBackFallback(tripForMapLocation("/demo/madrid/map", origin))).toBe("/demo/madrid");
    expect(mapBackFallback(tripForMapLocation("/t/abc123/map", origin))).toBe("/t/abc123");
    expect(tripForMapLocation("https://example.com/t/abc123/map", origin)).toBeNull();
  });

  it("returns to the previous screen in the same trip and skips map redirects", () => {
    expect(mapBackSteps(["/map?trip=abc123", "/t/abc123/explore"], "abc123", origin)).toBe(2);
    expect(mapBackSteps(["/demo/madrid/plan"], DEMO_TRIP_CONTEXT, origin)).toBe(1);
  });

  it("uses the trip fallback when the previous screen is outside that trip", () => {
    for (const previous of ["/app", "/t/other/explore", "https://example.com", null]) {
      expect(mapBackSteps([previous], "abc123", origin)).toBe(0);
    }
  });
});
