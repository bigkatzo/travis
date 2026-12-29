import { describe, expect, it } from "vitest";
import { mergeBrowsePlaces } from "@/lib/browse/extract-places";
import type { BrowseExtractedPlace } from "@/lib/browse/types";

function place(
  name: string,
  sourceId: string,
  sourceUrl: string,
): BrowseExtractedPlace {
  return {
    name,
    kind: "food",
    citations: [
      {
        sourceId,
        sourceName: sourceId,
        sourceUrl,
      },
    ],
    consensusScore: 1,
  };
}

describe("mergeBrowsePlaces", () => {
  it("raises consensus when independent sources name the same place", () => {
    const merged = mergeBrowsePlaces([
      place("DiverXO", "eater", "https://www.eater.com/a"),
      place("DiverXO", "michelin", "https://guide.michelin.com/b"),
      place("Sacha", "eater", "https://www.eater.com/a"),
    ]);
    const diver = merged.find((p) => p.name === "DiverXO");
    expect(diver?.consensusScore).toBe(2);
    expect(diver?.citations).toHaveLength(2);
    expect(merged[0]?.name).toBe("DiverXO");
  });
});
