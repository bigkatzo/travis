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
