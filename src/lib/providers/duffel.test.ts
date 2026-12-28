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
