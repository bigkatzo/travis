/**
 * plan-from-chat: signed-in only (abuse protection / no anon provider spend).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getSessionMock = vi.hoisted(() => vi.fn());
const planFromChatMock = vi.hoisted(() => vi.fn());
const runSearchOrchestratorMock = vi.hoisted(() => vi.fn());

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    connection: async () => undefined,
  };
});

vi.mock("@/lib/auth", () => ({
  isAuthConfigured: () => true,
  getAuth: () => ({
    api: {
      getSession: (...args: unknown[]) => getSessionMock(...args),
    },
  }),
}));

vi.mock("@/lib/ai/plan-from-chat", () => ({
  planFromChat: (...args: unknown[]) => planFromChatMock(...args),
}));

vi.mock("@/lib/ai/search-orchestrator", () => ({
  runSearchOrchestrator: (...args: unknown[]) =>
    runSearchOrchestratorMock(...args),
}));

vi.mock("@/lib/security/rate-limit", () => ({
  RATE_LIMITS: { planFromChat: { name: "plan-from-chat", max: 20, windowMs: 60_000 } },
  enforceIpRateLimit: async () => null,
}));

import { POST } from "./route";

function makeRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/trips/plan-from-chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/trips/plan-from-chat auth gate", () => {
  beforeEach(() => {
    getSessionMock.mockReset();
    planFromChatMock.mockReset();
    runSearchOrchestratorMock.mockReset();
  });

  it("returns 401 for anonymous callers without running providers", async () => {
    getSessionMock.mockResolvedValue(null);

    const res = await POST(
      makeRequest({
        message: "Madrid wedding late May, 7 travelers from Tel Aviv",
        currency: "USD",
      }),
    );

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("auth_required");
    expect(json.requiresAuth).toBe(true);
    expect(planFromChatMock).not.toHaveBeenCalled();
    expect(runSearchOrchestratorMock).not.toHaveBeenCalled();
  });

  it("allows signed-in callers through to planning", async () => {
    getSessionMock.mockResolvedValue({
      user: { id: "user_captain", name: "Arik" },
    });
    planFromChatMock.mockResolvedValue({
      plan: {
        destination: { label: "Madrid", raw: "Madrid" },
        dates: { anchorDepart: "2027-05-24", anchorReturn: "2027-05-31" },
        party: { travelers: 7 },
        currency: "USD",
      },
      meta: {
        usedLlm: true,
        tier: "structured",
        model: "test",
        latencyMs: 10,
        usage: null,
        attempts: 1,
        aiGatewayConfigured: true,
        fallbackReason: null,
        costMicrocents: 0,
      },
    });
    runSearchOrchestratorMock.mockResolvedValue({
      plan: {
        destination: { label: "Madrid", raw: "Madrid" },
        dates: { anchorDepart: "2027-05-24", anchorReturn: "2027-05-31" },
        party: { travelers: 7 },
        currency: "USD",
      },
      recommendations: {
        flights: [],
        stays: [],
        activities: [],
        flightHubNote: null,
      },
      dateMatrix: [],
      advocacyHighlights: [],
      providerStatus: { flights: "ok", stays: "ok" },
    });

    const res = await POST(
      makeRequest({
        message: "Madrid wedding late May, 7 travelers from Tel Aviv",
        currency: "USD",
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(planFromChatMock).toHaveBeenCalledOnce();
    expect(runSearchOrchestratorMock).toHaveBeenCalledOnce();
    expect(runSearchOrchestratorMock.mock.calls[0]?.[1]).toMatchObject({
      enableCurationBrowse: true,
    });
  });
});
