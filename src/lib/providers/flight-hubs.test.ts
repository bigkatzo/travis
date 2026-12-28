import { describe, expect, it } from "vitest";
import {
  FLIGHT_HUB_FALLBACKS,
  flightHubFallbackNote,
  flightHubFor,
  flightHubsFor,
  flightSearchDestinations,
} from "@/lib/providers/flight-hubs";

describe("flight hub fallbacks", () => {
  it("maps Tulum TQO to Cancun CUN", () => {
    expect(flightHubFor("TQO")).toBe("CUN");
    expect(flightHubFor("tqo")).toBe("CUN");
    expect(FLIGHT_HUB_FALLBACKS.TQO).toEqual(["CUN"]);
  });

  it("returns primary then hub for regional airports", () => {
    expect(flightSearchDestinations("TQO")).toEqual(["TQO", "CUN"]);
    expect(flightSearchDestinations("IBZ")).toEqual(["IBZ", "BCN"]);
  });

  it("maps ski / mountain resorts to nearby commercial hubs", () => {
    expect(flightSearchDestinations("ASE")).toEqual(["ASE", "DEN", "EGE"]);
    expect(flightHubsFor("JAC")).toEqual(["SLC"]);
    expect(flightSearchDestinations("EGE")).toEqual(["EGE", "DEN"]);
    expect(flightSearchDestinations("SUN")).toEqual(["SUN", "BOI"]);
    expect(flightSearchDestinations("BZN")).toEqual(["BZN", "SLC"]);
    expect(flightSearchDestinations("HDN")).toEqual(["HDN", "DEN"]);
    expect(flightSearchDestinations("MTJ")).toEqual(["MTJ", "DEN"]);
    expect(flightSearchDestinations("TRN")[0]).toBe("TRN");
    expect(flightSearchDestinations("TRN")).toContain("MXP");
    expect(flightSearchDestinations("GVA")).toContain("LYS");
  });

  it("notes when results use a nearby hub instead of the resort airport", () => {
    const note = flightHubFallbackNote("ASE", "DEN");
    expect(note).toMatch(/Denver \(DEN\)/);
    expect(note).toMatch(/ASE/);
    expect(note).not.toContain("\u2014");
    expect(flightHubFallbackNote("ASE", "ASE")).toBeNull();
    expect(flightHubFallbackNote("CUN", "DEN")).toBeNull();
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
