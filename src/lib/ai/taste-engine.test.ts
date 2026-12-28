import { describe, expect, it } from "vitest";
import {
  buildCuratedPickHandoff,
  getCurationSourcesForTrip,
  getDiningBookingLinks,
  inferCountryCode,
} from "@/lib/ai/curation-sources";
import {
  ARCHETYPE_PLAYBOOKS,
  buildCuratedPlaceQueries,
  buildSourceAwarePlaceQueries,
  buildTasteEnginePromptBlock,
  buildTasteSlice,
  detectDietaryProfiles,
  detectTripArchetype,
  restaurantMatchingGuidance,
  violatesArchetypeAntiPatterns,
} from "@/lib/ai/taste-engine";
import {
  ensureFutureDateRange,
  resolveFuzzyMonthRange,
  sanitizePartyAssumptions,
} from "@/lib/ai/trip-planner";
import {
  buildTripBrief,
  createEmptyTripProfile,
  extractUserRecommendations,
  mergeTripProfile,
} from "@/lib/ai/trip-profile";
import {
  extractProfilePatchFromText,
  sanitizeCouplesFromPatch,
} from "@/lib/ai/intake-chat";
import { assertPromptHygiene, buildIntakeChatSystemPrompt } from "@/lib/ai/prompts";
import {
  collectUserRecommendationsFromPlan,
  tagFriendRecommendationPin,
} from "@/lib/ai/search-orchestrator";
import type { TripQueryPlan } from "@/lib/ai/schemas";

describe("trip archetype detection", () => {
  it("detects bachelor, honeymoon, friends, ski, solo, couples", () => {
    expect(detectTripArchetype({ text: "bachelor party in Tulum" })).toBe(
      "bachelor_bachelorette",
    );
    expect(detectTripArchetype({ text: "honeymoon in Paris" })).toBe(
      "honeymoon_romance",
    );
    expect(detectTripArchetype({ text: "Tulum with the friends" })).toBe(
      "friends_weekend",
    );
    expect(detectTripArchetype({ text: "ski trip to Aspen" })).toBe("ski");
    expect(detectTripArchetype({ text: "solo reset in Lisbon" })).toBe("solo");
    expect(detectTripArchetype({ text: "3 couples traveling together" })).toBe(
      "friends_couples",
    );
  });

  it("encodes anti-patterns per archetype", () => {
    expect(
      violatesArchetypeAntiPatterns(
        "friends_weekend",
        "candlelight romantic dinner for two",
      ),
    ).toBe(true);
    expect(
      violatesArchetypeAntiPatterns(
        "honeymoon_romance",
        "party hostel pub crawl",
      ),
    ).toBe(true);
    expect(
      ARCHETYPE_PLAYBOOKS.friends_weekend.antiPatterns.some((a) =>
        /couples/i.test(a),
      ),
    ).toBe(true);
  });
});

describe("dietary and mixed-group intelligence", () => {
  it("flags mixed vegan + meat group for Argentina", () => {
    const hit = detectDietaryProfiles(
      "Buenos Aires with a mixed group, two vegans and meat lovers",
    );
    expect(hit.mixedGroup).toBe(true);
    expect(hit.diets).toEqual(expect.arrayContaining(["vegan", "mixed_group"]));
    const guidance = restaurantMatchingGuidance({
      destination: "Buenos Aires",
      diets: hit.diets,
      mixedGroup: true,
    });
    expect(guidance.toLowerCase()).toMatch(/mixed/);
    expect(guidance.toLowerCase()).not.toMatch(/\u2014/);
  });
});

