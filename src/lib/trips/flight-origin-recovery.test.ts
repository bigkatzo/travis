import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractProfilePatchFromText } from "@/lib/ai/intake-chat";
import { createEmptyTripProfile } from "@/lib/ai/trip-profile";
import { dropDestinationAsOrigin } from "@/lib/ai/origin-intent";
import { searchFlights, searchMultiCityFlights, type FlightSearchInput } from "@/lib/providers/duffel";
import { providerFetch } from "@/lib/providers/http";
import { SAME_AIRPORT_ERROR, summarizeFlightSearch } from "@/lib/trips/flight-search-status";

const msg = (...texts: string[]) => texts.map((content) => ({ role: "user", content }));

describe("departure city during intake", () => {
  it("does not treat working remotely from the destination as a departure city", () => {
    const patch = extractProfilePatchFromText(
      "Spending a month working remotely from Lisbon with good Wi-Fi and coworking",
      createEmptyTripProfile(),
    );
    expect(patch.origin).toBeUndefined();
    expect(patch.origins).toBeUndefined();
  });

  it("keeps a real departure city after a remote-work phrase", () => {
    const patch = extractProfilePatchFromText(
      "Working remotely from Lisbon, flying from Mexico City",
      createEmptyTripProfile(),
    );
    expect(patch.origin).toBe("Mexico City");
    expect(extractProfilePatchFromText("Trip to Paris from Madrid", createEmptyTripProfile()).origin).toBe("Madrid");
  });

  it("drops a model-inferred origin that matches the destination and keeps other origins", () => {
    const messages = msg("A month in Porto with friends");
    const bad = { origin: "Porto", origins: ["Porto"], destination: "Porto, Portugal" };
    expect(dropDestinationAsOrigin(bad, messages)).toMatchObject({ origin: undefined, origins: [] });
    const group = { origin: "Porto", origins: ["Porto", "Madrid"], destination: "Porto" };
    expect(dropDestinationAsOrigin(group, messages)).toMatchObject({ origin: "Madrid", origins: ["Madrid"] });
    const valid = { origin: "Madrid", origins: ["Madrid"], destination: "Porto" };
    expect(dropDestinationAsOrigin(valid, messages)).toBe(valid);
    expect(dropDestinationAsOrigin(bad, msg("Flying from Porto"))).toBe(bad);
  });
});

describe("flight search recovery", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv("DUFFEL_API_KEY", "test-placeholder");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const input = (origin: string, destination: string) => ({
    slices: [{ origin, destination, departureDate: "2027-03-01" }],
    passengers: [{ type: "adult" }],
    cabinClass: "economy",
  }) as FlightSearchInput;

  it("never sends the same airport as origin and destination to Duffel", async () => {
    await expect(searchFlights(input("LIS", "lis"))).rejects.toThrow(SAME_AIRPORT_ERROR);
    await expect(searchMultiCityFlights(input("LIS", "LIS"))).rejects.toThrow(SAME_AIRPORT_ERROR);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(summarizeFlightSearch([{ provider: "duffel", status: "error", error: SAME_AIRPORT_ERROR }], 0))
      .toEqual({ status: "skipped", message: "Choose a departure city to see flights." });
  });

  it("retries transient server and network errors for a flight search", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { offers: [] } }), { status: 200 }));
    await expect(searchFlights(input("MEX", "OPO"))).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry invalid requests or requests without a retry policy", async () => {
    fetchMock.mockImplementation(async () => new Response(
      JSON.stringify({ errors: [{ code: "invalid_request" }] }), { status: 422 },
    ));
    await expect(searchFlights(input("JFK", "OPO"))).rejects.toThrow("duffel HTTP 422");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response("error", { status: 503 }));
    await expect(providerFetch({ provider: "duffel", url: "https://example.test/orders", method: "POST", timeoutMs: 1000 }))
      .rejects.toThrow("duffel HTTP 503");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Edit trip on the Summary hero", () => {
  const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
  const app = read("public/plan/app.js");

  it("adds the entry inside the hero only when the host allows editing", () => {
    const start = app.indexOf("function summaryEditTripOpener()");
    const end = app.indexOf('window.addEventListener("travis:edit-trip-ready"');
    const source = app.slice(start, end);
    const open = vi.fn();
    const run = (frameElement: unknown, embedded = true) => {
      const window: Record<string, unknown> = { frameElement };
      window.parent = embedded ? {} : window;
      return vm.runInNewContext(source + "\nsummaryEditTripOpener()", { window });
    };
    expect(run({ travisOpenEditTrip: open })).toBe(open);
    expect(run({})).toBeNull();
    expect(run(null, false)).toBeNull();

    const hero = app.slice(app.indexOf('<article class="home-hero"'), app.indexOf('<div class="home-bento">'));
    expect(hero).toContain("summaryEditTripOpener()");
    expect(hero).toContain('id="homeEditTripBtn"');
  });

  it("removes the floating button and keeps the existing editor", () => {
    const embed = read("src/components/app/PlanWorkspaceEmbed.tsx");
    expect(embed).not.toContain(">Edit trip</button>");
    expect(embed).not.toMatch(/<button[\s\S]*Edit trip[\s\S]*<\/button>/);
    expect(embed).toContain("<EditTripSheet");
    expect(embed).toMatch(/if \(canEdit\) frame\.travisOpenEditTrip/);
  });
});
