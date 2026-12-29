import { describe, expect, it } from "vitest";
import {
  escapeRegExp,
  inferKind,
  mergeBrowsePlaces,
} from "@/lib/browse/extract-places";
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

describe("inferKind", () => {
  it("does not force Conde Nast / Monocle names to stay", () => {
    expect(
      inferKind("Botin", {
        sourceCategories: ["design_hotels", "fine_dining"],
        pageFocus: "mixed",
      }),
    ).toBe("food");
    expect(
      inferKind("Hotel Ritz", {
        sourceCategories: ["design_hotels"],
        pageFocus: "hotels",
      }),
    ).toBe("stay");
  });
});

describe("escapeRegExp", () => {
  it("escapes destination punctuation for safe regex", () => {
    expect(escapeRegExp("St. Louis")).toBe("St\\. Louis");
  });
});