describe("curation source library", () => {
  it("pulls Mexico sources for Tulum and Mexico City", () => {
    const tulum = getCurationSourcesForTrip({
      destination: "Tulum",
      archetype: "friends_weekend",
    });
    const ids = tulum.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["michelin"]));
    expect(ids.some((id) => id === "guia_del_taco" || id === "local_mx")).toBe(
      true,
    );
    expect(inferCountryCode({ destination: "Mexico City" })).toBe("MX");

    const cdmx = getCurationSourcesForTrip({
      destination: "Mexico City",
      archetype: "food_culture",
    });
    const cdmxIds = cdmx.map((s) => s.id);
    expect(cdmxIds).toEqual(
      expect.arrayContaining(["guia_mexico_gastronomico", "michelin"]),
    );
    expect(
      cdmxIds.some((id) =>
        ["guia_del_taco", "local_mx", "chilango", "marco_beteta"].includes(id),
      ),
    ).toBe(true);
  });

  it("pulls Spain sources for Madrid", () => {
    const madrid = getCurationSourcesForTrip({
      destination: "Madrid",
      archetype: "food_culture",
    });
    const ids = madrid.map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining(["michelin", "guia_repsol", "macarfi"]),
    );
  });

  it("pulls Argentina locals + HappyCow for vegan/mixed BA", () => {
    const ba = getCurationSourcesForTrip({
      destination: "Buenos Aires",
      dietary: ["vegan", "mixed_group"],
      archetype: "food_culture",
    });
    const ids = ba.map((s) => s.id);
    expect(ids).toContain("happycow");
    expect(
      ids.some((id) =>
        ["pickup_the_fork", "fondo_de_olla", "guia_oleo"].includes(id),
      ),
    ).toBe(true);
  });

  it("falls back to global authorities when destination is unknown", () => {
    const global = getCurationSourcesForTrip({
      destination: "somewhere warm",
      archetype: "friends_weekend",
    });
    expect(global.some((s) => s.scope === "global")).toBe(true);
    expect(global.map((s) => s.id)).toEqual(
      expect.arrayContaining(["michelin", "eater"]),
    );
  });

  it("builds source-aware place queries without generic best restaurants", () => {
    const queries = buildSourceAwarePlaceQueries({
      destination: "Mexico City",
      archetype: "food_culture",
      diets: ["mixed_group"],
      mixedGroup: true,
    });
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.some((q) => /Michelin|Guia|taco|Local/i.test(q.q))).toBe(
      true,
    );
    expect(queries.every((q) => !/best restaurants in/i.test(q.q))).toBe(true);
    expect(queries.some((q) => q.tag === "iconic")).toBe(true);
    expect(queries.some((q) => q.tag === "insider")).toBe(true);
  });
});

describe("future-year date guard", () => {
  it("resolves mid February on Dec 28 2026 to 2027-02-*", () => {
    const today = "2026-12-28";
    const fuzzy = resolveFuzzyMonthRange("mid February for 4 nights", {
      today,
      nights: 4,
    });
    expect(fuzzy).not.toBeNull();
    expect(fuzzy!.start.startsWith("2027-02")).toBe(true);
    expect(fuzzy!.start).not.toMatch(/^2026-02/);
    expect(fuzzy!.end.startsWith("2027-02")).toBe(true);

    const bumped = ensureFutureDateRange("2026-02-14", "2026-02-18", today);
    expect(bumped.bumped).toBe(true);
    expect(bumped.start).toBe("2027-02-14");
    expect(bumped.end).toBe("2027-02-18");
  });

  it("intake extract bumps yearless February into 2027", () => {
    const patch = extractProfilePatchFromText(
      "Tel Aviv to Lisbon mid February, 4 nights, 6 friends",
      createEmptyTripProfile(),
      { today: "2026-12-28" },
    );
    expect(patch.dates?.start).toMatch(/^2027-02-/);
    expect(patch.dates?.start).not.toMatch(/^2026-02-/);
  });

  it('resolves bare "in february" to February 2027 on Dec 28 2026', () => {
    const patch = extractProfilePatchFromText(
      "Going to brazil in february, 4 of the boys",
      createEmptyTripProfile(),
      { today: "2026-12-28" },
    );
    expect(patch.dates?.start).toMatch(/^2027-02-/);
    expect(patch.dates?.start).not.toMatch(/^2026-02-/);
    expect(patch.dates?.label).toMatch(/2027/);
    expect(patch.dates?.label).not.toMatch(/2026/);
  });
});

describe("never fabricate couples", () => {
  it("keeps 6 of us as friends, not 3 couples", () => {
    const patch = extractProfilePatchFromText(
      "Tulum with the friends, 6 of us",
      createEmptyTripProfile(),
    );
    expect(patch.attendees?.travelerCount).toBe(6);
    expect(patch.attendees?.couples || 0).toBe(0);
    expect(patch.archetype).toBe("friends_weekend");

    const profile = mergeTripProfile(createEmptyTripProfile(), patch);
    const brief = buildTripBrief(profile);
    expect(brief.travelersLabel.toLowerCase()).toMatch(/6 friends|6 travelers/);
    expect(brief.travelersLabel.toLowerCase()).not.toMatch(/couples/);
  });

  it("sanitizePartyAssumptions strips invented couples", () => {
    const cleaned = sanitizePartyAssumptions(
      { couples: 3, solos: 0, travelers: 6 },
      "6 of us going to Tulum",
    );
    expect(cleaned.couples).toBe(0);
    expect(cleaned.travelers).toBe(6);
  });

  it("sanitizeCouplesFromPatch keeps explicit couples", () => {
    const kept = sanitizeCouplesFromPatch(
      { attendees: { couples: 3, travelerCount: 6, childrenAges: [] } },
      "3 couples for Madrid",
    );
    expect(kept.attendees?.couples).toBe(3);
  });
});

