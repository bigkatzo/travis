/**
 * POST /api/trips: signed-in only (trip attribution to a real Captain).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getSessionMock = vi.hoisted(() => vi.fn());
const createTripWithCaptainMock = vi.hoisted(() => vi.fn());
const isDatabaseConfiguredMock = vi.hoisted(() => vi.fn(() => true));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    connection: async () => undefined,
    after: (fn: () => void) => {
      void fn();
    },
  };
});

vi.mock("@/db", () => ({
  isDatabaseConfigured: () => isDatabaseConfiguredMock(),
  requireDb: () => ({}),
}));

vi.mock("@/lib/auth", () => ({
  isAuthConfigured: () => true,
  getAuth: () => ({
    api: {
      getSession: (...args: unknown[]) => getSessionMock(...args),
    },
  }),
}));

vi.mock("@/lib/trips/persist", () => ({
  createTripWithCaptain: (...args: unknown[]) =>
    createTripWithCaptainMock(...args),
  listTripsForActor: vi.fn(),
  normalizeExploreItemsBody: (items: unknown) =>
    Array.isArray(items) ? items : [],
}));

vi.mock("@/lib/media/trip-cover", () => ({
  hasCachedAiCover: () => false,
  isTripCoverGenerationConfigured: () => false,
  maybeGenerateTripCoverInBackground: vi.fn(),
  shouldGenerateTripCover: () => false,
}));

vi.mock("@/lib/cache/redis", () => ({
  withRateLimit: async (_opts: unknown, fn: () => unknown) => fn(),
}));

import { POST } from "./route";

function makeRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/trips", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/trips auth gate", () => {
  beforeEach(() => {
    getSessionMock.mockReset();
    createTripWithCaptainMock.mockReset();
    isDatabaseConfiguredMock.mockReturnValue(true);
  });

  it("returns 401 for anonymous create (no guest trips)", async () => {
    getSessionMock.mockResolvedValue(null);

    const res = await POST(
      makeRequest({
        title: "Madrid wedding",
        destination: "Madrid",
        status: "draft",
        displayName: "Arik",
      }),
    );

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("auth_required");
    expect(json.requiresAuth).toBe(true);
    expect(createTripWithCaptainMock).not.toHaveBeenCalled();
  });

  it("creates a draft trip for a signed-in Captain", async () => {
    getSessionMock.mockResolvedValue({
      user: { id: "user_captain", name: "Arik", email: "arik@example.com" },
    });
    createTripWithCaptainMock.mockResolvedValue({
      trip: {
        id: "trip_1",
        slug: "mad-abc12345",
        title: "Madrid wedding",
        destination: "Madrid",
        startDate: null,
        endDate: null,
        currency: "USD",
        status: "draft",
        createdAt: new Date("2026-12-29T00:00:00Z"),
      },
      member: {
        id: "mem_1",
        role: "captain",
        displayName: "Arik",
      },
      exploreItems: [],
    });

    const res = await POST(
      makeRequest({
        title: "Madrid wedding",
        destination: "Madrid",
        status: "draft",
        displayName: "Arik",
        metadata: { briefOnly: true, source: "intake-chat" },
      }),
    );

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.trip.slug).toBe("mad-abc12345");
    expect(createTripWithCaptainMock).toHaveBeenCalledOnce();
    const actor = createTripWithCaptainMock.mock.calls[0]?.[1];
    expect(actor).toMatchObject({
      kind: "user",
      userId: "user_captain",
      displayName: "Arik",
    });
  });
});
