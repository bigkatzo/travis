import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyTripProfile, type TripProfile } from "@/lib/ai/trip-profile";
import { intakeReadiness } from "@/lib/ai/engagement";
import { nextEngagementState } from "@/lib/ai/intake-categories";
import { loadPrefetchSnapshot, runIntakePrefetch } from "@/lib/ai/intake-prefetch";
import { analyzeOptions, prescreenRows, ANALYSIS_PRESCREEN_LIMIT, type SearchData } from "@/lib/ai/option-analysis";
import { analysisPreferences, preferenceDelta } from "@/lib/ai/query-gate";
import { __resetCacheForTests } from "@/lib/cache/redis";
import { recommendationsToExploreItems } from "@/lib/trips/explore-persist";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";

const llm = vi.hoisted(() => ({ calls: 0 }));

vi.mock("@/lib/ai/gateway", async (original) => {
  const actual = await (original as <T>() => Promise<T>)<typeof import("@/lib/ai/gateway")>();
  return {
    ...actual,
    generateStructured: vi.fn(async (input: { prompt: string }) => {
      llm.calls += 1;
      let object: unknown;
      if (input.prompt.includes("\nFLIGHTS\n")) {
        const ids = [...input.prompt.matchAll(/^id=(f\d+|s\d+)\|/gm)].map((m) => m[1]!);
        object = {
          selected: ids.slice(0, 20).map((id, i) => ({ id, fit: 100 - i, reason: "Selected from the supplied options" })),
          insights: [],
        };
      } else {
        const parsed = JSON.parse(input.prompt);
        object = { picks: (parsed.options as Array<{ id: string }>).slice(0, 3).map((o) => ({ id: o.id, reason: "Curated for this traveler" })) };
      }
      return { object, model: "mock", latencyMs: 0, usage: { inputTokens: 1000, outputTokens: 200 }, costMicrocents: 1000, attempts: [] };
    }),
  };
});

type Msg = { role: "user" | "assistant"; content: string };
const complete: Msg[] = [
  { role: "user", content: "Going to Lisbon from Mexico City" },
  { role: "assistant", content: "Who is coming?" },
  { role: "user", content: "me and my 3 friends" },
  { role: "assistant", content: "How long?" },
  { role: "user", content: "6 nights" },
  { role: "assistant", content: "When?" },
  { role: "user", content: "March 5 to March 11, 2027" },
];

function tripProfile(overrides: Partial<TripProfile> = {}): TripProfile {
  const p = createEmptyTripProfile();
  return {
    ...p,
    destination: "Lisbon",
    destinations: ["Lisbon"],
    origin: "Mexico City",
    origins: ["Mexico City"],
    dates: { start: "2027-03-05", end: "2027-03-11", nights: 6, flexibility: "strict" },
    attendees: { travelerCount: 4, childrenAges: [] },
    vibe: "boutique",
    preferredArea: "Alfama",
    ...overrides,
  };
}

function evaluate(p: TripProfile, messages: Msg[]) {
  const profile = { ...p, ...nextEngagementState(p, messages) };
  return { profile, readiness: intakeReadiness(profile, messages) };
}