describe("friend recommendations and dining booking handoffs", () => {
  it("extracts Compa Chava from friend-told-me language", () => {
    const places = extractUserRecommendations(
      "my friend told me to go to Compa Chava",
    );
    expect(places).toEqual(["Compa Chava"]);

    const patch = extractProfilePatchFromText(
      "Mexico City with the friends, my friend told me to go to Compa Chava",
      createEmptyTripProfile(),
    );
    expect(patch.userRecommendations).toEqual(["Compa Chava"]);
  });

  it("tags friend picks with friend_rec / friend_pick and keeps off-engine handoff", () => {
    const tagged = tagFriendRecommendationPin(
      {
        placeId: "places/compa",
        name: "Compa Chava",
        address: "CDMX",
        lat: 19.4,
        lng: -99.1,
        rating: 4.8,
        types: ["restaurant"],
        source: "google_places",
      },
      "Compa Chava",
      "Mexico City",
      "MX",
    );
    expect(tagged.source).toBe("friend_rec");
    expect(tagged.discoveryTier).toBe("friend_pick");
    expect(tagged.bookableInEngine).toBe(false);
    expect(tagged.bookingChannel).toBeTruthy();
    expect(tagged.bookingUrl).toMatch(/^https?:\/\//);
    expect(tagged.handoff?.source).toBe("friend_rec");
  });

  it("routes Mexico dining to OpenTable / SevenRooms and Spain to TheFork", () => {
    const mexico = getDiningBookingLinks("Compa Chava", "Mexico City", "MX");
    expect(mexico.map((l) => l.channel)).toEqual(
      expect.arrayContaining(["opentable", "sevenrooms", "official_site", "walk_in"]),
    );

    const tulum = getDiningBookingLinks("Beach Club X", "Tulum", "MX");
    expect(tulum.some((l) => l.channel === "sevenrooms")).toBe(true);

    const spain = getDiningBookingLinks("Barrafina", "Madrid", "ES");
    expect(spain.map((l) => l.channel)).toEqual(
      expect.arrayContaining(["thefork", "official_site", "walk_in"]),
    );
    expect(spain.some((l) => l.channel === "thefork")).toBe(true);
  });

  it("preserves off-engine handoffs when not bookable in Travis", () => {
    const handoff = buildCuratedPickHandoff({
      name: "Hidden Gem Osteria",
      city: "Rome",
      country: "IT",
      bookableInEngine: false,
      source: "editorial",
      discoveryTier: "insider",
    });
    expect(handoff.bookableInEngine).toBe(false);
    expect(handoff.bookingChannel).toBe("thefork");
    expect(handoff.bookingUrl).toMatch(/thefork/i);
    expect(handoff.mapsUrl).toMatch(/google\.com\/maps/i);
  });

  it("collects friend recs from plan activities", () => {
    const names = collectUserRecommendationsFromPlan({
      activities: {
        interests: ["friend pick: Contramar"],
        userRecommendations: ["Compa Chava"],
        enabled: true,
      },
    } as TripQueryPlan);
    expect(names).toEqual(expect.arrayContaining(["Compa Chava", "Contramar"]));
  });
});

describe("prompt hygiene for taste engine", () => {
  it("taste prompt block has zero em dashes", () => {
    const slice = buildTasteSlice({
      text: "Buenos Aires mixed group two vegans",
    });
    const block = buildTasteEnginePromptBlock(slice, {
      destination: "Buenos Aires",
    });
    expect(assertPromptHygiene(block)).toEqual([]);
    expect(block).toMatch(/Pick Up The Fork|HappyCow|Michelin/i);

    const intake = buildIntakeChatSystemPrompt({
      taste: slice,
      destination: "Madrid",
    });
    expect(assertPromptHygiene(intake)).toEqual([]);
    expect(intake).toMatch(/Guia Repsol|Macarfi|Michelin/i);
  });

  it("curated queries stay free of em dashes", () => {
    const qs = buildCuratedPlaceQueries({
      destination: "Madrid",
      archetype: "food_culture",
    });
    for (const q of qs) {
      expect(q.q).not.toContain("\u2014");
    }
  });
});
