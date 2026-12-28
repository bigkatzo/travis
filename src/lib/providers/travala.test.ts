import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { providerFetchMock } = vi.hoisted(() => ({
  providerFetchMock: vi.fn(),
}));

vi.mock("@/lib/providers/http", () => ({
  providerFetch: (...args: unknown[]) => providerFetchMock(...args),
  ProviderHttpError: class ProviderHttpError extends Error {
    status: number;
    constructor(provider: string, status: number, body: string) {
      super(`${provider} HTTP ${status}: ${body}`);
      this.status = status;
    }
  },
}));

import {
  buildTravalaBookingUrl,
  isTravalaConfigured,
  normalizeTravalaHotel,
  searchTravalaStays,
} from "./travala";
import { __resetCacheForTests } from "@/lib/cache/redis";

describe("travala adapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetCacheForTests();
    delete process.env.TRAVALA_API_KEY;
    delete process.env.TRAVALA_MCP_URL;
    delete process.env.TRAVALA_AFFILIATE_ID;
    delete process.env.TRAVALA_API_BASE_URL;
  });

  afterEach(() => {
    delete process.env.TRAVALA_API_KEY;
    delete process.env.TRAVALA_MCP_URL;
    delete process.env.TRAVALA_AFFILIATE_ID;
  });

  it("reports unconfigured and returns no fake inventory", async () => {
    expect(isTravalaConfigured()).toBe(false);
    const result = await searchTravalaStays({
      location: "Madrid",
      checkin: "2027-05-25",
      checkout: "2027-05-30",
    });
    expect(result).toEqual({ enabled: false, stays: [], sessionId: null });
    expect(providerFetchMock).not.toHaveBeenCalled();
  });

  it("normalizes Travala hotels into StayOption with card+crypto and deep-link", () => {
    process.env.TRAVALA_AFFILIATE_ID = "travis-ref";
    const stay = normalizeTravalaHotel(
      {
        hotelId: "h_park",
        name: "Park Hyatt Tokyo",
        star: 5,
        rating: 9.2,
        totalPrice: 1800,
        currency: "USD",
        packageId: "pkg_001",
        refundability: "free_cancellation_until_2026-04-29",
        latitude: 35.68,
        longitude: 139.76,
      },
      {
        location: "Tokyo",
        checkin: "2027-05-01",
        checkout: "2027-05-05",
      },
    );

    expect(stay).toMatchObject({
      provider: "travala",
      hotelId: "h_park",
      offerId: "pkg_001",
      paymentMethods: ["card", "crypto"],
      currency: "USD",
    });
    expect(stay?.rates[0]?.totalAmount).toBe(1800);
    expect(stay?.rates[0]?.cancellationPolicies.refundableTag).toBe("RFN");
    expect(stay?.bookingUrl).toContain("travala.com/hotel/h_park");
    expect(stay?.bookingUrl).toContain("ref=travis-ref");
  });

  it("searches when TRAVALA_API_KEY is configured", async () => {
    process.env.TRAVALA_API_KEY = "tv_test_key";
    providerFetchMock.mockResolvedValue({
      sessionId: "sess_1",
      hotels: [
        {
          hotelId: "h_1",
          name: "Hotel Regina",
          totalPrice: 900,
          currency: "USD",
          packageId: "pkg_9",
          star: 4,
        },
      ],
    });

    const result = await searchTravalaStays({
      location: "Madrid",
      checkin: "2027-05-25",
      checkout: "2027-05-30",
      limit: 5,
    });

    expect(isTravalaConfigured()).toBe(true);
    expect(result.enabled).toBe(true);
    expect(result.sessionId).toBe("sess_1");
    expect(result.stays).toHaveLength(1);
    expect(result.stays[0]).toMatchObject({
      provider: "travala",
      hotelId: "h_1",
      paymentMethods: ["card", "crypto"],
    });
    expect(providerFetchMock).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "travala",
        method: "POST",
      }),
    );
  });

  it("buildTravalaBookingUrl includes check-in and check-out", () => {
    const url = buildTravalaBookingUrl({
      hotelId: "abc",
      checkin: "2027-05-01",
      checkout: "2027-05-04",
      packageId: "pkg",
    });
    expect(url).toContain("checkIn=2027-05-01");
    expect(url).toContain("checkOut=2027-05-04");
    expect(url).toContain("packageId=pkg");
  });
});
