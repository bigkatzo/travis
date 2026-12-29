import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  exploreItemsToLivePayload,
  recommendationsToExploreItems,
  type TripPlanSnapshot,
} from "./explore-persist";
import {
  normalizeExploreItemsBody,
  shareCodesCollide,
} from "./persist";
import type { TripQueryPlan } from "@/lib/ai/trip-planner";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";
import type { NormalizedStayOption } from "@/lib/providers/nuitee";

const {
  createTripWithCaptain,
  listTripsForActor,
  loadTripExploreBySlug,
  ensureGuestOwnerUser,
} = await import("./persist");

function samplePlan(overrides: Partial<TripQueryPlan> = {}): TripQueryPlan {
  return {
    version: 1,
    tripId: "trip_test",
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
      anchorDepart: "2027-05-25",
      anchorReturn: "2027-06-01",
      flexibilityDays: 1,
      allowShorterOrLongerStay: false,
      matrix: [
        {
          id: "d0",
          depart: "2027-05-25",
          return: "2027-06-01",
          offsetDays: 0,
          nights: 7,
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
      refundablePreference: "prefer",
    },
    activities: {
      interests: [],
      userRecommendations: [],
      lockedAnchors: [],
      wishList: [],
      enabled: true,
    },
    budget: { ceiling: null, scope: "per_person", includes: ["flights", "stays"] },
    vibe: [],
    providers: {
      flights: ["duffel"],
      stays: ["nuitee"],
      activities: ["nuitee_experiences"],
    },
    ...overrides,
  };
}

function sampleFlight(id: string, amount: string): NormalizedFlightOffer {
  return {
    id,
    totalAmount: amount,
    totalCurrency: "USD",
    taxAmount: null,
    baseAmount: null,
    cabinClass: "economy",
    cabinClassMarketingName: null,
    airline: {
      iataCode: "UX",
      name: "Air Europa",
      logoLockupUrl: null,
      logoSymbolUrl: null,
    },
    duration: "PT5H25M",
    stops: 0,
    slices: [
      {
        id: "s1",
        origin: "TLV",
        destination: "MAD",
        duration: "PT5H25M",
        stops: 0,
        fareBrandName: null,
        segments: [
          {
            id: "seg1",
            origin: "TLV",
            destination: "MAD",
            departingAt: "2027-05-25T08:05:00",
            arrivingAt: "2027-05-25T12:30:00",
            duration: "PT5H25M",
            marketingCarrier: "UX",
            operatingCarrier: "UX",
            flightNumber: "1302",
            aircraft: null,
            cabinClass: "economy",
            cabinClassMarketingName: null,
          },
        ],
      },
      {
        id: "s2",
        origin: "MAD",
        destination: "TLV",
        duration: "PT4H50M",
        stops: 0,
        fareBrandName: null,
        segments: [
          {
            id: "seg2",
            origin: "MAD",
            destination: "TLV",
            departingAt: "2027-06-01T01:15:00",
            arrivingAt: "2027-06-01T07:05:00",
            duration: "PT4H50M",
            marketingCarrier: "UX",
            operatingCarrier: "UX",
            flightNumber: "1301",
            aircraft: null,
            cabinClass: "economy",
            cabinClassMarketingName: null,
          },
        ],
      },
    ],
    baggage: { checkedBags: 0, carryOnBags: 1, summary: null },
    conditions: {
      refundBeforeDeparture: {
        allowed: true,
        penaltyAmount: "0",
        penaltyCurrency: "USD",
      },
      changeBeforeDeparture: null,
    },
    paymentRequirements: null,
    expiresAt: null,
    rawPassengerIds: [],
    isTestInventory: false,
  };
}

function sampleStay(hotelId: string, amount: number): NormalizedStayOption {
  return {
    hotelId,
    name: "Chamberí Flat",
    address: "Madrid",
    city: "Madrid",
    country: "ES",
    starRating: 4,
    rating: 8.5,
    latitude: 40.4,
    longitude: -3.7,
    mainPhoto: null,
    rates: [
      {
        offerId: `offer-${hotelId}`,
        name: "Standard",
        boardName: null,
        boardType: null,
        totalAmount: amount,
        currency: "USD",
        cancellationPolicies: {
          refundableTag: "RFN",
          cancelTime: "2027-05-20T00:00:00Z",
          amount: 0,
          currency: "USD",
          timezone: "GMT",
          infos: [],
        },
      },
    ],
    refundableDelta: 0,
    currency: "USD",
  };
}

describe("normalizeExploreItemsBody", () => {
  it("keeps valid rows and drops junk", () => {
    const items = normalizeExploreItemsBody([
      { category: "flight", title: "UX TLV-MAD", priceMinor: 27900, currency: "USD" },
      { category: "nope", title: "bad" },
      { category: "stay", title: "  " },
      null,
      {
        category: "stay",
        title: "Hotel",
        metadata: { buckets: ["cheapest"] },
      },
    ]);
    expect(items).toHaveLength(2);
    expect(items[0]?.category).toBe("flight");
    expect(items[1]?.metadata).toEqual({ buckets: ["cheapest"] });
  });
});

describe("recommendationsToExploreItems", () => {
  it("dedupes ranked buckets into explore items with UI shapes", () => {
    const flight = sampleFlight("flt-1", "558");
    const stay = sampleStay("hot-1", 1200);
    const snapshot: TripPlanSnapshot = {
      plan: samplePlan(),
      recommendations: {
        flights: {
          best_overall: [flight],
          cheapest: [flight],
          fastest_nonstop: [flight],
          best_refundable_value: [flight],
        },
        stays: {
          best_overall: [stay],
          cheapest: [stay],
          best_refundable_value: [stay],
        },
        places: [],
        friendPicks: [],
        diningHandoffs: [],
        perPerson: {
          cheapestFlight: 279,
          cheapestStay: 600,
          tripEstimate: 879,
        },
      },
      dateMatrix: [],
      advocacyHighlights: [],
    };

    const items = recommendationsToExploreItems(snapshot);
    expect(items).toHaveLength(2);
    const flt = items.find((i) => i.category === "flight")!;
    const st = items.find((i) => i.category === "stay")!;
    expect(flt.externalId).toBe("flt-1");
    expect(flt.metadata.buckets).toEqual(
      expect.arrayContaining([
        "best_overall",
        "cheapest",
        "fastest_nonstop",
        "best_refundable_value",
      ]),
    );
    expect((flt.metadata.ui as { rankBadges: string[] }).rankBadges).toContain(
      "Best",
    );
    expect((flt.metadata.ui as { rankBadges: string[] }).rankBadges).toContain(
      "Free Cancel",
    );
    expect(st.externalId).toBe("hot-1");
    expect((st.metadata.ui as { freeCancel: boolean }).freeCancel).toBe(true);
  });

  it("persists curated places and friend picks as activity/food explore items", () => {
    const snapshot: TripPlanSnapshot = {
      plan: samplePlan(),
      recommendations: {
        flights: {
          best_overall: [],
          cheapest: [],
          fastest_nonstop: [],
          best_refundable_value: [],
        },
        stays: {
          best_overall: [],
          cheapest: [],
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
            source: "google_places",
            discoveryTier: "iconic",
          },
          {
            placeId: "place-tapas",
            name: "Casa Lucio",
            address: "Madrid",
            lat: 40.41,
            lng: -3.71,
            rating: 4.6,
            types: ["restaurant", "food"],
            source: "google_places",
            discoveryTier: "insider",
          },
        ],
        friendPicks: [
          {
            placeId: "friend-bar",
            name: "Del Diego",
            address: "Madrid",
            lat: 40.42,
            lng: -3.7,
            rating: 4.5,
            types: ["bar"],
            source: "friend_rec",
            discoveryTier: "friend_pick",
            editorialCue: "friend pick: Del Diego",
          },
        ],
        diningHandoffs: [],
        perPerson: {
          cheapestFlight: null,
          cheapestStay: null,
          tripEstimate: null,
        },
      },
      dateMatrix: [],
      advocacyHighlights: [],
    };

    const items = recommendationsToExploreItems(snapshot);
    expect(items).toHaveLength(3);
    expect(items.find((i) => i.title === "Prado Museum")?.category).toBe(
      "activity",
    );
    expect(items.find((i) => i.title === "Casa Lucio")?.category).toBe("food");
    expect(items.find((i) => i.title === "Del Diego")?.category).toBe("food");
    expect(
      (items.find((i) => i.title === "Del Diego")?.metadata.ui as { friendPick?: boolean })
        .friendPick,
    ).toBe(true);
  });
});

