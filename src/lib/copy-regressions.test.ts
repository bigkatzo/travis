/**
 * P2 copy sweep: no Voyager branding and no long em dashes in user-facing strings.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");

function read(rel: string) {
  return readFileSync(join(ROOT, rel), "utf8");
}

describe("Voyager branding cleanup", () => {
  it("defaults Travis.tsx aria-label to Travis", () => {
    const src = read("components/travis/Travis.tsx");
    expect(src).toMatch(/label\s*=\s*"Travis"/);
    expect(src).not.toMatch(/Travis the Voyager/);
    expect(src).not.toMatch(/"Voyager"/);
  });

  it("labels LandingBotGathering travis design as Travis", () => {
    const src = read("components/landing/LandingBotGathering.tsx");
    expect(src).toMatch(/travis:\s*"Travis"/);
    expect(src).not.toMatch(/Travis the Voyager/);
  });
});

describe("em-dash user-facing copy sweep", () => {
  const targets = [
    "lib/demo-store.tsx",
    "components/app/JoinTripModal.tsx",
    "app/brand/page.tsx",
  ];

  for (const rel of targets) {
    it(`has no long em dash in ${rel}`, () => {
      const src = read(rel);
      // Ignore pure comment lines (// or * or /*)
      const userLines = src
        .split("\n")
        .filter((line) => {
          const t = line.trim();
          return !(
            t.startsWith("//") ||
            t.startsWith("*") ||
            t.startsWith("/*") ||
            t.startsWith("*/")
          );
        })
        .join("\n");
      expect(userLines).not.toContain("—");
    });
  }

  it("keeps trip-invite-og on en dashes, not em dashes in copy", () => {
    const src = read("lib/trip-invite-og.ts");
    expect(src).toContain("–");
    // Strip // comments, then assert no em dash remains in executable copy.
    const withoutLineComments = src
      .split("\n")
      .map((line) => line.replace(/\/\/.*$/, ""))
      .join("\n");
    expect(withoutLineComments).not.toContain("—");
  });
});
