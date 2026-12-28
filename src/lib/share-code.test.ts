import { describe, expect, it } from "vitest";
import {
  canonicalizeShareCode,
  destinationPrefix,
  generateShareCode,
  isCanonicalHashFormat,
} from "@/lib/share-code";

describe("destinationPrefix", () => {
  it("uses the first 3 letters of Tulum (tul, not tuj)", () => {
    expect(destinationPrefix("Tulum")).toBe("tul");
    expect(destinationPrefix("Tulum, Mexico")).toBe("tul");
  });

  it("keeps Madrid and Lisbon readable", () => {
    expect(destinationPrefix("Madrid")).toBe("mad");
    expect(destinationPrefix("Lisbon")).toBe("lis");
  });
});

describe("generateShareCode with city prefixes", () => {
  it("mints tul-xxxxxxxx for Tulum", () => {
    const code = generateShareCode({ label: "Tulum" });
    expect(code.startsWith("tul-")).toBe(true);
    expect(isCanonicalHashFormat(code)).toBe(true);
    expect(canonicalizeShareCode(code)).toBe(code);
  });
});