describe("query gate and analysis cost governor", () => {
  const requests: Array<{ kind: string }> = [];
  const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });

  beforeEach(() => {
    __resetCacheForTests();
    requests.length = 0;
    llm.calls = 0;
    vi.stubEnv("DUFFEL_API_KEY", "test-duffel");
    vi.stubEnv("NUITEE_API_KEY", "test-nuitee");
    vi.stubEnv("TRAVALA_API_KEY", "");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("KV_REST_API_URL", "");
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "");
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "");
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url.pathname.endsWith("/places/suggestions")) {
        const q = url.searchParams.get("query") || "";
        const mexico = /mexico/i.test(q);
        return json({ data: [{ type: "city", name: mexico ? "Mexico City" : "Lisbon", iata_code: mexico ? "MEX" : "LIS", iata_country_code: mexico ? "MX" : "PT", latitude: mexico ? 19.4 : 38.7, longitude: mexico ? -99.1 : -9.1, airports: [] }] });
      }
      if (url.pathname.endsWith("/data/places")) {
        const q = url.searchParams.get("textQuery") || "";
        return json({ data: [{ placeId: /mexico/i.test(q) ? "mx" : "lis", displayName: /mexico/i.test(q) ? "Mexico City" : "Lisbon" }] });
      }
      if (url.pathname.endsWith("/air/offer_requests")) {
        requests.push({ kind: "flight" });
        const slices = body.data.slices as Array<{ origin: string; destination: string; departure_date: string }>;
        const offers = [0, 1, 1].map((stop, i) => ({
          id: "off_" + slices[0]!.departure_date + "_" + i,
          total_amount: String(stop === 0 ? 1200 : 800 + i),
          total_currency: "USD",
          expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
          owner: { iata_code: "TP", name: "TAP Air Portugal" },
          conditions: { refund_before_departure: { allowed: false } },
          slices: slices.map((s, si) => {
            const points = stop ? [s.origin, "MAD", s.destination] : [s.origin, s.destination];
            return {
              id: "sl_" + si,
              origin: { iata_code: s.origin },
              destination: { iata_code: s.destination },
              duration: stop ? "PT14H" : "PT10H",
              comparison_key: s.departure_date + "-" + s.origin + "-" + stop,
              segments: points.slice(0, -1).map((from, j) => ({
                id: "seg_" + si + "_" + j,
                origin: { iata_code: from },
                destination: { iata_code: points[j + 1] },
                departing_at: s.departure_date + "T09:00:00",
                arriving_at: s.departure_date + "T20:00:00",
                duration: "PT5H",
                marketing_carrier: { iata_code: "TP" },
                stops: [],
                passengers: [],
              })),
            };
          }),
        }));
        return json({ data: { offers } });
      }
      if (url.pathname.endsWith("/hotels/rates")) {
        requests.push({ kind: "stay" });
        const data = Array.from({ length: 12 }, (_, i) => ({
          hotelId: "h" + i,
          roomTypes: [{
            offerId: "rate-" + i,
            offerRetailRate: { amount: 500 + i, currency: body.currency },
            rates: [{ name: "Double", boardType: "BI", cancellationPolicies: { refundableTag: "RFN" } }],
          }],
        }));
        return json({ data, hotels: data.map((d, i) => ({ id: d.hotelId, name: "Hotel " + d.hotelId, address: i % 2 ? "Alfama, Lisbon" : "Baixa, Lisbon", city_name: "Lisbon", stars: 4, rating: 8.8 })) });
      }
      if (url.pathname.includes("/data/")) return json({ data: [] });
      throw new Error("Unexpected test request: " + url.pathname);
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("small talk, a repeated ask and a wording-only change trigger zero provider and analysis calls", async () => {
    const id = randomUUID();
    const base = evaluate(tripProfile({ prefetchId: id }), complete);
    expect(base.readiness.prefetch).toEqual({ flights: true, stays: true });
    await runIntakePrefetch({ id, ...base, messages: complete });
    const first = (await loadPrefetchSnapshot(id))?.analysis;
    expect(first?.curated.length).toBeGreaterThan(0);
    const searches = requests.length;
    const calls = llm.calls;
    expect(searches).toBeGreaterThan(0);
    expect(calls).toBeGreaterThan(0);

    const turns: Msg[][] = [
      // small talk
      [...complete, { role: "assistant", content: "Anything else?" }, { role: "user", content: "haha nice, thanks!" }],
      // repeated ask
      [...complete, { role: "assistant", content: "Anything else?" }, { role: "user", content: "Going to Lisbon from Mexico City" }],
      // wording and casing only
      [...complete, { role: "assistant", content: "Anything else?" }, { role: "user", content: "we are going to LISBON, from mexico city!!" }],
    ];
    for (const messages of turns) {
      const turn = evaluate(tripProfile({ prefetchId: id }), messages);
      await runIntakePrefetch({ id, ...turn, messages });
      expect(requests.length).toBe(searches);
      expect(llm.calls).toBe(calls);
    }
  }, 30_000);

  it("a burst of messages runs the prefetch once", async () => {
    const id = randomUUID();
    const base = evaluate(tripProfile({ prefetchId: id }), complete);
    await Promise.all([
      runIntakePrefetch({ id, ...base, messages: complete }),
      runIntakePrefetch({ id, ...base, messages: [...complete, { role: "assistant", content: "ok" }, { role: "user", content: "cool" }] }),
      runIntakePrefetch({ id, ...base, messages: [...complete, { role: "assistant", content: "ok" }, { role: "user", content: "sounds good" }] }),
    ]);
    const flightSearches = requests.filter((r) => r.kind === "flight").length;
    expect(flightSearches).toBeGreaterThan(0);
    // One analysis run: chunk calls plus one curation call.
    expect(llm.calls).toBeLessThanOrEqual(3);
    const before = requests.length;
    await runIntakePrefetch({ id, ...base, messages: complete });
    expect(requests.length).toBe(before);
  }, 30_000);

  it("classifies preference deltas and ignores chat wording", () => {
    const p = tripProfile();
    const a = analysisPreferences(p, "hello there");
    expect(analysisPreferences(p, "HELLO there, thanks!!")).toEqual(a);
    expect(preferenceDelta(a, analysisPreferences(tripProfile({ vibe: "party" }), ""))).toBe("trivial");
    expect(preferenceDelta(a, analysisPreferences(tripProfile({ mustNots: ["TAP"] }), ""))).toBe("material");
    expect(preferenceDelta(a, analysisPreferences(p, "no layovers please"))).toBe("material");
  });

  it("caps analysis at two chunks per category after a deterministic pre-screen", async () => {
    const rows = Array.from({ length: 1400 }, (_, i) => ({ key: "f" + i, id: "f" + i, category: "flights" as const, price: 100 + i, currency: "USD", line: "", fields: {} }));
    const screened = prescreenRows(rows as never);
    expect(screened.length).toBe(ANALYSIS_PRESCREEN_LIMIT);
    expect(prescreenRows(rows as never)).toEqual(screened);

    const flights = Array.from({ length: 1400 }, (_, i) => ({
      id: "off_" + i,
      totalAmount: String(300 + i),
      totalCurrency: "USD",
      cabinClass: "economy",
      stops: i % 3,
      airline: { name: "TAP Air Portugal", iataCode: "TP" },
      conditions: { refundBeforeDeparture: { allowed: false } },
      slices: [{ origin: "MEX", destination: "LIS", stops: i % 3, duration: "PT12H", comparisonKey: "k" + i, segments: [{ departingAt: "2027-03-05T09:00:00", arrivingAt: "2027-03-05T20:00:00", marketingCarrier: "TP" }] }],
    })) as unknown as NormalizedFlightOffer[];
    const data: SearchData = { flights, stays: [] };
    llm.calls = 0;
    const result = await analyzeOptions({ id: randomUUID(), lockedHash: "L1", data, profile: tripProfile(), userText: "" });
    expect(llm.calls).toBeLessThanOrEqual(3);
    expect(result.counts.flights.analyzed).toBeLessThanOrEqual(ANALYSIS_PRESCREEN_LIMIT);
  });

  it("stops new analysis once the trip's metered spend reaches its budget", async () => {
    const id = randomUUID();
    const flights = Array.from({ length: 5 }, (_, i) => ({
      id: "off_" + i,
      totalAmount: String(300 + i),
      totalCurrency: "USD",
      cabinClass: "economy",
      stops: 0,
      airline: { name: "TAP Air Portugal", iataCode: "TP" },
      conditions: { refundBeforeDeparture: { allowed: false } },
      slices: [{ origin: "MEX", destination: "LIS", stops: 0, duration: "PT12H", comparisonKey: "k" + i, segments: [{ departingAt: "2027-03-05T09:00:00", arrivingAt: "2027-03-05T20:00:00", marketingCarrier: "TP" }] }],
    })) as unknown as NormalizedFlightOffer[];
    const data: SearchData = { flights, stays: [] };
    const first = await analyzeOptions({ id, lockedHash: "L1", data, profile: tripProfile(), userText: "" });
    expect(first.reused).toBe(false);
    const afterFirst = llm.calls;
    vi.stubEnv("TRAVIS_TRIP_ANALYSIS_BUDGET_MICROCENTS", "1");
    const changed = await analyzeOptions({ id, lockedHash: "L2", data, profile: tripProfile(), userText: "", previous: first });
    expect(llm.calls).toBe(afterFirst);
    expect(changed.reused).toBe(true);
  });

  it("carries AI fit rank and reason into Explore items", () => {
    const offer = {
      id: "off_1", totalAmount: "900", totalCurrency: "USD", cabinClass: "economy", stops: 0,
      airline: { name: "TAP", iataCode: "TP" }, conditions: { refundBeforeDeparture: { allowed: true } },
      slices: [{ origin: "MEX", destination: "LIS", stops: 0, duration: "PT12H", segments: [{ departingAt: "2027-03-05T09:00:00", arrivingAt: "2027-03-05T20:00:00" }] }],
      aiRank: 0, aiReason: "Nonstop at a fair price",
    };
    const plan = {
      origin: { raw: "Mexico City", label: "Mexico City" }, destination: { raw: "Lisbon", label: "Lisbon" },
      dates: { anchorDepart: "2027-03-05", anchorReturn: "2027-03-11", matrix: [{ id: "d0", depart: "2027-03-05", return: "2027-03-11", nights: 6, isAnchor: true, offsetDays: 0 }] },
      party: { travelers: 2, adults: 2, childrenAges: [], rooms: [{ adults: 2, children: [] }] }, currency: "USD",
    };
    const items = recommendationsToExploreItems({
      plan: plan as never,
      recommendations: { flights: { best_overall: [offer], cheapest: [], fastest_nonstop: [], best_refundable_value: [] }, stays: { best_overall: [], cheapest: [], best_refundable_value: [] }, places: [], friendPicks: [] } as never,
      dateMatrix: [],
      advocacyHighlights: [],
    });
    const ui = items.find((i) => i.category === "flight")!.metadata.ui as Record<string, unknown>;
    expect(ui.aiRank).toBe(0);
    expect(ui.aiReason).toBe("Nonstop at a fair price");
  });
});
