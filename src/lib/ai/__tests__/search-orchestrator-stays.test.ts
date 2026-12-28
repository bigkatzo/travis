import { describe, expect, it, vi } from "vitest";
import { stayLocationParams } from "@/lib/providers/nuitee";
import { flightSearchDestinations } from "@/lib/providers/flight-hubs";

vi.mock("@/lib/providers/duffel", () => ({
  isDuffelConfigured: () => false,
  searchDuffelPlaces: vi.fn(async () => []),
  searchFlights: vi.fn(async () => []),
}));

vi.mock("@/lib/providers/nuitee", async () => {
  const actual = await vi.importActual<typeof import("@/lib/providers/nuitee")>(
    "@/lib/providers/nuitee",
  );
  return {
    ...actual,
    isNuiteeConfigured: () => false,
    searchNuiteePlaces: vi.fn(async () => []),
  };
});

describe("Nuitee placeId without conflicting lat/lng", () => {
  it("sends placeId alone when provided", () => {
    const params = stayLocationParams({
      placeId: "place_tulum_123",
      latitude: 20.211,
      longitude: -87.465,
      cityName: "Tulum",
      countryCode: "MX",
    });
    expect(params.placeId).toBe("place_tulum_123");
    expect(params.latitude).toBeUndefined();
    expect(params.longitude).toBeUndefined();
    expect(params.cityName).toBe("Tulum");
    expect(params.countryCode).toBe("MX");
  });

  it("falls back to lat/lng only when placeId is absent", () => {
    const params = stayLocationParams({
      latitude: 20.211,
      longitude: -87.465,
      radius: 8000,
    });
    expect(params.placeId).toBeUndefined();
    expect(params.latitude).toBe(20.211);
    expect(params.longitude).toBe(-87.465);
    expect(params.radius).toBe(8000);
  });
});

describe("Tulum flight hub fallback", () => {
  it("searches TQO then CUN for MEX -> Tulum style queries", () => {
    expect(flightSearchDestinations("TQO")).toEqual(["TQO", "CUN"]);
  });
});

describe("Aspen ski hub fallback", () => {
  it("searches ASE then DEN/EGE for MEX -> Aspen style queries", () => {
    expect(flightSearchDestinations("ASE")).toEqual(["ASE", "DEN", "EGE"]);
  });
});

describe("local IATA alias place resolution", () => {
  it("resolves Aspen and Mexico City without Duffel configured", async () => {
    const { resolveLocation } = await import("@/lib/ai/search-orchestrator");
    const aspen = await resolveLocation("Aspen, Colorado", "flight_destination");
    expect(aspen.duffel?.iataCode).toBe("ASE");
    expect(aspen.duffel?.airportCodes).toEqual(["ASE"]);

    const mex = await resolveLocation("Mexico City", "flight_origin");
    expect(mex.duffel?.iataCode).toBe("MEX");
    expect(mex.duffel?.type).toBe("city");
  });
});
