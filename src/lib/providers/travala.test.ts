import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetCacheForTests } from "@/lib/cache/redis";

const fetchMock = vi.fn();

vi.stubGlobal("fetch", fetchMock);

import {
  isTravalaConfigured,
  normalizeTravalaStay,
  searchTravalaStays,
} from "./travala";
import { mergeAndDedupeStays, searchStaysAcrossProviders } from "./stays";

describe("normalizeTravalaStay", () => {
  it("maps Travala inventory into StayOption with card+crypto payment methods", () => {
    const stay = normalizeTravalaStay({
      hotelId: "tv_100",
      name: "Casa Coral",
      city: "Tulum",
      country: "MX",
      stars: 4,
      rating: 8.7,
      latitude: 20.21,
      longitude: -87.46,
      mainPhoto: "https://cdn.example/coral.jpg",
      totalAmount: 420.5,
      currency: "mxn",
      offerId: "tv_rate_1",
      roomName: "Ocean Suite",
      refundable: true,
      freeCancellationUntil: "2026-05-01 00:00:00",
      bookingUrl: "https://www.travala.com/hotel/tv_100",
    });

    expect(stay).toMatchObject({
      provider: "travala",
      paymentMethods: ["card", "crypto"],
      hotelId: "tv_100",
      name: "Casa Coral",
      currency: "MXN",
      bookingUrl: "https://www.travala.com/hotel/tv_100",
    });
    expect(stay?.rates[0]).toMatchObject({
      offerId: "tv_rate_1",
      totalAmount: 420.5,
      cancellationPolicies: { refundableTag: "RFN" },
    });
  });

  it("returns null when hotel id is missing", () => {
    expect(normalizeTravalaStay({ name: "No id", totalAmount: 10 })).toBeNull();
  });
});

describe("searchTravalaStays", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetCacheForTests();
    delete process.env.TRAVALA_API_KEY;
    delete process.env.TRAVALA_MCP_URL;
    delete process.env.TRAVALA_API_BASE_URL;
  });

  afterEach(() => {
    delete process.env.TRAVALA_API_KEY;
    delete process.env.TRAVALA_MCP_URL;
    delete process.env.TRAVALA_API_BASE_URL;
    __resetCacheForTests();
  });

  it("returns enabled:false and empty stays when unconfigured", async () => {
    expect(isTravalaConfigured()).toBe(false);
    const result = await searchTravalaStays({
      checkin: "2026-05-27",
      checkout: "2026-05-31",
      cityName: "Tulum",
    });
    expect(result).toEqual({ enabled: false, stays: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("queries Travala when TRAVALA_API_KEY is configured", async () => {
    process.env.TRAVALA_API_KEY = "tv_test_key";
    process.env.TRAVALA_API_BASE_URL = "https://travala.test/v1";
    fetchMock.mockResolvedValue({
      ok: true,
      text: async () =>
        JSON.stringify({
          stays: [
            {
              hotelId: "tv_1",
              name: "Reef House",
              totalAmount: 310,
              currency: "USD",
              offerId: "off_tv_1",
            },
          ],
        }),
    });

    const result = await searchTravalaStays({
      checkin: "2026-05-27",
      checkout: "2026-05-31",
      cityName: "Tulum",
      currency: "USD",
    });

    expect(result.enabled).toBe(true);
    expect(result.stays).toHaveLength(1);
    expect(result.stays[0]).toMatchObject({
      provider: "travala",
      hotelId: "tv_1",
      paymentMethods: ["card", "crypto"],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://travala.test/v1/stays/search",
      expect.objectContaining({ method: "POST" }),
    );
  });
});

describe("mergeAndDedupeStays / aggregator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetCacheForTests();
    delete process.env.TRAVALA_API_KEY;
    delete process.env.TRAVALA_MCP_URL;
    delete process.env.NUITEE_API_KEY;
    delete process.env.NUITEE_SANDBOX_API_KEY;
  });

  it("prefers the cheaper refundable option when hotels collide", () => {
    const merged = mergeAndDedupeStays([
      [
        {
          provider: "nuitee",
          paymentMethods: ["card"],
          hotelId: "n1",
          name: "Casa Coral",
          address: null,
          city: "Tulum",
          country: "MX",
          starRating: 4,
          rating: 8,
          latitude: 20.211,
          longitude: -87.461,
          mainPhoto: null,
          refundableDelta: null,
          currency: "USD",
          rates: [
            {
              offerId: "n_off",
              name: null,
              boardName: null,
              boardType: null,
              totalAmount: 500,
              currency: "USD",
              cancellationPolicies: {
                refundableTag: "NRFN",
                cancelTime: null,
                amount: null,
                currency: null,
                timezone: "GMT",
                infos: [],
              },
            },
          ],
        },
      ],
      [
        {
          provider: "travala",
          paymentMethods: ["card", "crypto"],
          hotelId: "t1",
          name: "Casa Coral",
          address: null,
          city: "Tulum",
          country: "MX",
          starRating: 4,
          rating: 8,
          latitude: 20.211,
          longitude: -87.461,
          mainPhoto: null,
          refundableDelta: null,
          currency: "USD",
          rates: [
            {
              offerId: "t_off",
              name: null,
              boardName: null,
              boardType: null,
              totalAmount: 480,
              currency: "USD",
              cancellationPolicies: {
                refundableTag: "RFN",
                cancelTime: null,
                amount: null,
                currency: null,
                timezone: "GMT",
                infos: [],
              },
            },
          ],
        },
      ],
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0].provider).toBe("travala");
    expect(merged[0].paymentMethods).toContain("crypto");
  });

  it("returns empty stays with provider flags when nothing is configured", async () => {
    const result = await searchStaysAcrossProviders({
      checkin: "2026-05-27",
      checkout: "2026-05-31",
      cityName: "Tulum",
    });
    expect(result).toEqual({
      stays: [],
      providers: { nuitee: false, travala: false },
      errors: [],
    });
  });
});
