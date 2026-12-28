import { describe, expect, it } from "vitest";
import {
  FLIGHT_HUB_FALLBACKS,
  flightHubFor,
  flightSearchDestinations,
} from "@/lib/providers/flight-hubs";

describe("flight hub fallbacks", () => {
  it("maps Tulum TQO to Cancun CUN", () => {
    expect(flightHubFor("TQO")).toBe("CUN");
    expect(flightHubFor("tqo")).toBe("CUN");
    expect(FLIGHT_HUB_FALLBACKS.TQO).toBe("CUN");
  });

  it("returns primary then hub for regional airports", () => {
    expect(flightSearchDestinations("TQO")).toEqual(["TQO", "CUN"]);
    expect(flightSearchDestinations("IBZ")).toEqual(["IBZ", "BCN"]);
  });

  it("skips hub when destination is already a major hub", () => {
    expect(flightSearchDestinations("CUN")).toEqual(["CUN"]);
    expect(flightHubFor("CUN")).toBeNull();
  });

  it("ignores invalid codes", () => {
    expect(flightSearchDestinations(null)).toEqual([]);
    expect(flightSearchDestinations("")).toEqual([]);
    expect(flightHubFor("XXXX")).toBeNull();
  });
});
