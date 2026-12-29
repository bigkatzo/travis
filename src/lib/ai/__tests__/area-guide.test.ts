import { describe, expect, it } from "vitest";
import {
  AreaGuideSchema,
  buildStaticMapProxyUrl,
  curatedAreaGuide,
  parseAreaGuide,
  refineCuratedGuide,
  shouldShowAreaGuide,
  signalsAreaGuideRefine,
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
      expect(area.vibe.length).toBeGreaterThan(3);
      expect(area.stayStyle).toBeTruthy();
    }
    expect(parsed.overview).not.toContain("\u2014");
    expect(guide!.whatsappPollOptions?.length).toBeGreaterThanOrEqual(3);
  });

  it("accepts LLM-shaped guides for non-curated cities", () => {
    const parsed = parseAreaGuide({
      city: "Medellín",
      overview: "Laureles for calm nights, Provenza for the buzz.",
      areas: [
        {
          name: "Laureles",
          lat: 6.245,
          lng: -75.594,
          vibe: "Local calm & cafes",
          bestFor: "Quiet crew base",
          stayStyle: "Apartment stays",
          photoQuery: "Laureles Medellin cafes",
        },
        {
          name: "Provenza",
          lat: 6.209,
          lng: -75.567,
          vibe: "Nightlife & restaurants",
          bestFor: "Social evenings",
          stayStyle: "Boutique hotels",
          photoQuery: "Provenza Medellin nightlife",
        },
        {
          name: "El Poblado",
          lat: 6.208,
          lng: -75.566,
          vibe: "Hotels parks & easy access",
          bestFor: "First-timer convenience",
          stayStyle: "Upscale hotels",
          photoQuery: "El Poblado Medellin park",
        },
      ],
      whatsappPollOptions: ["Laureles", "Provenza", "El Poblado"],
    });
    expect(parsed?.city).toBe("Medellín");
    expect(parsed?.areas).toHaveLength(3);
    expect(parsed?.whatsappPollOptions).toEqual([
      "Laureles",
      "Provenza",
      "El Poblado",
    ]);
  });

  it("clamps out-of-range lat/lng instead of rejecting soft LLM output", () => {
    const parsed = parseAreaGuide({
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
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.areas[0]!.lat).toBe(90);
  });

  it("separates Rio Santa Teresa vs Lapa and Aspen Ajax vs Downtown pins", () => {
    const rio = curatedAreaGuide("Rio de Janeiro")!;
    const santa = rio.areas.find((a) => /santa teresa/i.test(a.name))!;
    const lapa = rio.areas.find((a) => /^lapa$/i.test(a.name))!;
    const distRio = Math.hypot(santa.lat - lapa.lat, santa.lng - lapa.lng);
    expect(distRio).toBeGreaterThan(0.005);

    const aspen = curatedAreaGuide("Aspen")!;
    const ajax = aspen.areas.find((a) => /ajax/i.test(a.name))!;
    const downtown = aspen.areas.find((a) => /downtown/i.test(a.name))!;
    const distAspen = Math.hypot(ajax.lat - downtown.lat, ajax.lng - downtown.lng);
    expect(distAspen).toBeGreaterThan(0.004);
  });

  it("does not repeat after orientedCity unless refining", () => {
    expect(
      shouldShowAreaGuide({
        destination: "Rio de Janeiro",
        orientedCity: "Rio de Janeiro",
      }),
    ).toBe(false);
    expect(
      shouldShowAreaGuide({
        destination: "Rio de Janeiro",
        orientedCity: "Rio de Janeiro",
        userText: "closer to nightlife",
      }),
    ).toBe(true);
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
    expect(signalsAreaGuideRefine("what about Santa Teresa?")).toBe(true);
    expect(signalsAreaGuideRefine("show me how the areas work")).toBe(true);
    expect(signalsAreaGuideRefine("4 friends")).toBe(false);
    expect(
      signalsAreaGuideRefine("Ipanema sounds right, keep it boutique"),
    ).toBe(false);
    expect(
      signalsAreaGuideRefine(
        "mostly beach and good food, maybe some nightlife",
      ),
    ).toBe(false);

    // Japan destination with orientedCity "Tokyo" must NOT repeat on unrelated turns.
    expect(
      shouldShowAreaGuide({
        destination: "Japan",
        orientedCity: "Tokyo",
        userText: "what about 9 days max, strict on dates",
      }),
    ).toBe(false);
    expect(
      shouldShowAreaGuide({
        destination: "Japan",
        orientedCity: "Tokyo",
        userText: "how about cherry blossoms and massages with my girlfriend",
      }),
    ).toBe(false);
  });

  it("refines curated Rio guide toward nightlife or Santa Teresa", () => {
    const base = curatedAreaGuide("Rio")!;
    const nightlife = refineCuratedGuide(base, "closer to the nightlife");
    expect(nightlife.overview.toLowerCase()).toMatch(/nightlife/);
    expect(nightlife.areas[0]?.name.toLowerCase()).toMatch(
      /ipanema|leblon|lapa|copa/,
    );
    const santa = refineCuratedGuide(base, "what about Santa Teresa?");
    expect(santa.areas[0]?.name.toLowerCase()).toMatch(/santa teresa/);
  });

  it("builds a server-side static map proxy URL without tokens", () => {
    const guide = curatedAreaGuide("Lisbon")!;
    const url = buildStaticMapProxyUrl(guide);
    expect(url).toMatch(/^\/api\/maps\/static\?/);
    expect(url).not.toMatch(/access_token|MAPBOX|pk\./i);
    expect(url).toMatch(/auto=1/);
    expect(url).toMatch(/padding=48/);
    expect(placePhotoProxyUrl("places/abc/photos/xyz")).toMatch(
      /^\/api\/maps\/place-photo\?/,
    );
    expect(placePhotoProxyUrl("places/abc/photos/xyz")).not.toMatch(
      /GOOGLE|AIza/i,
    );
  });

  it("decodes HTML entities and does not mid-slice vibe blurbs", () => {
    const parsed = parseAreaGuide({
      city: "Medellín",
      overview: "Day trip to Guatap&#233; for the rock.",
      areas: [
        {
          name: "Laureles",
          lat: 6.245,
          lng: -75.594,
          vibe: "Iconic beach culture with a lively atmosphere and plenty of cafes nearby",
          bestFor: "Quiet crew base with walkable nights",
          stayStyle: "Apartment stays",
          photoQuery: "Laureles Medellin",
        },
        {
          name: "Provenza",
          lat: 6.209,
          lng: -75.567,
          vibe: "Nightlife & restaurants",
          bestFor: "Social evenings",
          stayStyle: "Boutique hotels",
          photoQuery: "Provenza Medellin",
        },
        {
          name: "El Poblado",
          lat: 6.208,
          lng: -75.566,
          vibe: "Hotels parks & easy access",
          bestFor: "First-timer convenience",
          stayStyle: "Upscale hotels",
          photoQuery: "El Poblado Medellin",
        },
      ],
    });
    expect(parsed?.overview).toContain("Guatapé");
    expect(parsed?.overview).not.toContain("&#233;");
    expect(parsed?.areas[0]?.vibe).toMatch(/plenty of cafes nearby/);
  });
});
