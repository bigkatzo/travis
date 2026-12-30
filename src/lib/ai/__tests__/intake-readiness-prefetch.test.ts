
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyTripProfile, type TripProfile } from "@/lib/ai/trip-profile";
import { intakeReadiness } from "@/lib/ai/engagement";
import { nextEngagementState } from "@/lib/ai/intake-categories";
import {
  alignPlanWithPrefetch,
  claimPrefetch,
  finalizePrefetchedBuild,
  loadCategoryStores,
  loadPrefetchSnapshot,
  runIntakePrefetch,
} from "@/lib/ai/intake-prefetch";
import { decisionCandidates, prepareOptions, type SearchData } from "@/lib/ai/option-analysis";
import { markInsightAsked, syncDecisionInsights } from "@/lib/ai/decision-insights";
import { __resetCacheForTests } from "@/lib/cache/redis";
import { readPrefetch, withPrefetchContext } from "@/lib/cache/intake-prefetch-cache";
import { runSearchOrchestrator } from "@/lib/ai/search-orchestrator";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";

const llm = vi.hoisted(() => ({ calls: [] as Array<{ system: string; prompt: string }> }));

vi.mock("@/lib/ai/gateway", async (original) => {
  const actual = await (original as <T>() => Promise<T>)<typeof import("@/lib/ai/gateway")>();
  return {
    ...actual,
    generateStructured: vi.fn(async (input: { system: string; prompt: string }) => {
      llm.calls.push({ system: input.system, prompt: input.prompt });
      let object: unknown;
      if (input.prompt.includes("\nFLIGHTS\n")) {
        const ids = [...input.prompt.matchAll(/^id=(f\d+|s\d+)\|/gm)].map((m) => m[1]!);
        const first = JSON.parse(input.prompt.split("\nFLIGHTS\n")[0]!);
        object = {
          selected: [
            ...ids.filter((id) => id.startsWith("f")).slice(0, 10),
            ...ids.filter((id) => id.startsWith("s")).slice(0, 10),
            "f9999",
          ].map((id, i) => ({ id, fit: 100 - i, reason: "Selected from the supplied options" })),
          insights: (first.decisionCandidates || []).slice(0, 3).map((c: { id: string }) => ({ id: c.id, priority: 3 })),
        };
      } else {
        const parsed = JSON.parse(input.prompt);
        object = {
          picks: (parsed.options as Array<{ id: string; category: string }>)
            .filter((o, i, all) => all.slice(0, i).filter((p) => p.category === o.category).length < 3)
            .map((o) => ({ id: o.id, reason: "Curated for this traveler" })),
        };
      }
      return { object, model: "mock", latencyMs: 0, usage: { inputTokens: undefined, outputTokens: undefined }, costMicrocents: 0, attempts: [] };
    }),
  };
});

type Msg = { role: "user" | "assistant"; content: string };
function dialog(...turns: string[]): Msg[] {
  return turns.map((content, i) => ({ role: i % 2 === 0 ? "user" : "assistant", content }));
}

function baseProfile(overrides: Partial<TripProfile> = {}): TripProfile {
  const p = createEmptyTripProfile();
  return {
    ...p,
    destination: "Lisbon",
    destinations: ["Lisbon"],
    ...overrides,
    attendees: { ...p.attendees, ...(overrides.attendees || {}) },
  };
}

function evaluate(p: TripProfile, messages: Msg[]) {
  const profile = { ...p, ...nextEngagementState(p, messages) };
  return { profile, readiness: intakeReadiness(profile, messages) };
}

const portugal = dialog(
  "Going to Portugal",
  "Where are you flying from?",
  "Mexico City",
  "How long are you staying?",
  "6 days",
  "Which cities?",
  "Lisbon",
);

const complete = [
  ...dialog(
    "Going to Lisbon from Mexico City",
    "Who is coming?",
    "me and my 3 friends",
    "How long?",
    "6 nights",
    "When?",
    "March 5 to March 11, 2027",
  ),
];

function tripProfile(overrides: Partial<TripProfile> = {}) {
  return baseProfile({
    origin: "Mexico City",
    origins: ["Mexico City"],
    dates: { start: "2027-03-05", end: "2027-03-11", nights: 6, flexibility: "strict" },
    attendees: { travelerCount: 4, childrenAges: [] },
    ...overrides,
  });
}

