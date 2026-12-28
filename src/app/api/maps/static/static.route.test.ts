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

  it("keeps literal commas in Mapbox path segments (never %2C)", async () => {
    const fetchMock = vi.mocked(fetch);
    const { GET } = await import("./route");
    const req = new NextRequest(
      "http://localhost/api/maps/static?center=-43.20,-22.98&zoom=11&w=720&h=360&pin=-43.21,-22.99,1",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalled();
    const url = String(fetchMock.mock.calls[0]![0]);
    expect(url).toContain("/static/");
    expect(url).toMatch(/-43\.20,-22\.98,11,0\//);
    expect(url).not.toMatch(/%2C/);
    expect(url).toMatch(/pin-l-1\+073B30\(-43\.21,-22\.99\)/);
  });

  it("uses auto viewport with padding when auto=1 and 2+ pins", async () => {
    const fetchMock = vi.mocked(fetch);
    const { GET } = await import("./route");
    const req = new NextRequest(
      "http://localhost/api/maps/static?auto=1&padding=48,48,48,48&w=720&h=360&pin=-75.59,6.24,1&pin=-75.56,6.20,2",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    const url = String(fetchMock.mock.calls[0]![0]);
    expect(url).toMatch(/\/auto\//);
    expect(url).toContain("padding=48,48,48,48");
    expect(url).toMatch(/pin-l-1\+073B30\(-75\.59,6\.24\)/);
    expect(url).toMatch(/pin-l-2\+073B30\(-75\.56,6\.2\)/);
  });

  it("sends Referer so Mapbox URL-restricted tokens accept the request", async () => {
    const fetchMock = vi.mocked(fetch);
    const { GET } = await import("./route");
    const req = new NextRequest(
      "http://localhost/api/maps/static?center=-43.2,-22.95&zoom=11&w=720&h=360",
    );
    await GET(req);
    expect(fetchMock).toHaveBeenCalled();
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Referer).toMatch(/^https:\/\/.+\//);
    expect(headers.Referer.endsWith("/")).toBe(true);
  });
});