describe("exploreItemsToLivePayload", () => {
  it("rebuilds flights/stays and bucket id lists for Explore", () => {
    const flight = sampleFlight("flt-9", "400");
    const items = recommendationsToExploreItems({
      plan: samplePlan(),
      recommendations: {
        flights: {
          best_overall: [flight],
          cheapest: [],
          fastest_nonstop: [],
          best_refundable_value: [],
        },
        stays: {
          best_overall: [],
          cheapest: [],
          best_refundable_value: [],
        },
        places: [],
        friendPicks: [],
        diningHandoffs: [],
        perPerson: {
          cheapestFlight: 200,
          cheapestStay: null,
          tripEstimate: null,
        },
      },
      dateMatrix: [
        {
          datePairId: "d0",
          depart: "2027-05-25",
          return: "2027-06-01",
          isAnchor: true,
          flightTotal: 400,
          stayTotal: null,
          tripTotal: null,
          savingsVsAnchor: null,
          savingsPerPerson: null,
          complete: false,
        },
      ],
      advocacyHighlights: [],
    });

    const payload = exploreItemsToLivePayload({
      trip: {
        id: "uuid",
        slug: "mad-abc12345",
        title: "Madrid",
        destination: "Madrid",
        startDate: "2027-05-25",
        endDate: "2027-06-01",
        currency: "USD",
        status: "planning",
        metadata: {
          dateMatrix: [
            {
              datePairId: "d0",
              depart: "2027-05-25",
              return: "2027-06-01",
              isAnchor: true,
              flightTotal: 400,
              stayTotal: null,
              tripTotal: null,
              savingsVsAnchor: null,
              savingsPerPerson: null,
              complete: false,
            },
          ],
          advocacyHighlights: [],
        },
      },
      members: [
        {
          id: "m1",
          displayName: "You",
          role: "captain",
          avatarUrl: null,
          userId: "g1",
        },
      ],
      exploreItems: items.map((item, i) => ({
        id: `ei-${i}`,
        category: item.category,
        provider: item.provider ?? null,
        externalId: item.externalId ?? null,
        title: item.title,
        priceMinor: item.priceMinor ?? null,
        currency: item.currency ?? null,
        cancellationPolicy: item.cancellationPolicy ?? null,
        location: item.location ?? null,
        metadata: item.metadata,
      })),
    });

    expect(payload.flights).toHaveLength(1);
    expect(payload.buckets.flights.best_overall).toEqual(["flt-9"]);
    expect(payload.dateMatrix[0]?.datePairId).toBe("d0");
    expect(payload.members[0]?.role).toBe("captain");
  });
});

