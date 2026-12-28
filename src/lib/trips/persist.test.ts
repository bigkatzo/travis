import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/db";
import {
  exploreItemsToLivePayload,
  recommendationsToExploreItems,
  type TripPlanSnapshot,
} from "./explore-persist";
import {
  TripInputError,
  createTripWithCaptain,
  listTripsForActor,
  loadTripExploreBySlug,
  normalizeExploreItemsBody,
  parseCreateTripBody,
} from "./persist";
import type { TripQueryPlan } from "@/lib/ai/trip-planner";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";
import type { NormalizedStayOption } from "@/lib/providers/nuitee";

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
    activities: { interests: [], enabled: true },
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
          partySize: 2,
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

function snapshot(flights: NormalizedFlightOffer[], stays: NormalizedStayOption[] = []): TripPlanSnapshot {
  return {
    plan: samplePlan(),
    recommendations: {
      flights: {
        best_overall: flights,
        cheapest: [...flights].reverse(),
        fastest_nonstop: [],
        best_refundable_value: [],
      },
      stays: { best_overall: stays, cheapest: stays, best_refundable_value: [] },
      places: [],
      perPerson: { cheapestFlight: 150, cheapestStay: null, tripEstimate: null },
    },
    dateMatrix: [],
    advocacyHighlights: [],
  };
}

/** Minimal chainable Drizzle stand-in keyed by table. */
function fakeDb(rows: Map<unknown, unknown[]> = new Map()) {
  const inserts: Array<{ table: unknown; values: unknown }> = [];
  const select = () => ({
    from: (table: unknown) => {
      const result = rows.get(table) ?? [];
      const chain = {
        where: () => chain,
        orderBy: () => chain,
        limit: async () => result,
        then: (resolve: (v: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject),
      };
      return chain;
    },
  });
  const insert = (table: unknown) => ({
    values: (values: unknown) => {
      inserts.push({ table, values });
      const list = (Array.isArray(values) ? values : [values]) as Record<string, unknown>[];
      return {
        onConflictDoNothing: async () => undefined,
        returning: async () =>
          list.map((v, i) => ({ id: `row-${inserts.length}-${i}`, createdAt: new Date(), ...v })),
      };
    },
  });
  const tx = { select, insert, update: vi.fn() };
  const db = { ...tx, transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
  return { db, inserts };
}

describe("parseCreateTripBody", () => {
  it("accepts explore_items and a plan snapshot", () => {
    const input = parseCreateTripBody({
      name: "Weekend",
      currency: "eur",
      explore_items: [{ category: "stay", title: "Hotel", price_minor: 1200.4 }],
      plan: samplePlan(),
      dateMatrix: [],
    });
    expect(input.title).toBe("Weekend");
    expect(input.currency).toBe("EUR");
    expect(input.exploreItems?.[0]?.priceMinor).toBe(1200);
    expect(input.metadata?.dateMatrix).toEqual([]);
  });

  it("rejects malformed input", () => {
    expect(() => parseCreateTripBody(null)).toThrow(TripInputError);
    expect(() => parseCreateTripBody({ startDate: "2027-02-31" })).toThrow(TripInputError);
    expect(() => parseCreateTripBody({ startDate: "2027-05-02", endDate: "2027-05-01" })).toThrow(TripInputError);
    expect(() => parseCreateTripBody({ currency: "dollars" })).toThrow(TripInputError);
    expect(() => parseCreateTripBody({ recommendations: {} })).toThrow(TripInputError);
  });
});

describe("createTripWithCaptain persistence", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates trip + captain for a guest and persists explore items in one transaction", async () => {
    const { db, inserts } = fakeDb();
    const guestId = "33333333-3333-3333-3333-333333333333";
    const result = await createTripWithCaptain(
      db as never,
      { kind: "guest", guestId, displayName: "Noy" },
      { title: "Madrid weekend", destination: "Madrid", planSnapshot: snapshot([sampleFlight("flt-live", "300")]) },
    );
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(inserts.map((i) => i.table)).toEqual([schema.user, schema.trips, schema.tripMembers, schema.exploreItems]);
    expect(result.trip.slug).toMatch(/^[a-z]{3}-[23456789abcdefghjkmnpqrstuvwxyz]{8}$/);
    expect(result.trip.startDate).toBe("2027-05-25");
    expect(result.trip.metadata).not.toHaveProperty("guestOwnerId");
    expect(result.member).toMatchObject({ role: "captain", displayName: "Noy", userId: guestId, partySize: 2 });
    expect(result.exploreItems).toHaveLength(1);
  });

  it("creates trip for a signed-in user without minting a guest user", async () => {
    const { db, inserts } = fakeDb();
    const result = await createTripWithCaptain(
      db as never,
      { kind: "user", userId: "user_abc", displayName: "Arik" },
      { title: "Ski trip", destination: "Chamonix", exploreItems: [{ category: "activity", title: "Ski", metadata: {} }] },
    );
    expect(inserts.some((i) => i.table === schema.user)).toBe(false);
    expect(result.member).toMatchObject({ role: "captain", userId: "user_abc" });
    expect(result.exploreItems[0]?.title).toBe("Ski");
  });

  it("refuses to reuse a real account as a guest owner", async () => {
    const { db } = fakeDb(new Map([[schema.user, [{ id: "x", email: "real@example.com", name: "R" }]]]));
    await expect(
      createTripWithCaptain(db as never, { kind: "guest", guestId: "x", displayName: "G" }, {}),
    ).rejects.toThrow("Guest identity conflict");
  });
});

