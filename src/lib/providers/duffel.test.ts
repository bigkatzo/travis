import { describe, expect, it } from "vitest";
import { extractCabinClass, normalizeDuffelOffer } from "./duffel";

describe("normalizeDuffelOffer", () => {
  it("reads cabin class and baggage from segment passengers (verified v2 shape)", () => {
    const offer = normalizeDuffelOffer({
      id: "off_035MMOKtHoxYIHYMpdN9CS",
      total_amount: "412.50",
      total_currency: "USD",
      tax_amount: "40.00",
      base_amount: "372.50",
      // Verified: top-level cabin_class is absent on live offers
      expires_at: "2026-01-01T00:00:00Z",
      owner: {
        iata_code: "AA",
        name: "American Airlines",
        logo_lockup_url: "https://example.com/lockup.png",
        logo_symbol_url: "https://example.com/symbol.png",
      },
      conditions: {
        refund_before_departure: {
          allowed: true,
          penalty_amount: "100.00",
          // Mixed currency: GBP penalty on a USD offer (verified pattern)
          penalty_currency: "GBP",
        },
        change_before_departure: {
          allowed: false,
          penalty_amount: null,
          penalty_currency: null,
        },
      },
      payment_requirements: {
        requires_instant_payment: false,
        payment_required_by: "2026-01-04T00:00:00Z",
        price_guarantee_expires_at: "2026-01-03T00:00:00Z",
      },
      slices: [
        {
          id: "sli_1",
          duration: "PT5H10M",
          fare_brand_name: "Classic",
          origin: { iata_code: "JFK" },
          destination: { iata_code: "MAD" },
          segments: [
            {
              id: "seg_1",
              origin: { iata_code: "JFK" },
              destination: { iata_code: "BOS" },
              departing_at: "2026-06-01T10:00:00",
              arriving_at: "2026-06-01T11:10:00",
              duration: "PT1H10M",
              marketing_carrier: { iata_code: "AA" },
              operating_carrier: { iata_code: "AA" },
              marketing_carrier_flight_number: "100",
              aircraft: { name: "Boeing 737" },
              passengers: [
                {
                  cabin_class: "economy",
                  cabin_class_marketing_name: "Main Cabin",
                  baggages: [
                    { type: "checked", quantity: 1 },
                    { type: "carry_on", quantity: 1 },
                  ],
                },
              ],
            },
            {
              id: "seg_2",
              origin: { iata_code: "BOS" },
              destination: { iata_code: "MAD" },
              departing_at: "2026-06-01T13:00:00",
              arriving_at: "2026-06-01T23:00:00",
              duration: "PT6H",
              marketing_carrier: { iata_code: "AA" },
              passengers: [
                {
                  cabin_class: "economy",
                  cabin_class_marketing_name: "Main Cabin",
                  baggages: [
                    { type: "checked", quantity: 1 },
                    { type: "carry_on", quantity: 1 },
                  ],
                },
              ],
            },
          ],
        },
      ],
      passengers: [{ id: "pas_1" }],
    });

    expect(offer.id).toBe("off_035MMOKtHoxYIHYMpdN9CS");
    expect(offer.cabinClass).toBe("economy");
    expect(offer.cabinClassMarketingName).toBe("Main Cabin");
    expect(offer.slices[0]?.fareBrandName).toBe("Classic");
    expect(offer.slices[0]?.segments[0]?.cabinClass).toBe("economy");
    expect(offer.airline).toEqual({
      iataCode: "AA",
      name: "American Airlines",
      logoLockupUrl: "https://example.com/lockup.png",
      logoSymbolUrl: "https://example.com/symbol.png",
    });
    expect(offer.stops).toBe(1);
    expect(offer.duration).toBe("PT5H10M");
    expect(offer.conditions.refundBeforeDeparture).toEqual({
      allowed: true,
      penaltyAmount: "100.00",
      penaltyCurrency: "GBP",
    });
    expect(offer.conditions.changeBeforeDeparture).toEqual({
      allowed: false,
      penaltyAmount: null,
      penaltyCurrency: null,
    });
    expect(offer.paymentRequirements).toEqual({
      requiresInstantPayment: false,
      paymentRequiredBy: "2026-01-04T00:00:00Z",
      priceGuaranteeExpiresAt: "2026-01-03T00:00:00Z",
    });
    expect(offer.baggage).toEqual({
      checkedBags: 1,
      carryOnBags: 1,
      summary: "1 checked, 1 carry-on",
    });
    expect(offer.isTestInventory).toBe(false);
  });

  it("labels Duffel Airways ZZ as test inventory", () => {
    const offer = normalizeDuffelOffer({
      id: "off_zz",
      total_amount: "50.00",
      total_currency: "USD",
      owner: { iata_code: "ZZ", name: "Duffel Airways" },
      slices: [
        {
          id: "sli_zz",
          origin: { iata_code: "TLV" },
          destination: { iata_code: "MAD" },
          segments: [
            {
              id: "seg_zz",
              passengers: [
                {
                  cabin_class: "economy",
                  baggages: [
                    { type: "checked", quantity: 1 },
                    { type: "carry_on", quantity: 1 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(offer.isTestInventory).toBe(true);
  });

  it("returns null conditions when airline data is unknown", () => {
    const offer = normalizeDuffelOffer({
      id: "off_unknown",
      total_amount: "10.00",
      total_currency: "USD",
      conditions: {
        refund_before_departure: null,
        change_before_departure: null,
      },
      slices: [],
    });

    expect(offer.conditions.refundBeforeDeparture).toBeNull();
    expect(offer.conditions.changeBeforeDeparture).toBeNull();
    expect(offer.cabinClass).toBeNull();
  });

  it("reports mixed cabin classes across segments", () => {
    const cabin = extractCabinClass({
      slices: [
        {
          segments: [
            {
              passengers: [{ cabin_class: "economy" }],
            },
            {
              passengers: [{ cabin_class: "business" }],
            },
          ],
        },
      ],
    });
    expect(cabin.cabinClass).toBe("mixed (business, economy)");
  });
});


import {
  formatDuffelPassenger,
  isFreeCancel,
  normalizeDuffelItinerariesResponse,
} from "./duffel";

describe("Duffel audit fixes", () => {
  it("formats child and infant passengers with age only (never both type and age)", () => {
    expect(formatDuffelPassenger({ type: "adult" })).toEqual({ type: "adult" });
    expect(formatDuffelPassenger({ type: "child", age: 7 })).toEqual({ age: 7 });
    expect(formatDuffelPassenger({ type: "infant_without_seat", age: 1 })).toEqual({ age: 1 });
    expect(formatDuffelPassenger({ age: 12 })).toEqual({ age: 12 });
  });

  it("marks Free Cancel only when refund is allowed with zero penalty", () => {
    expect(isFreeCancel({ allowed: true, penaltyAmount: null, penaltyCurrency: null })).toBe(true);
    expect(isFreeCancel({ allowed: true, penaltyAmount: "0.00", penaltyCurrency: "USD" })).toBe(true);
    expect(isFreeCancel({ allowed: true, penaltyAmount: "75.00", penaltyCurrency: "USD" })).toBe(false);
    expect(isFreeCancel({ allowed: false, penaltyAmount: null, penaltyCurrency: null })).toBe(false);
  });

  it("counts internal segment stops[] so 1-stop direct flights are not labeled nonstop", () => {
    const offer = normalizeDuffelOffer({
      id: "off_stop",
      total_amount: "300.00",
      total_currency: "USD",
      slices: [
        {
          id: "sli_1",
          comparison_key: "cmp_abc",
          origin: { iata_code: "MEX" },
          destination: { iata_code: "SIN" },
          segments: [
            {
              id: "seg_1",
              origin: { iata_code: "MEX" },
              destination: { iata_code: "SIN" },
              stops: [{ id: "stp_1" }],
            },
          ],
        },
      ],
    });
    expect(offer.slices[0]?.stops).toBe(1);
    expect(offer.stops).toBe(1);
    expect(offer.slices[0]?.comparisonKey).toBe("cmp_abc");
  });

  it("normalizes view=itineraries response into whole-route single_ticket and per-slice split_ticket offers", () => {
    const res = normalizeDuffelItinerariesResponse({
      references: {
        airlines: { arl_1: { id: "arl_1", iata_code: "SQ", name: "Singapore Airlines" } },
        places: {
          arp_mex: { id: "arp_mex", iata_code: "MEX" },
          arp_sin: { id: "arp_sin", iata_code: "SIN" },
          arp_hkg: { id: "arp_hkg", iata_code: "HKG" },
        },
        aircraft: { "773": { id: "773", name: "Boeing 777" } },
      },
      slices: [
        {
          id: "s0",
          origin: "arp_mex",
          destination: "arp_sin",
          itineraries: [
            {
              segments: [{ origin: "arp_mex", destination: "arp_sin", duration: "PT20H", marketing_carrier: "arl_1", stops: [] }],
              brands: [
                {
                  fare_brand_name: "Standard",
                  passengers: [{ passenger_id: "p1", segments: [{ cabin_class: "economy" }] }],
                  offers: [
                    { id: "off_single", type: "single_ticket", owner: "arl_1", total_amount: "1100.00", total_currency: "USD" },
                    { id: "off_split_0", type: "split_ticket", owner: "arl_1", total_amount: "800.00", total_currency: "USD" },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: "s1",
          origin: "arp_sin",
          destination: "arp_hkg",
          itineraries: [
            {
              segments: [{ origin: "arp_sin", destination: "arp_hkg", duration: "PT4H", marketing_carrier: "arl_1", stops: [] }],
              brands: [
                {
                  fare_brand_name: "Standard",
                  passengers: [{ passenger_id: "p1", segments: [{ cabin_class: "economy" }] }],
                  offers: [
                    { id: "off_single", type: "single_ticket", owner: "arl_1", total_amount: "1100.00", total_currency: "USD" },
                    { id: "off_split_1", type: "split_ticket", owner: "arl_1", total_amount: "220.00", total_currency: "USD" },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(res.singleTickets).toHaveLength(1);
    expect(res.singleTickets[0]?.id).toBe("off_single");
    expect(res.singleTickets[0]?.slices).toHaveLength(2);
    expect(res.singleTickets[0]?.ticketType).toBe("single_ticket");
    expect(res.splitBySlice[0]?.[0]?.id).toBe("off_split_0");
    expect(res.splitBySlice[1]?.[0]?.id).toBe("off_split_1");
  });
});
