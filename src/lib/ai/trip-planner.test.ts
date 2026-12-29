import { describe, expect, it } from "vitest";
import {
  applyPlanPatch,
  buildCancellationAdvocacy,
  buildDateSavingsMatrix,
  buildRoomOccupancies,
  draftToPartialPlan,
  ensureFutureDateRange,
  expandDateMatrix,
  heuristicDraftFromMessage,
  heuristicPatchFromMessage,
  perPersonAmount,
  rankFlightOffers,
  rankStayOptions,
  resolveFuzzyMonthRange,
  sanitizePartyAssumptions,
  TripQueryDraftSchema,
  TripQueryPlanPatchSchema,
  TripQueryPlanSchema,
} from "./trip-planner";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";
import type { NormalizedStayOption } from "@/lib/providers/nuitee";

function basePlan() {
  const draft = heuristicDraftFromMessage(
    "Tel Aviv to Madrid for the wedding, 2027-05-26 to 2027-05-31, give or take a day, 3 couples and 2 friends",
  );
  const partial = draftToPartialPlan(draft, "trip_test");
  return TripQueryPlanSchema.parse({
    ...partial,
    origin: {
      raw: "Tel Aviv",
      label: "Tel Aviv-Yafo",
      countryCode: "IL",
      duffel: { iataCode: "TLV", type: "city", airportCodes: ["TLV", "SDV"] },
      nuitee: { placeId: "ChIJ...", latitude: 32.08, longitude: 34.78 },
      confidence: 0.9,
      alternatives: [],
    },
    destination: {
      raw: "Madrid",
      label: "Madrid, Spain",
      countryCode: "ES",
      duffel: { iataCode: "MAD", type: "city", airportCodes: ["MAD", "TOJ"] },
      nuitee: {
        placeId: "ChIJgTwKgJcpQg0RaSKMYcHeNsQ",
        latitude: 40.4167,
        longitude: -3.7033,
      },
      confidence: 0.9,
      alternatives: [],
    },
  });
}

describe("TripQueryDraft / TripQueryPlan validation", () => {
  it("parses a heuristic draft and builds a valid plan", () => {
    const draft = TripQueryDraftSchema.parse(
      heuristicDraftFromMessage(
        "Tel Aviv to Madrid, 2027-05-26 to 2027-05-31, give or take a day, 3 couples and 2 friends, mid budget, walkable",
      ),
    );
    expect(draft.originRaw.toLowerCase()).toContain("tel");
    expect(draft.destinationRaw.toLowerCase()).toContain("madrid");
    expect(draft.flexibilityDays).toBe(1);
    expect(draft.couples).toBe(3);
    expect(draft.solos).toBe(2);

    const plan = basePlan();
    expect(plan.version).toBe(1);
    expect(plan.dates.matrix.length).toBeGreaterThanOrEqual(1);
    expect(plan.dates.matrix.length).toBeLessThanOrEqual(5);
    expect(plan.party.rooms.length).toBe(5);
  });

  it("parses preferred area, wedding vibe, and villa stay into the draft", () => {
    const draft = heuristicDraftFromMessage(
      "7 friends from Tel Aviv to Madrid for a wedding late May 2027, 2027-05-24 to 2027-05-31, shared villa, preferred area Malasaña, locked anchors: Wedding ceremony (2027-05-30 18:30) at Castillo; wish list: flamenco show; tapas crawl, USD",
    );
    expect(draft.neighborhoods?.[0]?.toLowerCase()).toMatch(/malasa/);
    expect(draft.vibe.join(" ").toLowerCase()).toMatch(/wedding/);
    expect(draft.vibe.join(" ").toLowerCase()).toMatch(/villa/);
    expect(draft.lockedAnchors?.[0]?.title).toMatch(/Wedding/i);
    expect(draft.wishList?.some((w) => /flamenco/i.test(w.title))).toBe(true);
  });
});

