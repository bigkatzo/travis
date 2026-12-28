/**
 * Intake-chat route: anonymous credit limit response shape.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MICROCENTS_PER_CENT } from "@/lib/ai/metering";
import { signGuestIdentity } from "@/lib/guest-session";
import {
  ANON_CREDIT_LIMIT_CODE,
  ANON_CREDIT_LIMIT_MESSAGE,
  __resetAnonCreditsForTests,
  __seedAnonCreditForTests,
  resolveAnonCreditIdentity,
} from "@/lib/security/anon-credits";
import { __resetCacheForTests } from "@/lib/cache/redis";
import { __resetIpRateLimitForTests } from "@/lib/security/rate-limit";

const runIntakeChatTurnMock = vi.hoisted(() => vi.fn());

vi.mock("next/server", () => ({
  connection: async () => undefined,
  NextResponse: {
    json: (data: unknown, init?: { status?: number; headers?: HeadersInit }) => {
      const response = Response.json(data, init);
      Object.defineProperty(response, "cookies", {
        value: { set: vi.fn() },
      });
      return response;
    },
  },
}));

vi.mock("@/lib/ai/intake-chat", () => ({
  runIntakeChatTurn: (...args: unknown[]) => runIntakeChatTurnMock(...args),
}));

vi.mock("@/lib/auth", () => ({
  isAuthConfigured: () => true,
  getAuth: () => ({
    api: {
      getSession: async () => null,
    },
  }),
}));

import { POST } from "./route";

function makeRequest(body: unknown, cookie?: string): Request {
  const headers = new Headers({
    "content-type": "application/json",
    "x-forwarded-for": "203.0.113.55",
  });
  if (cookie) headers.set("cookie", `travis_guest=${cookie}`);
  return new Request("http://localhost/api/trips/intake-chat", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("POST /api/trips/intake-chat anonymous credit limit", () => {
  beforeEach(() => {
    __resetAnonCreditsForTests();
    __resetCacheForTests();
    __resetIpRateLimitForTests();
    runIntakeChatTurnMock.mockReset();
    process.env.BETTER_AUTH_SECRET = "test-secret-intake-route";
    delete process.env.TRAVIS_ANON_CREDIT_LIMIT_CENTS;
    delete process.env.TRAVIS_ANON_CREDIT_LIMIT;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  it("returns ANON_CREDIT_LIMIT_REACHED with Log in to continue planning your trip", async () => {
    const guestId = "33333333-3333-4333-8333-333333333333";
    const cookie = signGuestIdentity({ guestId });
    const reqForKey = makeRequest({}, cookie);
    const { identityKey } = resolveAnonCreditIdentity(reqForKey as never);
    await __seedAnonCreditForTests(identityKey, 40 * MICROCENTS_PER_CENT);

    const res = await POST(
      makeRequest(
        {
          messages: [{ role: "user", content: "ski trip with friends" }],
          profile: {},
        },
        cookie,
      ) as never,
    );

    expect(res.status).toBe(402);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe(ANON_CREDIT_LIMIT_CODE);
    expect(json.message).toBe(ANON_CREDIT_LIMIT_MESSAGE);
    expect(json.message).toBe("Log in to continue planning your trip");
    expect(json.requiresAuth).toBe(true);
    expect(runIntakeChatTurnMock).not.toHaveBeenCalled();
  });

  it("allows anonymous turns under the cap and records real spend", async () => {
    runIntakeChatTurnMock.mockResolvedValue({
      assistantMessage: "Sounds fun. Sharing rooms?",
      profile: {},
      profilePatch: {},
      missingFields: ["dates"],
      readyForApproval: false,
      tripBrief: null,
      suggestions: ["We're sharing"],
      meta: {
        usedLlm: true,
        model: "openai/gpt-4o-mini",
        tier: "structured",
        fallbackReason: null,
        latencyMs: 1200,
        costMicrocents: 2_400, // $0.0024 → 0.24¢
      },
    });

    const cookie = signGuestIdentity({
      guestId: "44444444-4444-4444-8444-444444444444",
    });
    const res = await POST(
      makeRequest(
        {
          messages: [{ role: "user", content: "ski trip with 6 friends" }],
          profile: {},
        },
        cookie,
      ) as never,
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.assistantMessage).toContain("Sharing rooms");
    expect(json.anonCredits).toBeTruthy();
    expect(json.anonCredits.usedCents).toBe(0.24);
    expect(json.anonCredits.limitCents).toBe(40);
    expect(json.anonCredits.costCents).toBe(0.24);
    expect(runIntakeChatTurnMock).toHaveBeenCalledOnce();
  });

  it("records 0 spend for local-heuristic turns", async () => {
    runIntakeChatTurnMock.mockResolvedValue({
      assistantMessage: "Where are you flying from?",
      profile: {},
      profilePatch: {},
      missingFields: ["origin"],
      readyForApproval: false,
      tripBrief: null,
      suggestions: ["Tel Aviv"],
      meta: {
        usedLlm: false,
        model: "local-heuristic",
        tier: null,
        fallbackReason: "structured-failed",
        latencyMs: 0,
        costMicrocents: 0,
      },
    });

    const cookie = signGuestIdentity({
      guestId: "55555555-5555-4555-8555-555555555555",
    });
    const res = await POST(
      makeRequest(
        {
          messages: [{ role: "user", content: "beach trip" }],
          profile: {},
        },
        cookie,
      ) as never,
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.anonCredits.usedCents).toBe(0);
    expect(json.anonCredits.costCents).toBe(0);
  });
});
