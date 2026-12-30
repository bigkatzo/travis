import { describe, expect, it } from "vitest";
import {
  computeRefundableDelta,
  joinHotelsMetadata,
  normalizeCancellationPolicies,
  normalizeStayOption,
  normalizeStayRate,
  normalizeStayRateFromRoomType,
} from "./nuitee";

describe("normalizeCancellationPolicies", () => {
  it("maps RFN with GMT cancelTime and penalty amount", () => {
    const policy = normalizeCancellationPolicies({
      refundableTag: "RFN",
      cancelPolicyInfos: [
        {
          cancelTime: "2027-05-23 07:59:00",
          amount: 189.39,
          currency: "USD",
          type: "amount",
          timezone: "GMT",
        },
      ],
    });

    expect(policy.refundableTag).toBe("RFN");
    expect(policy.cancelTime).toBe("2027-05-23 07:59:00");
    expect(policy.amount).toBe(189.39);
    expect(policy.currency).toBe("USD");
    expect(policy.timezone).toBe("GMT");
  });

  it("maps NRFN tags with empty cancelPolicyInfos (verified shape)", () => {
    const policy = normalizeCancellationPolicies({
      refundableTag: "NRFN",
      cancelPolicyInfos: [],
    });
    expect(policy.refundableTag).toBe("NRFN");
    expect(policy.cancelTime).toBeNull();
    expect(policy.amount).toBeNull();
  });
});

describe("normalizeStayRateFromRoomType (LiteAPI verified shape)", () => {
  it("reads offerId and offerRetailRate from roomTypes[], not rates[]", () => {
    const rate = normalizeStayRateFromRoomType({
      offerId: "offer_room_type_abc",
      offerRetailRate: { amount: 2749.22, currency: "USD" },
      rates: [
        {
          // Verified: rates[] never carry offerId
          rateId: "rate_1",
          occupancyNumber: 1,
          name: "Standard Double",
          boardType: "RO",
          boardName: "Room Only",
          retailRate: { total: [{ amount: 1374.61, currency: "USD" }] },
          cancellationPolicies: {
            refundableTag: "RFN",
            cancelPolicyInfos: [
              {
                cancelTime: "2027-05-24 04:00:00",
                amount: 1374.61,
                currency: "USD",
                type: "amount",
                timezone: "GMT",
              },
            ],
          },
        },
        {
          rateId: "rate_2",
          occupancyNumber: 2,
          name: "Standard Double",
          boardType: "RO",
          boardName: "Room Only",
          retailRate: { total: [{ amount: 1374.61, currency: "USD" }] },
          cancellationPolicies: {
            refundableTag: "RFN",
            cancelPolicyInfos: [],
          },
        },
      ],
    });

    expect(rate.offerId).toBe("offer_room_type_abc");
    // Multi-room total comes from offerRetailRate, not a single room rate.
    expect(rate.totalAmount).toBe(2749.22);
    expect(rate.currency).toBe("USD");
    expect(rate.boardType).toBe("RO");
    expect(rate.cancellationPolicies.refundableTag).toBe("RFN");
  });

  it("falls back when only rate-level totals exist", () => {
    const rate = normalizeStayRate(
      {
        name: "Double",
        retailRate: { total: [{ amount: 200, currency: "USD" }] },
        cancellationPolicies: { refundableTag: "NRFN", cancelPolicyInfos: [] },
      },
      null,
    );
    expect(rate.offerId).toBeNull();
    expect(rate.totalAmount).toBe(200);
  });
});

describe("joinHotelsMetadata", () => {
  it("joins hotels[] by id === hotelId (not by array index)", () => {
    const data = [
      { hotelId: "lp2aa18", roomTypes: [] },
      { hotelId: "lpaced4", roomTypes: [] },
    ];
    // Deliberately reversed order vs data[]
    const hotels = [
      {
        id: "lpaced4",
        name: "Axel Hotel Madrid",
        main_photo: "https://cdn.example/axel.jpg",
        address: "Calle Atocha 1",
        city_name: "Madrid",
        country_code: "ES",
        latitude: 40.41,
        longitude: -3.7,
        stars: 4,
        rating: 8.2,
      },
      {
        id: "lp2aa18",
        name: "Hotel Regina",
        main_photo: "https://cdn.example/regina.jpg",
        address: "Calle Alcala 19",
        city_name: "Madrid",
        country_code: "ES",
        latitude: 40.4168,
        longitude: -3.7038,
        stars: 4,
        rating: 8.5,
      },
    ];

    const joined = joinHotelsMetadata(data, hotels);
    expect(joined[0]?.name).toBe("Hotel Regina");
    expect(joined[0]?.latitude).toBe(40.4168);
    expect(joined[0]?.longitude).toBe(-3.7038);
    expect(joined[0]?.main_photo).toBe("https://cdn.example/regina.jpg");
    expect(joined[1]?.name).toBe("Axel Hotel Madrid");
    expect(joined[1]?.latitude).toBe(40.41);
  });
});

