import { inferTripCurrencies } from "@/lib/fx-currencies";
import { smartDefaultCurrencies, currencyForTripDestination } from "../../../public/plan/currencies.js";
import { describe, expect, it } from "vitest";
import { plannedTravelerCount } from "@/lib/media/trip-cover";
import { currencyForDestination } from "@/lib/ai/trip-profile";
import { destinationPrefix } from "@/lib/share-code";

describe("traveler count & currency persistence helpers", () => {
  it("reads travelerCount from metadata for invite screens", () => {
    expect(plannedTravelerCount({ travelerCount: 6 })).toBe(6);
    expect(
      plannedTravelerCount({
        plan: { party: { travelers: 6 } },
      }),
    ).toBe(6);
    expect(plannedTravelerCount({})).toBeNull();
  });

  it("infers MXN for Mexico / Tulum destinations", () => {
    expect(currencyForDestination("Tulum, Mexico")).toBe("MXN");
    expect(currencyForDestination("Cancun")).toBe("MXN");
    expect(currencyForDestination("Madrid")).toBe("EUR");
  });

  it("keeps tul slug prefix aligned with destination currency trips", () => {
    expect(destinationPrefix("Tulum")).toBe("tul");
  });
});

describe("trip currency inference", () => {
  it("infers home + destination + USD (e.g. MXN, JPY, USD for Mexico -> Japan)", () => {
    expect(
      inferTripCurrencies({
        originCountryCode: "MX",
        destinationCountryCode: "JP",
        destination: "Japan",
      }),
    ).toEqual(["MXN", "JPY", "USD"]);

    expect(
      currencyForTripDestination({
        currency: "USD",
        countryCode: "JP",
        location: "Japan",
      }),
    ).toBe("JPY");

    expect(
      smartDefaultCurrencies({
        currency: "USD",
        originCountryCode: "MX",
        countryCode: "JP",
        location: "Japan",
      }),
    ).toEqual(["MXN", "JPY", "USD"]);
  });
});
