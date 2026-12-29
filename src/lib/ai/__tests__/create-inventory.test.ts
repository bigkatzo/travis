import { describe, expect, it } from "vitest";
import {
  buildTripBrief,
  createEmptyTripProfile,
  mergeTripProfile,
  tripBriefToSearchMessage,
} from "@/lib/ai/trip-profile";
import {
  coerceFlexibleOriginDraft,
  heuristicDraftFromMessage,
  isUnresolvedOriginRaw,
} from "@/lib/ai/trip-planner";
import {
  exploreItemsToLivePayload,
  exploreSectionPresence,
  recommendationsToExploreItems,
  type TripPlanSnapshot,
} from "@/lib/trips/explore-persist";
import { buildActivitySearchQueries } from "@/lib/ai/search-orchestrator";
import type { TripQueryPlan } from "@/lib/ai/trip-planner";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";
import type { NormalizedStayOption } from "@/lib/providers/nuitee";

function samplePlan(): TripQueryPlan {
  return {
    version: 1,
    tripId: "trip_inventory",
    revision: 0,
    locale: "en",
    currency: "USD",
    origin: {
      raw: "Tel Aviv",
      label: "Tel Aviv",
      countryCode: "IL",
      duffel: { iataCode: "TLV", type: "city", airportCodes: ["TLV"] },
      nuitee: null,
      confidence: 1,
      alternatives: [],
    },
    destination: {
      raw: "Madrid",
      label: "Madrid",
      countryCode: "ES",
      duffel: { iataCode: "MAD", type: "city", airportCodes: ["MAD"] },
      nuitee: null,
      confidence: 1,
      alternatives: [],
    },
    dates: {
      anchorDepart: "2027-05-26",
      anchorReturn: "2027-05-31",
      flexibilityDays: 0,
      allowShorterOrLongerStay: false,
      matrix: [
        {
          id: "d0",
          depart: "2027-05-26",
          return: "2027-05-31",
          offsetDays: 0,
          nights: 5,
          isAnchor: true,
        },
      ],
    },
    party: {
      travelers: 2,
      adults: 2,
      childrenAges: [],
      couples: 1,
      solos: 0,
      shared: 0,
      rooms: [{ adults: 2, children: [], label: "couple" }],
    },
    stays: {
      neighborhoods: [],
      anchors: [],
      boundingBox: null,
      radiusMeters: 5000,
      minStars: null,
      minGuestRating: null,
      refundablePreference: "prefer",
      boardPreference: null,
    },
    flights: {
      cabinClass: "economy",
      maxConnections: null,
      checkedBagRequired: false,
      refundablePreference: "any",
    },
    activities: {
      interests: [],
      userRecommendations: [],
      lockedAnchors: [],
      wishList: [],
      enabled: true,
    },
    budget: {
      ceiling: null,
      scope: "per_person",
      includes: ["flights", "stays"],
    },
    vibe: [],
    providers: {
      flights: ["duffel"],
      stays: ["nuitee"],
      activities: ["nuitee_experiences"],
    },
  };
}

