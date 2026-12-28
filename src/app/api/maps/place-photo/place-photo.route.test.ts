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
  isGoogleMapsConfigured: vi.fn(() => true),
  getGoogleMapsApiKey: vi.fn(() => "secret-google-key"),
}));

vi.mock("@/lib/providers/place-photos", () => ({
  fetchGooglePlacePhotoBytes: vi.fn(async () => ({
    bytes: new Uint8Array([9, 9, 9]).buffer,
    contentType: "image/jpeg",
  })),
}));

describe("GET /api/maps/place-photo", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("proxies place photos without exposing the Google key", async () => {
    const { GET } = await import("./route");
    const req = new NextRequest(
      "http://localhost/api/maps/place-photo?name=places%2Fabc%2Fphotos%2Fxyz&w=800",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    const text = await res.text();
    expect(text).not.toMatch(/secret-google-key|GOOGLE_MAPS_API_KEY|AIza/);
  });

  it("rejects open URL photo names", async () => {
    const { GET } = await import("./route");
    const req = new NextRequest(
      "http://localhost/api/maps/place-photo?name=https%3A%2F%2Fevil.example%2Fx.jpg",
    );
    const res = await GET(req);
    expect(res.status).toBe(400);
  });

  it("accepts real Google Places v1 photo resource names over 400 chars", async () => {
    const { GET } = await import("./route");
    const longName =
      "places/ChIJJ1rW0mV_4YgR1u1c1c1c1c1/photos/" +
      "AUacShh" +
      "x".repeat(420);
    expect(longName.length).toBeGreaterThan(400);
    expect(longName.length).toBeLessThanOrEqual(1500);
    const req = new NextRequest(
      `http://localhost/api/maps/place-photo?name=${encodeURIComponent(longName)}&w=800`,
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
  });
});