describe("expandDateMatrix", () => {
  it("caps at 5 date pairs and keeps the anchor", () => {
    const matrix = expandDateMatrix({
      anchorDepart: "2027-05-26",
      anchorReturn: "2027-05-31",
      flexibilityDays: 1,
      allowShorterOrLongerStay: true,
      today: "2026-12-28",
    });
    expect(matrix.length).toBeLessThanOrEqual(5);
    expect(matrix.some((p) => p.isAnchor)).toBe(true);
    expect(matrix[0]?.depart).toBe("2027-05-26");
  });

  it("drops past departures", () => {
    const matrix = expandDateMatrix({
      anchorDepart: "2020-01-01",
      anchorReturn: "2020-01-05",
      flexibilityDays: 1,
      today: "2026-12-28",
    });
    // Falls back to the anchor pair even if past when all candidates drop.
    expect(matrix.length).toBeGreaterThanOrEqual(1);
  });
});

describe("buildRoomOccupancies", () => {
  it("splits couples and solos into rooms", () => {
    const rooms = buildRoomOccupancies({ couples: 3, solos: 2 });
    expect(rooms).toEqual([
      { adults: 2, children: [], label: "couple" },
      { adults: 2, children: [], label: "couple" },
      { adults: 2, children: [], label: "couple" },
      { adults: 1, children: [], label: "solo" },
      { adults: 1, children: [], label: "solo" },
    ]);
  });

  it("pairs solos when solosShareRooms", () => {
    const rooms = buildRoomOccupancies({
      couples: 1,
      solos: 2,
      solosShareRooms: true,
    });
    expect(rooms).toEqual([
      { adults: 2, children: [], label: "couple" },
      { adults: 2, children: [], label: "shared" },
    ]);
  });
});

describe("per-person group math", () => {
  it("divides in integer cents", () => {
    expect(perPersonAmount(100, 3)).toBe(33.33);
    expect(perPersonAmount(2749.22, 8)).toBe(343.65);
  });
});

