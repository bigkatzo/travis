import { describe, expect, it } from "vitest";
import {
  originHintChip,
  originHintFromHeaders,
} from "@/lib/geo/request-origin-hint";

describe("originHintFromHeaders", () => {
  it("prefers Vercel geo city headers", () => {
    const headers = new Headers({
      "x-vercel-ip-city": "Tel%20Aviv",
      "x-vercel-ip-country": "IL",
    });
    expect(originHintFromHeaders(headers)).toEqual({
      city: "Tel Aviv",
      countryCode: "IL",
      source: "vercel_geo",
    });
    expect(originHintChip(originHintFromHeaders(headers))).toBe(
      "Flying from Tel Aviv",
    );
  });

  it("falls back to Accept-Language region city mapping", () => {
    const headers = new Headers({
      "accept-language": "en-GB,en;q=0.9",
    });
    expect(originHintFromHeaders(headers)?.city).toBe("London");
  });
});
