import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    connection: async () => undefined,
  };
});

vi.mock("@/lib/security/rate-limit", () => ({
  RATE_LIMITS: { providers: { name: "api:providers", limit: 15, windowMs: 60_000 } },
  enforceIpRateLimit: vi.fn(async () => null),
}));

vi.mock("@/lib/providers/env", () => ({
  isMapboxConfigured: vi.fn(() => true),
  getMapboxAccessToken: vi.fn(() => "test-mapbox-token-secret"),
}));

describe("GET /api/maps/static", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        expect(String(url)).toContain("api.mapbox.com");
        expect(String(url)).toContain("access_token=test-mapbox-token-secret");
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }),
    );
  });

  it("proxies Mapbox static images and keeps the token server-side", async () => {
    const { GET } = await import("./route");
    const req = new NextRequest(
      "http://localhost/api/maps/static?center=-43.2,-22.95&zoom=11&w=720&h=360&pin=-43.2,-22.98,1",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toMatch(/image/);
    const body = await res.arrayBuffer();
    expect(body.byteLength).toBe(3);
  });
});