describe("ranking buckets", () => {
  const flights: NormalizedFlightOffer[] = [
    {
      id: "off_cheap",
      totalAmount: "200.00",
      totalCurrency: "USD",
      taxAmount: null,
      baseAmount: null,
      cabinClass: "economy",
      cabinClassMarketingName: null,
      airline: {
        iataCode: "IB",
        name: "Iberia",
        logoLockupUrl: null,
        logoSymbolUrl: null,
      },
      duration: "PT8H",
      stops: 1,
      slices: [
        {
          id: "s1",
          origin: "TLV",
          destination: "MAD",
          duration: "PT8H",
          stops: 1,
          fareBrandName: "Basic",
          segments: [],
        },
      ],
      baggage: { checkedBags: 0, carryOnBags: 1, summary: "1 carry-on" },
      conditions: {
        refundBeforeDeparture: { allowed: false, penaltyAmount: null, penaltyCurrency: null },
        changeBeforeDeparture: null,
      },
      paymentRequirements: null,
      expiresAt: null,
      rawPassengerIds: [],
      isTestInventory: false,
    },
    {
      id: "off_nonstop",
      totalAmount: "350.00",
      totalCurrency: "USD",
      taxAmount: null,
      baseAmount: null,
      cabinClass: "economy",
      cabinClassMarketingName: null,
      airline: {
        iataCode: "LY",
        name: "El Al",
        logoLockupUrl: null,
        logoSymbolUrl: null,
      },
      duration: "PT5H",
      stops: 0,
      slices: [
        {
          id: "s1",
          origin: "TLV",
          destination: "MAD",
          duration: "PT5H",
          stops: 0,
          fareBrandName: "Classic",
          segments: [],
        },
      ],
      baggage: { checkedBags: 1, carryOnBags: 1, summary: "1 checked, 1 carry-on" },
      conditions: {
        refundBeforeDeparture: {
          allowed: true,
          penaltyAmount: "50.00",
          penaltyCurrency: "USD",
        },
        changeBeforeDeparture: null,
      },
      paymentRequirements: null,
      expiresAt: null,
      rawPassengerIds: [],
      isTestInventory: false,
    },
    {
      id: "off_zz",
      totalAmount: "50.00",
      totalCurrency: "USD",
      taxAmount: null,
      baseAmount: null,
      cabinClass: "economy",
      cabinClassMarketingName: null,
      airline: {
        iataCode: "ZZ",
        name: "Duffel Airways",
        logoLockupUrl: null,
        logoSymbolUrl: null,
      },
      duration: "PT5H",
      stops: 0,
      slices: [
        {
          id: "s1",
          origin: "TLV",
          destination: "MAD",
          duration: "PT5H",
          stops: 0,
          fareBrandName: "Basic",
          segments: [],
        },
      ],
      baggage: { checkedBags: 1, carryOnBags: 1, summary: "1 checked, 1 carry-on" },
      conditions: {
        refundBeforeDeparture: {
          allowed: true,
          penaltyAmount: "50.00",
          penaltyCurrency: "USD",
        },
        changeBeforeDeparture: null,
      },
      paymentRequirements: null,
      expiresAt: null,
      rawPassengerIds: [],
      isTestInventory: true,
    },
  ];

  it("builds curated flight buckets and can hide test inventory", () => {
    const ranked = rankFlightOffers(flights, { hideTestInventory: true });
    expect(ranked.cheapest[0]?.id).toBe("off_cheap");
    expect(ranked.fastest_nonstop[0]?.id).toBe("off_nonstop");
    expect(ranked.best_refundable_value[0]?.id).toBe("off_nonstop");
    expect(ranked.best_overall.every((o) => !o.isTestInventory)).toBe(true);
  });

  it("ranks stays into overall / cheapest / refundable buckets", () => {
    const stays: NormalizedStayOption[] = [
      {
        hotelId: "lp1",
        name: "A",
        address: null,
        city: "Madrid",
        country: "ES",
        starRating: 4,
        rating: 8,
        latitude: 40.4,
        longitude: -3.7,
        mainPhoto: null,
        currency: "USD",
        refundableDelta: 40,
        rates: [
          {
            offerId: "rfn",
            name: "RFN",
            boardName: null,
            boardType: "RO",
            totalAmount: 220,
            currency: "USD",
            cancellationPolicies: {
              refundableTag: "RFN",
              cancelTime: "2027-05-23 07:59:00",
              amount: 50,
              currency: "USD",
              timezone: "GMT",
              infos: [],
            },
          },
          {
            offerId: "nrfn",
            name: "NRFN",
            boardName: null,
            boardType: "RO",
            totalAmount: 180,
            currency: "USD",
            cancellationPolicies: {
              refundableTag: "NRFN",
              cancelTime: null,
              amount: null,
              currency: null,
              timezone: "GMT",
              infos: [],
            },
          },
        ],
      },
      {
        hotelId: "lp2",
        name: "B",
        address: null,
        city: "Madrid",
        country: "ES",
        starRating: 5,
        rating: 9,
        latitude: 40.4,
        longitude: -3.7,
        mainPhoto: null,
        currency: "USD",
        refundableDelta: -10,
        rates: [
          {
            offerId: "rfn2",
            name: "RFN",
            boardName: null,
            boardType: "BI",
            totalAmount: 200,
            currency: "USD",
            cancellationPolicies: {
              refundableTag: "RFN",
              cancelTime: "2027-05-24 08:00:00",
              amount: 200,
              currency: "USD",
              timezone: "GMT",
              infos: [],
            },
          },
        ],
      },
    ];

    const ranked = rankStayOptions(stays);
    expect(ranked.cheapest[0]?.hotelId).toBe("lp1");
    expect(ranked.best_refundable_value.length).toBeGreaterThan(0);
    expect(ranked.best_overall.length).toBeGreaterThan(0);
    expect(ranked.best_overall[0]?.whyThisPick).toBeTruthy();
  });

  it("demotes OTA rating vs friend pick, area fit, and real location", () => {
    const stays: NormalizedStayOption[] = [
      {
        hotelId: "ota-king",
        name: "Generic Airport Hotel",
        address: "Aeropuerto",
        city: "Madrid",
        country: "ES",
        starRating: 5,
        rating: 9.8,
        latitude: 40.49,
        longitude: -3.57,
        mainPhoto: null,
        currency: "USD",
        refundableDelta: null,
        rates: [
          {
            offerId: "nrfn",
            name: "NRFN",
            boardName: null,
            boardType: "RO",
            totalAmount: 400,
            currency: "USD",
            cancellationPolicies: {
              refundableTag: "NRFN",
              cancelTime: null,
              amount: null,
              currency: null,
              timezone: "GMT",
              infos: [],
            },
          },
        ],
      },
      {
        hotelId: "friend-villa",
        name: "Casa Malasaña Villa",
        address: "Malasaña, Madrid",
        city: "Madrid",
        country: "ES",
        starRating: 3,
        rating: 7.2,
        latitude: 40.426,
        longitude: -3.704,
        mainPhoto: null,
        currency: "USD",
        refundableDelta: -20,
        rates: [
          {
            offerId: "rfn",
            name: "RFN",
            boardName: null,
            boardType: "RO",
            totalAmount: 520,
            currency: "USD",
            cancellationPolicies: {
              refundableTag: "RFN",
              cancelTime: "2027-05-20 08:00:00",
              amount: 100,
              currency: "USD",
              timezone: "GMT",
              infos: [],
            },
          },
        ],
      },
    ];

    const ranked = rankStayOptions(stays, {
      preferredAreaLabel: "Malasaña",
      preferredNeighborhoods: ["Malasaña"],
      locationAnchors: [
        { label: "wedding venue", latitude: 40.425, longitude: -3.7 },
      ],
      tripCenter: { latitude: 40.424, longitude: -3.703 },
      userRecommendations: ["Casa Malasaña Villa"],
      archetype: "friends_weekend",
      stayStrategy:
        "Shared villa or apartment with common space, or hotel rooms near a lively neighborhood.",
      roomsNeeded: 3,
      travelers: 7,
      couples: 2,
      stayDynamic: "shared_villa",
      refundablePreference: "prefer",
    });

    expect(ranked.best_overall[0]?.hotelId).toBe("friend-villa");
    expect(ranked.best_overall[0]?.whyThisPick?.toLowerCase()).toMatch(
      /friend|malasa|villa|flex|near/i,
    );
    // High OTA rating alone must not win best_overall.
    expect(ranked.best_overall[0]?.hotelId).not.toBe("ota-king");
  });
});

