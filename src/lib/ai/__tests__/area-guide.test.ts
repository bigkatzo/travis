import { describe, expect, it } from "vitest";
import {
  AreaGuideSchema,
  buildStaticMapProxyUrl,
  curatedAreaGuide,
  parseAreaGuide,
  shouldShowAreaGuide,
} from "@/lib/ai/area-guide";
import { placePhotoProxyUrl } from "@/lib/providers/place-photos";

describe("areaGuide schema", () => {
  it("parses valid 3-4 area guides with lat/lng and photoQuery", () => {
    const guide = curatedAreaGuide("Rio Carnival");
    expect(guide).not.toBeNull();
    const parsed = AreaGuideSchema.parse(guide);
    expect(parsed.areas.length).toBeGreaterThanOrEqual(3);
    expect(parsed.areas.length).toBeLessThanOrEqual(4);
    for (const area of parsed.areas) {
      expect(area.lat).toBeGreaterThanOrEqual(-90);
      expect(area.lat).toBeLessThanOrEqual(90);
      expect(area.lng).toBeGreaterThanOrEqual(-180);
      expect(area.lng).toBeLessThanOrEqual(180);
      expect(area.photoQuery.length).toBeGreaterThan(5);
      expect(area.vibe.split(/\s+/).length).toBeLessThanOrEqual(6);
    }
    expect(parsed.overview).not.toContain("\u2014");
  });

  it("rejects invalid lat/lng", () => {
    expect(
      parseAreaGuide({
        city: "Rio",
        overview: "test",
        areas: [
          {
            name: "A",
            lat: 120,
            lng: -43,
            vibe: "x",
            bestFor: "y",
            photoQuery: "q",
          },
          {
            name: "B",
            lat: -22,
            lng: -43,
            vibe: "x",
            bestFor: "y",
            photoQuery: "q",
          },
          {
            name: "C",
            lat: -22,
            lng: -43,
            vibe: "x",
            bestFor: "y",
            photoQuery: "q",
          },
        ],
      }),
    ).toBeNull();
  });

  it("does not repeat after orientedCity is set", () => {
    expect(
      shouldShowAreaGuide({
        destination: "Rio de Janeiro",
        orientedCity: "Rio de Janeiro",
      }),
    ).toBe(false);
    expect(
      shouldShowAreaGuide({
        destination: "Rio de Janeiro",
        orientedCity: null,
      }),
    ).toBe(true);
    expect(
      shouldShowAreaGuide({
        destination: "Rio de Janeiro",
        orientedCity: null,
        readyToBuild: true,
      }),
    ).toBe(false);
  });

  it("builds a server-side static map proxy URL without tokens", () => {
    const guide = curatedAreaGuide("Lisbon")!;
    const url = buildStaticMapProxyUrl(guide);
    expect(url).toMatch(/^\/api\/maps\/static\?/);
    expect(url).not.toMatch(/access_token|MAPBOX|pk\./i);
    expect(placePhotoProxyUrl("places/abc/photos/xyz")).toMatch(
      /^\/api\/maps\/place-photo\?/,
    );
    expect(placePhotoProxyUrl("places/abc/photos/xyz")).not.toMatch(
      /GOOGLE|AIza/i,
    );
  });
});