describe("intake readiness", () => {
  it("keeps asking about people and details after the Portugal logistics messages", () => {
    const { profile, readiness } = evaluate(baseProfile({ origin: "Mexico City", dates: { label: "2027", nights: 6 }, attendees: { travelerCount: 1, childrenAges: [] } }), portugal);
    expect(profile.engagement?.level).not.toBe("low");
    expect(readiness.nextAction).toBe("ask_required");
    expect(readiness.missing).toEqual(expect.arrayContaining(["party", "dates"]));
    expect(readiness.prefetch).toEqual({ flights: false, stays: false });
  });

  it("treats a flight-only request as partial and still requires dates and party size", () => {
    const messages = dialog("Going to Lisbon", "What would you like help with?", "nah i only care about the flight");
    const { profile, readiness } = evaluate(baseProfile(), messages);
    expect(profile.engagement?.score).toBe(0);
    expect(profile.intakeScope?.mode).toBe("partial");
    expect(readiness.missing).toContain("dates");
    expect(readiness.missing).toContain("party");

    const flight = tripProfile({ origin: "Mexico City" });
    const clean = [
      { role: "user" as const, content: "Going to Lisbon from Mexico City with 3 friends, March 5 to March 11, 2027" },
      { role: "assistant" as const, content: "What are you hoping to do there?" },
      { role: "user" as const, content: "nah i only care about the flight" },
    ];
    const done = evaluate(flight, clean);
    expect(done.readiness.missing).toEqual([]);
    expect(done.readiness.nextAction).toBe("confirm_build");
  });

  it("asks a talkative group more curation questions and does not build until confirmed", () => {
    const messages = dialog(
      "Going to Lisbon from Mexico City with 3 friends, March 5 to March 11, 2027",
      "What's the occasion?",
      "It's my friend's birthday! We love seafood, museums and nightlife!",
    );
    const { readiness } = evaluate(tripProfile(), messages);
    expect(readiness.nextAction).toBe("ask_curation");

    const advice = evaluate(tripProfile(), [...messages, { role: "assistant", content: "What food do you enjoy?" }, { role: "user", content: "You take the lead" }]);
    expect(advice.readiness.nextAction).not.toBe("build");

    const confirmed = [
      ...messages,
      { role: "assistant" as const, content: "Want me to build it?" },
      { role: "user" as const, content: "yes" },
    ];
    expect(evaluate(tripProfile(), confirmed).readiness.nextAction).toBe("build");
  });

  it("never builds without dates, even when asked to just build it", () => {
    const messages = dialog(
      "Going to Lisbon from Mexico City with 3 friends for 6 nights",
      "When would you like to go?",
      "just build it",
    );
    const { readiness } = evaluate(tripProfile({ dates: { nights: 6 } }), messages);
    expect(readiness.nextAction).toBe("ask_required");
    expect(readiness.missing).toContain("dates");
  });

  it("skips optional curation for an explicit build and goes to low engagement after repeated dismissals", () => {
    const build = [...complete, { role: "assistant" as const, content: "What is the occasion?" }, { role: "user" as const, content: "just build it" }];
    expect(evaluate(tripProfile(), build).readiness.nextAction).toBe("build");

    const dismissed = [
      ...complete,
      { role: "assistant" as const, content: "What is the occasion?" },
      { role: "user" as const, content: "not sure" },
      { role: "assistant" as const, content: "What food do you like?" },
      { role: "user" as const, content: "whatever" },
    ];
    const result = evaluate(tripProfile(), dismissed);
    expect(result.profile.engagement?.score).toBe(0);
    expect(result.readiness.nextAction).toBe("confirm_build");
  });

  it("accepts a proposed date only after the traveler confirms it and counts couples correctly", () => {
    const messages = dialog(
      "Going to Lisbon from Mexico City",
      "Who is coming?",
      "we're 2 couples",
      "Would March 5 to March 11, 2027 work for you?",
    );
    expect(evaluate(baseProfile({ origin: "Mexico City" }), messages).readiness.missing).toContain("dates");
    const accepted = [...messages, { role: "user" as const, content: "yes, works" }];
    const r = evaluate(baseProfile({ origin: "Mexico City" }), accepted).readiness;
    expect(r.required.dates).toBe(true);
    expect(r.partySize).toBe(4);
  });
});