describe("date savings matrix", () => {
  it("computes savings vs anchor for complete pairs", () => {
    const plan = basePlan();
    const matrix = buildDateSavingsMatrix({
      matrix: plan.dates.matrix,
      flightTotals: Object.fromEntries(
        plan.dates.matrix.map((p) => [p.id, p.isAnchor ? 400 : 300]),
      ),
      stayTotals: Object.fromEntries(
        plan.dates.matrix.map((p) => [p.id, p.isAnchor ? 800 : 700]),
      ),
      travelers: plan.party.travelers,
    });

    const anchor = matrix.find((r) => r.isAnchor)!;
    expect(anchor.tripTotal).toBe(1200);
    const cheaper = matrix.find((r) => !r.isAnchor && r.complete);
    if (cheaper) {
      expect(cheaper.savingsVsAnchor).toBe(200);
      expect(cheaper.savingsPerPerson).toBe(
        perPersonAmount(200, plan.party.travelers),
      );
    }
  });
});

describe("cancellation advocacy delta", () => {
  it("builds per-person messages for RFN vs NRFN", () => {
    const stays: NormalizedStayOption[] = [
      {
        hotelId: "lp1",
        name: "Letoh Letoh",
        address: null,
        city: "Madrid",
        country: "ES",
        starRating: 3,
        rating: 8,
        latitude: null,
        longitude: null,
        mainPhoto: null,
        currency: "USD",
        refundableDelta: 96.79,
        rates: [
          {
            offerId: "rfn",
            name: "Double",
            boardName: null,
            boardType: "RO",
            totalAmount: 967.93,
            currency: "USD",
            cancellationPolicies: {
              refundableTag: "RFN",
              cancelTime: "2027-05-23 07:59:00",
              amount: 189.39,
              currency: "USD",
              timezone: "GMT",
              infos: [],
            },
          },
          {
            offerId: "nrfn",
            name: "Double",
            boardName: null,
            boardType: "RO",
            totalAmount: 871.14,
            currency: "USD",
            cancellationPolicies: {
              refundableTag: "NRFN",
              cancelTime: null,
              amount: null,
              currency: null,
              timezone: "GMT",
              infos: [],
            },
          },
        ],
      },
    ];

    const highlights = buildCancellationAdvocacy(stays, 8);
    expect(highlights).toHaveLength(1);
    expect(highlights[0]?.delta).toBe(96.79);
    expect(highlights[0]?.deltaPerPerson).toBe(perPersonAmount(96.79, 8));
    expect(highlights[0]?.recommendRefundable).toBe(false);
    expect(highlights[0]?.message).toContain("Free cancellation");
  });
});

