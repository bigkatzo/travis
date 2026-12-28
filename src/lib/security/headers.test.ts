import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("next.config security headers", () => {
  const src = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");

  it("allows same-origin framing for Captain workspace embeds", () => {
    expect(src).toMatch(/X-Frame-Options["']?\s*,\s*value:\s*["']SAMEORIGIN["']/);
    expect(src).not.toMatch(/X-Frame-Options["']?\s*,\s*value:\s*["']DENY["']/);
  });

  it("sets CSP frame-ancestors self", () => {
    expect(src).toMatch(/Content-Security-Policy/);
    expect(src).toMatch(/frame-ancestors 'self'/);
  });
});
