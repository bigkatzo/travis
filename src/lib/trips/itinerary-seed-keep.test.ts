import { describe, expect, it } from "vitest";
import { isItinerarySeedExploreItem } from "@/lib/trips/explore-persist";

describe("isItinerarySeedExploreItem", () => {
  it("keeps intake anchors and wish-list seeds across plan hydration", () => {
    expect(
      isItinerarySeedExploreItem({
        provider: "intake",
        metadata: { locked: true, kind: "anchor" },
      }),
    ).toBe(true);
    expect(
      isItinerarySeedExploreItem({
        provider: "intake",
        metadata: { kind: "wish", itinerary: { id: "wish_tapas" } },
      }),
    ).toBe(true);
    expect(
      isItinerarySeedExploreItem({
        provider: "nuitee",
        metadata: { buckets: ["best_overall"] },
      }),
    ).toBe(false);
  });
});
