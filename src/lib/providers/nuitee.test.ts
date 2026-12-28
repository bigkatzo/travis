import { describe, expect, it } from "vitest";
import {
  computeRefundableDelta,
  normalizeCancellationPolicies,
  normalizeStayOption,
  normalizeStayRate,
} from "./nuitee";

describe("normalizeCancellationPolicies", () => {
  it("maps RFN with GMT cancelTime and penalty amount", () => {
    const policy = normalizeCancellationPolicies({
      refundableTag: "RFN",
      cancelPolicyInfos: [
        {
          cancelTime: "2025-11-11 08:00:00",
          amount: 712.39,
          currency: "USD",
          type: "amount",
          timezone: "GMT",
        },
      ],
    });

    expect(policy.refundableTag).toBe("RFN");
    expect(policy.cancelTime).toBe("2025-11-11 08:00:00");
    expect(policy.amount).toBe(712.39);
    expect(policy.currency).toBe("USD");
    expect(policy.timezone).toBe("GMT");
  });

  it("maps NRFN tags", () => {
    const policy = normalizeCancellationPolicies({
      refundableTag: "NRFN",
      cancelPolicyInfos: [
        {
          cancelTime: "2025-05-13 12:41:00",
          amount: 59.25,
          currency: "USD",
          type: "amount",
          timezone: "GMT",
        },
      ],
    });
    expect(policy.refundableTag).toBe("NRFN");
    expect(policy.amount).toBe(59.25);
  });
});

describe("computeRefundableDelta", () => {
  it("returns RFN minus NRFN when both exist", () => {
    const rates = [
      normalizeStayRate({
        offerId: "rfn",
        retailRate: { total: [{ amount: 220, currency: "USD" }] },
        cancellationPolicies: { refundableTag: "RFN", cancelPolicyInfos: [] },
      }),
      normalizeStayRate({
        offerId: "nrfn",
        retailRate: { total: [{ amount: 180, currency: "USD" }] },
        cancellationPolicies: { refundableTag: "NRFN", cancelPolicyInfos: [] },
      }),
      normalizeStayRate({
        offerId: "rfn2",
        retailRate: { total: [{ amount: 250, currency: "USD" }] },
        cancellationPolicies: { refundableTag: "RFN", cancelPolicyInfos: [] },
      }),
    ];

    expect(computeRefundableDelta(rates)).toBe(40);
  });

  it("returns null when only one refundability class exists", () => {
    const rates = [
      normalizeStayRate({
        offerId: "rfn",
        retailRate: { total: [{ amount: 220, currency: "USD" }] },
        cancellationPolicies: { refundableTag: "RFN", cancelPolicyInfos: [] },
      }),
    ];
    expect(computeRefundableDelta(rates)).toBeNull();
  });
});

describe("normalizeStayOption", () => {
  it("flattens room rates and attaches refundableDelta", () => {
    const stay = normalizeStayOption({
      hotelId: "lp123",
      name: "Hotel Madrid",
      address: "Calle Mayor 1",
      city: "Madrid",
      country: "ES",
      latitude: 40.4168,
      longitude: -3.7038,
      starRating: 4,
      rating: 8.5,
      mainPhoto: "https://example.com/hotel.jpg",
      roomTypes: [
        {
          rates: [
            {
              offerId: "a",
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
            {
              offerId: "b",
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
    });

    expect(stay.hotelId).toBe("lp123");
    expect(stay.rates).toHaveLength(2);
    expect(stay.refundableDelta).toBe(30);
    expect(stay.currency).toBe("USD");
    expect(stay.rates[0]?.cancellationPolicies.refundableTag).toBe("RFN");
  });
});
