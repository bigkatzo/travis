import { beforeEach, describe, expect, it, vi } from "vitest";

const { searchStaysMock, searchTravalaStaysMock } = vi.hoisted(() => ({
  searchStaysMock: vi.fn(),
  searchTravalaStaysMock: vi.fn(),
}));

vi.mock("@/lib/providers/nuitee", async () => {
  const actual = await vi.importActual<typeof import("@/lib/providers/nuitee")>(
    "@/lib/providers/nuitee",
  );
  return {
    ...actual,
    isNuiteeConfigured: () => true,
    searchStays: (...args: unknown[]) => searchStaysMock(...args),
  };
});

vi.mock("@/lib/providers/travala", async () => {
  const actual = await vi.importActual<typeof import("@/lib/providers/travala")>(
    "@/lib/providers/travala",
  );
  return {
    ...actual,
    isTravalaConfigured: () => true,
    searchTravalaStays: (...args: unknown[]) => searchTravalaStaysMock(...args),
  };
});

import { mergeAndDeduplicateStays, searchAllStays } from "./stays";
import type { StayOption } from "./stay-types";

function stay(
  provider: "nuitee" | "travala",
  hotelId: string,
  name: string,
  total: number,
): StayOption {
  return {
    provider,
    hotelId,
    offerId: `${provider}-offer`,
    name,
    address: null,
    city: "Madrid",
    country: "ES",
    starRating: 4,
    rating: 8,
    latitude: 40.42,
    longitude: -3.7,
    mainPhoto: null,
    rates: [
      {
        offerId: `${provider}-offer`,
        name: null,
        boardName: null,
        boardType: null,
        totalAmount: total,
        currency: "USD",
        cancellationPolicies: {
          refundableTag: "RFN",
          cancelTime: null,
          amount: 0,
          currency: "USD",
          timezone: "GMT",
        },
      },
    ],
    refundableDelta: null,
    currency: "USD",
    paymentMethods: provider === "travala" ? ["card", "crypto"] : ["card"],
    bookingUrl: provider === "travala" ? "https://www.travala.com/hotel/x" : null,
  };
}

describe("stay aggregator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("merges and keeps the cheaper hotel when Nuitee and Travala overlap", () => {
    const merged = mergeAndDeduplicateStays([
      stay("nuitee", "lp1", "Hotel Regina", 1200),
      stay("travala", "h_regina", "Hotel Regina", 1100),
      stay("travala", "h_other", "Other Place", 900),
    ]);
    expect(merged).toHaveLength(2);
    const regina = merged.find((s) => s.name === "Hotel Regina");
    expect(regina?.provider).toBe("travala");
    expect(regina?.rates[0]?.totalAmount).toBe(1100);
  });

  it("prefers Nuitee on equal price so Stripe in-app booking wins ties", () => {
    const merged = mergeAndDeduplicateStays([
      stay("travala", "h1", "Tied Hotel", 1000),
      stay("nuitee", "lp1", "Tied Hotel", 1000),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.provider).toBe("nuitee");
  });

  it("searchAllStays fans out to both providers", async () => {
    searchStaysMock.mockResolvedValue([
      {
        hotelId: "lp1",
        name: "Nuitee Stay",
        address: null,
        city: "Madrid",
        country: "ES",
        starRating: 4,
        rating: 8,
        latitude: 40.4,
        longitude: -3.7,
        mainPhoto: null,
        rates: [
          {
            offerId: "offer_n",
            name: null,
            boardName: null,
            boardType: null,
            totalAmount: 500,
            currency: "USD",
            cancellationPolicies: {
              refundableTag: "RFN",
              cancelTime: null,
              amount: 0,
              currency: "USD",
              timezone: "GMT",
              infos: [],
            },
          },
        ],
        refundableDelta: null,
        currency: "USD",
      },
    ]);
    searchTravalaStaysMock.mockResolvedValue({
      enabled: true,
      sessionId: "s1",
      stays: [stay("travala", "h2", "Travala Stay", 450)],
    });

    const result = await searchAllStays({
      checkin: "2027-05-25",
      checkout: "2027-05-30",
      cityName: "Madrid",
      location: "Madrid",
      currency: "USD",
    });

    expect(result.providers).toEqual({ nuitee: true, travala: true });
    expect(result.stays.map((s) => s.provider).sort()).toEqual(["nuitee", "travala"]);
    const nuiteeStay = result.stays.find((s) => s.provider === "nuitee");
    expect(nuiteeStay?.paymentMethods).toEqual(["card"]);
    expect(nuiteeStay?.name).toBe("Nuitee Stay");
  });
});