describe("TripQueryPlanPatch", () => {
  it("validates and applies a party patch", () => {
    const plan = basePlan();
    const patch = TripQueryPlanPatchSchema.parse(
      heuristicPatchFromMessage("make it 4 couples", plan),
    );
    expect(patch.baseRevision).toBe(plan.revision);
    expect(patch.changes.party?.couples).toBe(4);

    const next = applyPlanPatch(plan, patch);
    expect(next.revision).toBe(plan.revision + 1);
    expect(next.party.couples).toBe(4);
    expect(next.party.rooms.filter((r) => r.label === "couple")).toHaveLength(4);
  });

  it("rejects stale baseRevision", () => {
    const plan = basePlan();
    const patch = heuristicPatchFromMessage("only refundable", plan);
    expect(() =>
      applyPlanPatch(plan, { ...patch, baseRevision: plan.revision + 5 }),
    ).toThrow(/baseRevision/);
  });
});

describe("future date guard and couples sanitization", () => {
  it("bumps past February ranges into the next year", () => {
    const today = "2026-12-28";
    const fuzzy = resolveFuzzyMonthRange("mid February", { today, nights: 4 });
    expect(fuzzy?.start).toMatch(/^2027-02-/);
    expect(ensureFutureDateRange("2026-02-14", "2026-02-18", today)).toEqual({
      start: "2027-02-14",
      end: "2027-02-18",
      bumped: true,
    });
  });

  it('resolves yearless "February" / "in february" to 2027, not 2026', () => {
    const today = "2026-12-28";
    for (const phrase of ["February", "in february", "going in February"]) {
      const fuzzy = resolveFuzzyMonthRange(phrase, { today, nights: 4 });
      expect(fuzzy, phrase).not.toBeNull();
      expect(fuzzy!.start, phrase).toMatch(/^2027-02-/);
      expect(fuzzy!.start, phrase).not.toMatch(/^2026-02-/);
      expect(fuzzy!.label, phrase).toMatch(/2027/);
      expect(fuzzy!.label, phrase).not.toMatch(/2026/);
    }
  });

  it("ensureYearOnMonthLabel upgrades bare February even without start ISO", async () => {
    const { ensureYearOnMonthLabel } = await import("@/lib/ai/trip-planner");
    expect(ensureYearOnMonthLabel("February", { today: "2026-12-28" })).toBe(
      "February 2027",
    );
    expect(
      ensureYearOnMonthLabel("February", {
        today: "2026-12-28",
        start: "2027-02-10",
      }),
    ).toBe("February 2027");
  });

  it("does not invent couples from 6 of us in heuristic drafts", () => {
    const draft = heuristicDraftFromMessage(
      "Tel Aviv to Tulum, 2027-02-14 to 2027-02-18, 6 of us",
      { today: "2026-12-28" },
    );
    expect(draft.couples).toBe(0);
    expect(draft.travelers).toBe(6);
    const cleaned = sanitizePartyAssumptions(
      { ...draft, couples: 3 },
      "6 of us",
    );
    expect(cleaned.couples).toBe(0);
  });
});