describe("shareCodesCollide", () => {
  it("matches canonical share codes ignoring case and hyphens", () => {
    expect(shareCodesCollide("mad-9k4x7p2q", "MAD9K4X7P2Q")).toBe(true);
    expect(shareCodesCollide("mad-9k4x7p2q", "trp-abcdef12")).toBe(false);
  });
});

describe("createTripWithCaptain persistence", () => {
  const insertTrip = vi.fn();
  const insertMember = vi.fn();
  const insertExplore = vi.fn();
  const insertUser = vi.fn();
  const selectUser = vi.fn();
  const selectSlugs = vi.fn();
  const selectSlugHit = vi.fn();

  const tx = {
    select: vi.fn((cols?: unknown) => {
      if (cols && typeof cols === "object" && "slug" in (cols as object)) {
        return {
          from: () => ({
            limit: async () => selectSlugs(),
          }),
        };
      }
      if (cols && typeof cols === "object" && "id" in (cols as object)) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => selectSlugHit(),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => ({
            limit: async () => selectUser(),
          }),
        }),
      };
    }),
    insert: vi.fn((table: { [key: string]: unknown }) => {
      const name = String(
        (table as { [symbol: symbol]: { name?: string } })[
          Object.getOwnPropertySymbols(table)[0] || Symbol()
        ]?.name || "",
      );
      // Fall back on call order: user (optional) → trips → members → explore
      return {
        values: (vals: unknown) => ({
          returning: async () => {
            if (Array.isArray(vals)) {
              insertExplore(vals);
              return vals.map((v, i) => ({
                id: `ei-${i}`,
                tripId: "trip-1",
                ...(v as object),
              }));
            }
            const row = vals as Record<string, unknown>;
            if (row.email) {
              insertUser(row);
              return [{ ...row, createdAt: new Date(), updatedAt: new Date() }];
            }
            if (row.slug) {
              insertTrip(row);
              return [
                {
                  id: "trip-1",
                  createdAt: new Date(),
                  updatedAt: new Date(),
                  ...row,
                },
              ];
            }
            if (row.role === "captain") {
              insertMember(row);
              return [
                {
                  id: "member-1",
                  createdAt: new Date(),
                  updatedAt: new Date(),
                  ...row,
                },
              ];
            }
            insertUser(row);
            return [{ ...row, createdAt: new Date(), updatedAt: new Date() }];
          },
        }),
      };
    }),
    update: vi.fn(() => ({
      set: () => ({
        where: () => ({
          returning: async () => [],
        }),
      }),
    })),
  };

  const db = {
    transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    selectUser.mockResolvedValue([]);
    selectSlugs.mockResolvedValue([]);
    selectSlugHit.mockResolvedValue([]);
  });

  it("creates trip + captain for a guest and persists explore items", async () => {
    const flight = sampleFlight("flt-live", "300");
    const result = await createTripWithCaptain(
      db as never,
      { kind: "guest", guestId: "33333333-3333-3333-3333-333333333333", displayName: "Noy" },
      {
        title: "Madrid weekend",
        destination: "Madrid",
        planSnapshot: {
          plan: samplePlan(),
          recommendations: {
            flights: {
              best_overall: [flight],
              cheapest: [flight],
              fastest_nonstop: [],
              best_refundable_value: [],
            },
            stays: {
              best_overall: [],
              cheapest: [],
              best_refundable_value: [],
            },
            places: [],
            friendPicks: [],
            diningHandoffs: [],
            perPerson: {
              cheapestFlight: 150,
              cheapestStay: null,
              tripEstimate: null,
            },
          },
          dateMatrix: [],
          advocacyHighlights: [],
        },
      },
    );

    expect(insertUser).toHaveBeenCalled();
    expect(insertTrip).toHaveBeenCalled();
    expect(insertMember).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "captain",
        displayName: "Noy",
        userId: "33333333-3333-3333-3333-333333333333",
      }),
    );
    expect(insertExplore).toHaveBeenCalled();
    expect(result.trip.slug).toMatch(
      /^[a-z]{3}-[23456789abcdefghjkmnpqrstuvwxyz]{8}$/,
    );
    expect(result.member.role).toBe("captain");
    expect(result.exploreItems.length).toBeGreaterThan(0);
  });

  it("creates trip for a signed-in user without minting a guest user", async () => {
    await createTripWithCaptain(
      db as never,
      { kind: "user", userId: "user_abc", displayName: "Arik" },
      { title: "Ski trip", destination: "Chamonix" },
    );
    expect(insertUser).not.toHaveBeenCalled();
    expect(insertMember).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "captain",
        userId: "user_abc",
      }),
    );
  });
});

// Keep unused imports referenced for type-only clarity in IDE.
void ensureGuestOwnerUser;
void listTripsForActor;
void loadTripExploreBySlug;