describe("trip loaders", () => {
  const tripRow = {
    id: "trip-1",
    slug: "mad-abcdefgh",
    title: "Madrid",
    destination: "Madrid",
    startDate: "2027-05-25",
    endDate: "2027-06-01",
    currency: "USD",
    status: "planning",
    ownerUserId: "guest-1",
    createdAt: new Date("2026-12-01T00:00:00Z"),
    metadata: { coverImageUrl: "/images/trips/a.jpg", intakeRawText: "private", dateMatrix: [] },
  };
  const memberRow = { id: "m1", tripId: "trip-1", userId: "guest-1", displayName: "Noy", role: "captain", avatarUrl: null, partySize: 2 };

  it("lists trips for the actor with share codes and members", async () => {
    const { db } = fakeDb(new Map<unknown, unknown[]>([[schema.trips, [tripRow]], [schema.tripMembers, [memberRow]]]));
    const trips = await listTripsForActor(db as never, { guestId: "guest-1" });
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({ shareCode: "mad-abcdefgh", role: "captain", coverImageUrl: "/images/trips/a.jpg" });
    expect(trips[0]?.members[0]?.displayName).toBe("Noy");
    expect(await listTripsForActor(db as never, {})).toEqual([]);
  });

  it("loads a trip by share code with ordered buckets and no private fields", async () => {
    const items = recommendationsToExploreItems(snapshot([sampleFlight("a", "500"), sampleFlight("b", "300")]))
      .map((item, i) => ({ id: `e${i}`, ...item }))
      .reverse();
    const { db } = fakeDb(new Map<unknown, unknown[]>([
      [schema.trips, [tripRow]],
      [schema.tripMembers, [memberRow]],
      [schema.exploreItems, items],
    ]));
    const payload = await loadTripExploreBySlug(db as never, "MADABCDEFGH", ["guest-1"]);
    expect(payload?.trip.shareCode).toBe("mad-abcdefgh");
    expect(payload?.viewerMemberId).toBe("m1");
    expect(payload?.members[0]).not.toHaveProperty("userId");
    expect(payload?.trip.metadata).not.toHaveProperty("intakeRawText");
    expect(payload?.flights.map((f) => f.id)).toEqual(["flt-a", "flt-b"]);
    expect(payload?.buckets.flights.best_overall).toEqual(["flt-a", "flt-b"]);
    expect(payload?.buckets.flights.cheapest).toEqual(["flt-b", "flt-a"]);
  });

  it("returns null for an unknown trip", async () => {
    const { db } = fakeDb();
    expect(await loadTripExploreBySlug(db as never, "zzz-abcdefgh")).toBeNull();
  });
});
