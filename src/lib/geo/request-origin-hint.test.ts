import { describe, expect, it } from "vitest";
import {
  originHintChip,
  originHintFromHeaders,
  originHintFromTimezone,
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

  it("falls back to browser timezone when request geo headers are absent", () => {
    expect(originHintFromTimezone("America/Mexico_City")).toEqual({
      city: "Mexico City",
      countryCode: "MX",
      source: "timezone",
    });
    expect(originHintFromTimezone("Asia/Tokyo")).toEqual({
      city: "Tokyo",
      countryCode: "JP",
      source: "timezone",
    });
    expect(originHintFromTimezone("")).toBeNull();
  });
});