describe("new trip inventory: stays, activities, flights", () => {
  it("keeps multi-word destinations when origin is flexible so stays can resolve", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Rio de Janeiro",
      destinations: ["Rio de Janeiro"],
      originFlexible: true,
      dates: { start: "2027-02-10", end: "2027-02-15", nights: 5 },
      attendees: { travelerCount: 7, childrenAges: [] },
    });
    const message = tripBriefToSearchMessage(buildTripBrief(profile));
    expect(message).toMatch(/trip to Rio de Janeiro/i);
    expect(message).toMatch(/flights flexible/i);
    expect(message).not.toMatch(/Origin TBD to/i);

    const draft = heuristicDraftFromMessage(message);
    expect(draft.destinationRaw).toBe("Rio de Janeiro");
    expect(draft.originRaw).toMatch(/flexible/i);
    expect(draft.anchorDepart).toBe("2027-02-10");
    expect(draft.anchorReturn).toBe("2027-02-15");
  });

  it("does not geocode LLM placeholder origins like Unknown on flexible-flight trips", () => {
    expect(isUnresolvedOriginRaw("Unknown")).toBe(true);
    expect(isUnresolvedOriginRaw("Flexible")).toBe(true);
    expect(isUnresolvedOriginRaw("Tel Aviv")).toBe(false);
    const coerced = coerceFlexibleOriginDraft(
      { originRaw: "Unknown", destinationRaw: "Rio de Janeiro" },
      "trip to Rio de Janeiro, flights flexible, 2027-02-10 to 2027-02-15",
    );
    expect(coerced.originRaw).toBe("Flexible");
  });

  it("maps search stays, flights, dining, and attractions into Explore", () => {
    const flight = {
      id: "flt-mad",
      totalAmount: "420",
      totalCurrency: "USD",
      airline: { iataCode: "UX", name: "Air Europa" },
      conditions: { refundBeforeDeparture: { allowed: true } },
      slices: [],
      baggage: {},
    } as unknown as NormalizedFlightOffer;
    const stay = {
      hotelId: "hot-mad",
      name: "Hotel Puerta America",
      city: "Madrid",
      rates: [{ totalAmount: 900, cancellationPolicies: { refundableTag: "RFN" } }],
      currency: "USD",
    } as unknown as NormalizedStayOption;

    const snapshot: TripPlanSnapshot = {
      plan: samplePlan(),
      recommendations: {
        flights: {
          best_overall: [flight],
          cheapest: [flight],
          fastest_nonstop: [],
          best_refundable_value: [],
        },
        stays: {
          best_overall: [stay],
          cheapest: [stay],
          best_refundable_value: [],
        },
        places: [
          {
            placeId: "place-museum",
            name: "Prado Museum",
            address: "Madrid",
            lat: 40.41,
            lng: -3.69,
            rating: 4.8,
            types: ["museum", "tourist_attraction"],
            source: "editorial",
            discoveryTier: "iconic",
            editorialCue: "Guia Repsol day culture",
            bookingUrl: "https://www.google.com/maps/search/?api=1&query=Prado",
            bookingChannel: "official_site",
          },
          {
            placeId: "place-tapas",
            name: "Casa Lucio",
            address: "Madrid",
            lat: 40.41,
            lng: -3.71,
            rating: 4.6,
            types: ["restaurant", "food"],
            source: "editorial",
            discoveryTier: "insider",
            editorialCue: "Eater",
            sourceUrl: "https://www.eater.com/maps/best-madrid-restaurants-38",
            curatedFromBrowse: true,
            bookingUrl: "https://www.opentable.com/",
            bookingChannel: "opentable",
          },
        ],
        friendPicks: [],
        diningHandoffs: [],
        perPerson: {
          cheapestFlight: 210,
          cheapestStay: 450,
          tripEstimate: 660,
        },
      },
      dateMatrix: [],
      advocacyHighlights: [],
    };

    const items = recommendationsToExploreItems(snapshot);
    expect(items.some((i) => i.category === "flight")).toBe(true);
    expect(items.some((i) => i.category === "stay")).toBe(true);
    expect(items.find((i) => i.title === "Prado Museum")?.category).toBe(
      "activity",
    );
    expect(items.find((i) => i.title === "Casa Lucio")?.category).toBe("food");

    const payload = exploreItemsToLivePayload({
      trip: {
        id: "trip-1",
        slug: "mad-test",
        title: "Madrid",
        destination: "Madrid",
        startDate: "2027-05-26",
        endDate: "2027-05-31",
        currency: "USD",
        status: "planning",
        metadata: {},
      },
      members: [],
      exploreItems: items.map((item, i) => ({
        id: `item-${i}`,
        category: item.category,
        provider: item.provider ?? null,
        title: item.title,
        externalId: item.externalId || null,
        priceMinor: item.priceMinor ?? null,
        currency: item.currency || "USD",
        cancellationPolicy: item.cancellationPolicy || null,
        location: item.location || null,
        metadata: item.metadata,
      })),
    });
    expect(payload.stays.length).toBeGreaterThan(0);
    expect(payload.flights.length).toBeGreaterThan(0);
    expect(
      payload.exploreItems.some((i) => i.category === "activity"),
    ).toBe(true);
    expect(payload.exploreItems.some((i) => i.category === "food")).toBe(true);

    const food = items.find((i) => i.title === "Casa Lucio");
    const foodUi = (food?.metadata as { ui?: Record<string, unknown> })?.ui;
    expect(foodUi?.discoveryTier).toBe("insider");
    expect(foodUi?.editorialCue).toMatch(/Eater/i);
    expect(foodUi?.curatedFromBrowse).toBe(true);
    expect(foodUi?.sourceUrl).toMatch(/eater\.com/);
    expect(foodUi?.fromGuide).toBe(true);
    expect(foodUi?.bookingUrl).toBeTruthy();

    const presence = exploreSectionPresence({
      stays: payload.stays.length,
      flights: payload.flights.length,
      food: payload.exploreItems.filter((i) => i.category === "food").length,
      activities: payload.exploreItems.filter((i) => i.category === "activity")
        .length,
    });
    expect(presence.stays).toBe("ready");
    expect(presence.food).toBe("ready");
    expect(presence.activities).toBe("ready");
  });

  it("marks empty Explore sections as explicit Travis empty-CTA state", () => {
    const empty = exploreSectionPresence({
      stays: 0,
      food: 0,
      activities: 0,
      flights: 0,
    });
    expect(empty).toEqual({
      stays: "empty_cta",
      food: "empty_cta",
      activities: "empty_cta",
      flights: "empty_cta",
    });
  });

  it("builds activity Places queries from curation/archetype, not generic top attractions", () => {
    const plan = samplePlan();
    plan.vibe = ["wedding", "friends"];
    plan.activities.wishList = [
      { title: "flamenco show", status: "open" },
    ];
    const queries = buildActivitySearchQueries(plan);
    expect(queries.length).toBeGreaterThan(0);
    expect(
      queries.every(
        (q) => !/top attractions museums things to do/i.test(q.q),
      ),
    ).toBe(true);
    expect(queries.some((q) => /flamenco|experience|neighborhood|day/i.test(q.q))).toBe(
      true,
    );
  });
});
