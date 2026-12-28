import { describe, expect, it } from "vitest";
import { lookupLocalIataPlace } from "./place-aliases";

describe("lookupLocalIataPlace", () => {
  it("resolves Aspen / Aspen, Colorado to ASE", () => {
    expect(lookupLocalIataPlace("Aspen")?.iataCode).toBe("ASE");
    expect(lookupLocalIataPlace("Aspen, Colorado")?.iataCode).toBe("ASE");
    expect(lookupLocalIataPlace("ASE")?.iataCode).toBe("ASE");
    expect(lookupLocalIataPlace("Aspen")?.airportCodes).toEqual(["ASE"]);
  });

  it("resolves Mexico City / CDMX / MEX to MEX", () => {
    expect(lookupLocalIataPlace("Mexico City")?.iataCode).toBe("MEX");
    expect(lookupLocalIataPlace("Mexico City, Mexico")?.iataCode).toBe("MEX");
    expect(lookupLocalIataPlace("CDMX")?.iataCode).toBe("MEX");
    expect(lookupLocalIataPlace("MEX")?.iataCode).toBe("MEX");
    expect(lookupLocalIataPlace("Mexico City")?.type).toBe("city");
  });

  it("returns null for unknown places", () => {
    expect(lookupLocalIataPlace("Somewhere warm")).toBeNull();
  });
});