describe("progressive search prefetch", () => {
  const requests: Array<{ kind: string; body: Record<string, any> }> = [];
  const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });

  beforeEach(() => {
    __resetCacheForTests();
    requests.length = 0;
    llm.calls.length = 0;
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
        requests.push({ kind: "place", body: {} });
        return json({ data: [{ type: "city", name: mexico ? "Mexico City" : "Lisbon", iata_code: mexico ? "MEX" : "LIS", iata_country_code: mexico ? "MX" : "PT", latitude: mexico ? 19.4 : 38.7, longitude: mexico ? -99.1 : -9.1, airports: [] }] });
      }
      if (url.pathname.endsWith("/data/places")) {
        const q = url.searchParams.get("textQuery") || "";
        requests.push({ kind: "place", body: {} });
        return json({ data: [{ placeId: /mexico/i.test(q) ? "mx" : "lis", displayName: /mexico/i.test(q) ? "Mexico City" : "Lisbon" }] });
      }
      if (url.pathname.endsWith("/air/offer_requests")) {
        requests.push({ kind: "flight", body });
        const slices = body.data.slices as Array<{ origin: string; destination: string; departure_date: string }>;
        const nonstopOnly = body.data.max_connections === 0;
        const offers = [0, 1, 1].filter((_v, i) => !nonstopOnly || i === 0).map((stop, i) => ({
          id: "off_" + slices[0]!.departure_date + "_" + i,
          total_amount: String(stop === 0 ? 1200 : 800),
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
        requests.push({ kind: "stay", body });
        const offset = Number(body.offset || 0);
        const count = body.aiSearch ? 1 : offset === 0 ? 200 : 5;
        const data = Array.from({ length: count }, (_, i) => ({
          hotelId: "h" + (offset + i),
          roomTypes: [{
            offerId: "rate-" + (offset + i),
            offerRetailRate: { amount: 500 + offset + i, currency: body.currency },
            rates: [{ name: "Double", boardType: "BI", cancellationPolicies: { refundableTag: "RFN" } }],
          }],
        }));
        return json({
          data,
          hotels: data.map((d, i) => ({ id: d.hotelId, name: "Hotel " + d.hotelId, address: i % 2 ? "Alfama, Lisbon" : "Baixa, Lisbon", city_name: "Lisbon", stars: 4, rating: 8.8 })),
        });
      }
      if (url.pathname.endsWith("/data/hotels") || url.pathname.includes("/data/")) {
        requests.push({ kind: "other", body });
        return json({ data: [] });
      }
      throw new Error("Unexpected test request: " + url.pathname);
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("stores full results, reranks from cache when preferences change, and reuses searches at build", async () => {
    const id = randomUUID();
    let messages = complete;
    const initial = evaluate(tripProfile({ prefetchId: id, vibe: "boutique", preferredArea: "Alfama" }), messages);
    expect(initial.readiness.prefetch).toEqual({ flights: true, stays: true });

    await runIntakePrefetch({ id, ...initial, messages });
    // The test conversation and profile are the only inputs.
    const stores = await loadCategoryStores(id);
    expect(stores.flights?.entries.length).toBeGreaterThan(0);
    expect(stores.stays?.entries.length).toBeGreaterThan(0);

    const mainStay = stores.stays!.entries.find((e) => !(e.input as { aiSearch?: string }).aiSearch)!;
    const stored = await readPrefetch<{ data: unknown[] }>(mainStay.key);
    expect(stored?.data).toHaveLength(205);
    expect(requests.some((r) => r.kind === "stay" && r.body.limit === 200 && r.body.offset === 200)).toBe(true);

    const snapshot = await loadPrefetchSnapshot(id);
    expect(snapshot?.analysis?.curated.length).toBeGreaterThan(0);
    expect(snapshot?.analysis?.selected.some((s) => s.id === "f9999")).toBe(false);
    expect(snapshot?.analysis?.insights.length).toBeGreaterThan(0);
    expect(snapshot?.analysis?.insights.find((i) => i.topic === "nonstop")?.facts).toMatchObject({
      nonstopPrice: 1200,
      connectingPrice: 800,
      difference: 400,
    });

    const searches = () => requests.filter((r) => r.kind === "flight" || r.kind === "stay").length;
    const firstSearches = searches();
    const firstLlm = llm.calls.length;

    // An unchanged turn does not repeat provider or model calls.
    await runIntakePrefetch({ id, ...initial, messages });
    expect(searches()).toBe(firstSearches);
    expect(llm.calls.length).toBe(firstLlm);

    // A new preference reruns analysis against cached data.
    messages = [...complete, { role: "assistant", content: "Any airline you avoid?" }, { role: "user", content: "I prefer refundable rates" }];
    const changed = evaluate(tripProfile({ prefetchId: id, vibe: "boutique", preferredArea: "Alfama", mustNots: ["TAP Air Portugal"] }), messages);
    await runIntakePrefetch({ id, ...changed, messages });
    expect(searches()).toBe(firstSearches);
    expect(llm.calls.length).toBeGreaterThan(firstLlm);
    expect((await loadPrefetchSnapshot(id))?.analysis?.counts.flights.eligible).toBe(0);

    // Restore the original preferences for the build and reuse the same cache.
    messages = complete;
    await runIntakePrefetch({ id, ...initial, messages });
    expect(await claimPrefetch(id, "user-1")).toBe(true);
    expect(await claimPrefetch(id, "user-2")).toBe(false);

    const currentStores = await loadCategoryStores(id);
    const finalPlan = structuredClone(currentStores.flights!.plan);
    finalPlan.party.rooms = [{ adults: 4, children: [] }];
    const aligned = alignPlanWithPrefetch(finalPlan, currentStores);
    await withPrefetchContext(id, "build", async (context) => {
      const result = await runSearchOrchestrator(aligned, { skipActivities: true });
      const final = await finalizePrefetchedBuild({
        context,
        result,
        profile: initial.profile,
        stores: currentStores,
        reuseSnapshot: await loadPrefetchSnapshot(id),
      });
      expect(context.hits).toBeGreaterThan(0);
      expect(final.reusedAnalysis).toBe(true);
      expect(result.recommendations.flights.best_overall.length).toBeGreaterThan(0);
      expect(result.recommendations.stays.best_overall[0]?.whyThisPick).toBe("Curated for this traveler");
    });
    // The build may request map pins; the main inventory searches come from the cache.
    const newSearches = requests.filter((r) => r.kind === "flight" || r.kind === "stay").slice(firstSearches);
    expect(newSearches).toHaveLength(0);

    // Changing locked dates creates a new search.
    const movedMessages: Msg[] = [...complete.slice(0, -1), { role: "user", content: "March 12 to March 18, 2027" }];
    const moved = evaluate(tripProfile({
      prefetchId: id,
      vibe: "boutique",
      preferredArea: "Alfama",
      dates: { start: "2027-03-12", end: "2027-03-18", nights: 6, flexibility: "strict" },
    }), movedMessages);
    await runIntakePrefetch({ id, ...moved, messages: movedMessages });
    expect(searches()).toBeGreaterThan(firstSearches);
  }, 30_000);

  it("removes duplicate, expired and explicitly excluded options without trimming the rest", () => {
    const flight = (id: string, key: string, price: number, airline = "TAP", expiresAt: string | null = null) => ({
      id,
      totalAmount: String(price),
      totalCurrency: "USD",
      expiresAt,
      airline: { iataCode: airline.slice(0, 2).toUpperCase(), name: airline },
      cabinClass: "economy",
      conditions: { refundBeforeDeparture: null, changeBeforeDeparture: null },
      slices: [{ origin: "MEX", destination: "LIS", duration: "PT10H", stops: 0, comparisonKey: key, segments: [] }],
    }) as unknown as NormalizedFlightOffer;
    const flights = Array.from({ length: 300 }, (_, i) => flight("o" + i, "k" + i, 100 + i));
    flights.push(flight("dup", "k0", 90));
    flights.push(flight("expired", "expired", 50, "TAP", "2020-01-01T00:00:00Z"));
    flights.push(flight("avoided", "avoided", 60, "Ryanair"));
    const data: SearchData = { flights, stays: [] };
    const prepared = prepareOptions(data, tripProfile({ mustNots: ["Ryanair"] }));
    expect(prepared.flights).toHaveLength(300);
    expect(prepared.flights.some((f) => f.id === "dup")).toBe(true);
    expect(prepared.flights.some((f) => f.id === "expired" || f.id === "avoided")).toBe(false);
    expect(data.flights).toHaveLength(303);
  });

  it("asks one insight at a time, waits between insights, and records the answer", async () => {
    const messages = [
      ...complete,
      { role: "assistant" as const, content: "What's the occasion?" },
      { role: "user" as const, content: "birthday for my friend" },
      { role: "assistant" as const, content: "What interests do you share?" },
      { role: "user" as const, content: "museums" },
    ];
    const profile = tripProfile({
      engagement: { score: 2, level: "medium", signals: [] },
      decisionInsights: [
        { id: "nonstop", topic: "nonstop", facts: { difference: 400, currency: "USD" }, optionIds: [], priority: 3, status: "unasked" },
        { id: "area", topic: "area", facts: { hotelsInArea: 2 }, optionIds: [], priority: 2, status: "unasked" },
      ],
    });
    const first = intakeReadiness(profile, messages);
    expect(first.nextAction).toBe("ask_insight");
    expect(first.insight?.id).toBe("nonstop");

    const excited = [...messages.slice(0, -1), { role: "user" as const, content: "I love museums!" }];
    expect(intakeReadiness(profile, excited).nextAction).not.toBe("ask_insight");

    const asked = markInsightAsked(profile.decisionInsights!, first, "Is a nonstop worth 400 USD more?", messages);
    expect(asked[0]?.status).toBe("asked");
    const answeredMessages = [...messages, { role: "assistant" as const, content: "Is a nonstop worth 400 USD more?" }, { role: "user" as const, content: "I'll take the cheaper connection" }];
    const answered = syncDecisionInsights({ ...profile, decisionInsights: asked }, { insights: profile.decisionInsights } as any, answeredMessages);
    expect(answered[0]).toMatchObject({ status: "answered", answer: "I'll take the cheaper connection" });
    expect(intakeReadiness({ ...profile, decisionInsights: answered }, answeredMessages).nextAction).not.toBe("ask_insight");

    const later = [...answeredMessages, { role: "assistant" as const, content: "What food do you enjoy?" }, { role: "user" as const, content: "seafood" }];
    expect(intakeReadiness({ ...profile, decisionInsights: answered }, later).insight?.id).toBe("area");
  });
});

describe("decision insight accuracy", () => {
  it("does not invent a nonstop premium or claim an area has no hotels when its location is only in descriptions", () => {
    const flight = (id: string, price: number, stops: number) => ({
      id,
      totalAmount: String(price),
      totalCurrency: "USD",
      expiresAt: null,
      airline: { iataCode: "TP", name: "TAP" },
      cabinClass: "economy",
      conditions: { refundBeforeDeparture: null, changeBeforeDeparture: null },
      slices: [{ origin: "MEX", destination: "LIS", duration: "PT10H", stops, comparisonKey: id, segments: [] }],
    }) as unknown as NormalizedFlightOffer;
    const stay = (hotelId: string, price: number, description: string) => ({
      stay: {
        hotelId,
        name: "Hotel " + hotelId,
        address: "Rua de Sao Pedro, Lisbon",
        city: "Lisbon",
        description,
        currency: "USD",
        rates: [{ totalAmount: price, currency: "USD" }],
      },
      checkin: "2027-03-05",
      checkout: "2027-03-11",
    }) as unknown as SearchData["stays"][number];
    const profile = tripProfile({ preferredArea: "Alfama" });
    const data: SearchData = {
      flights: [flight("direct", 1200, 0), flight("connecting", 2700, 2)],
      stays: [
        stay("inside", 900, "Located in the historic Alfama neighborhood."),
        stay("nearby", 500, "A short walk from Alfama."),
      ],
    };
    const candidates = decisionCandidates(prepareOptions(data, profile), profile);
    expect(candidates.some((c) => c.topic === "nonstop")).toBe(false);
    expect(candidates.find((c) => c.topic === "area")?.facts).toMatchObject({
      hotelsListingArea: 1,
      hotelsNotListingArea: 1,
      cheapestInArea: 900,
      cheapestOutsideArea: 500,
    });

    const unknown = { ...data, stays: [stay("unknown", 500, ""), stay("unknown2", 600, "")] };
    expect(decisionCandidates(prepareOptions(unknown, profile), profile).some((c) => c.topic === "area")).toBe(false);
  });
});