describe("computeRefundableDelta", () => {
  it("returns RFN minus NRFN when both exist", () => {
    const rates = [
      normalizeStayRateFromRoomType({
        offerId: "rfn",
        offerRetailRate: { amount: 220, currency: "USD" },
        rates: [
          {
            cancellationPolicies: { refundableTag: "RFN", cancelPolicyInfos: [] },
          },
        ],
      }),
      normalizeStayRateFromRoomType({
        offerId: "nrfn",
        offerRetailRate: { amount: 180, currency: "USD" },
        rates: [
          {
            cancellationPolicies: { refundableTag: "NRFN", cancelPolicyInfos: [] },
          },
        ],
      }),
      normalizeStayRateFromRoomType({
        offerId: "rfn2",
        offerRetailRate: { amount: 250, currency: "USD" },
        rates: [
          {
            cancellationPolicies: { refundableTag: "RFN", cancelPolicyInfos: [] },
          },
        ],
      }),
    ];

    expect(computeRefundableDelta(rates)).toBe(40);
  });

  it("returns null when only one refundability class exists", () => {
    const rates = [
      normalizeStayRateFromRoomType({
        offerId: "rfn",
        offerRetailRate: { amount: 220, currency: "USD" },
        rates: [
          {
            cancellationPolicies: { refundableTag: "RFN", cancelPolicyInfos: [] },
          },
        ],
      }),
    ];
    expect(computeRefundableDelta(rates)).toBeNull();
  });
});

describe("normalizeStayOption", () => {
  it("uses roomTypes[] offers and joined hotel metadata", () => {
    const [joined] = joinHotelsMetadata(
      [
        {
          hotelId: "lp2aa18",
          roomTypes: [
            {
              offerId: "a",
              offerRetailRate: { amount: 200, currency: "USD" },
              rates: [
                {
                  name: "Double RFN",
                  boardName: "Room Only",
                  boardType: "RO",
                  retailRate: { total: [{ amount: 200, currency: "USD" }] },
                  cancellationPolicies: {
                    refundableTag: "RFN",
                    cancelPolicyInfos: [
                      {
                        cancelTime: "2026-05-01 00:00:00",
                        amount: 0,
                        currency: "USD",
                        timezone: "GMT",
                      },
                    ],
                  },
                },
              ],
            },
            {
              offerId: "b",
              offerRetailRate: { amount: 170, currency: "USD" },
              rates: [
                {
                  name: "Double NRFN",
                  retailRate: { total: [{ amount: 170, currency: "USD" }] },
                  cancellationPolicies: {
                    refundableTag: "NRFN",
                    cancelPolicyInfos: [],
                  },
                },
              ],
            },
          ],
        },
      ],
      [
        {
          id: "lp2aa18",
          name: "Hotel Regina",
          address: "Calle Alcala 19",
          city_name: "Madrid",
          country_code: "ES",
          latitude: 40.4168,
          longitude: -3.7038,
          stars: 4,
          rating: 8.5,
          main_photo: "https://example.com/hotel.jpg",
        },
      ],
    );

    const stay = normalizeStayOption(joined!);

    expect(stay.hotelId).toBe("lp2aa18");
    expect(stay.name).toBe("Hotel Regina");
    expect(stay.latitude).toBe(40.4168);
    expect(stay.longitude).toBe(-3.7038);
    expect(stay.mainPhoto).toBe("https://example.com/hotel.jpg");
    expect(stay.rates).toHaveLength(2);
    expect(stay.rates[0]?.offerId).toBe("a");
    expect(stay.rates[1]?.offerId).toBe("b");
    expect(stay.refundableDelta).toBe(30);
    expect(stay.currency).toBe("USD");
  });

  it("maps min-rates pin shape (hotelId, price, offerId)", () => {
    const stay = normalizeStayOption({
      hotelId: "lp2aa18",
      name: "Hotel Regina",
      latitude: 40.4168,
      longitude: -3.7038,
      price: 1229.33,
      offerId: "min_offer_xyz",
    });

    expect(stay.rates).toHaveLength(1);
    expect(stay.rates[0]?.offerId).toBe("min_offer_xyz");
    expect(stay.rates[0]?.totalAmount).toBe(1229.33);
    expect(stay.latitude).toBe(40.4168);
  });
});


import {
  extractPayableAtProperty,
  inferGuestNationality,
  stayLocationParams,
  staySearchCacheKey,
} from "./nuitee";

describe("Nuitee audit fixes", () => {
  it("extracts taxesAndFees with included: false as payableAtProperty", () => {
    const res = extractPayableAtProperty([
      { included: true, amount: 30, currency: "USD", description: "VAT" },
      { included: false, amount: 77.91, currency: "USD", description: "pay_at_property" },
    ]);
    expect(res?.amount).toBe(77.91);
    expect(res?.currency).toBe("USD");
    expect(res?.items).toHaveLength(1);
  });

  it("infers guest nationality from origin or currency instead of always US", () => {
    expect(inferGuestNationality({ origin: "Mexico City", currency: "USD" })).toBe("MX");
    expect(inferGuestNationality({ currency: "MXN" })).toBe("MX");
    expect(inferGuestNationality({ nationality: "es", origin: "Mexico City" })).toBe("ES");
    expect(inferGuestNationality({})).toBe("US");
  });

  it("includes nationality, offset, and filters in staySearchCacheKey", () => {
    const k1 = staySearchCacheKey({ checkin: "2027-04-11", checkout: "2027-04-15", guestNationality: "MX", limit: 200 });
    const k2 = staySearchCacheKey({ checkin: "2027-04-11", checkout: "2027-04-15", guestNationality: "US", limit: 200 });
    const k3 = staySearchCacheKey({ checkin: "2027-04-11", checkout: "2027-04-15", guestNationality: "MX", limit: 200, offset: 200 });
    const k4 = staySearchCacheKey({ checkin: "2027-04-11", checkout: "2027-04-15", guestNationality: "MX", limit: 200, refundableRatesOnly: true });
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).not.toBe(k4);
  });

  it("clamps radius to Nuitee minimum 1000m", () => {
    const loc = stayLocationParams({ latitude: 1.35, longitude: 103.82, radius: 600 });
    expect(loc.radius).toBe(1000);
  });
});
