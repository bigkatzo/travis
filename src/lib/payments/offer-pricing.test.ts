import { beforeEach, describe, expect, it, vi } from "vitest";

const { getFlightOfferMock, prebookStayOfferMock, isDuffelConfiguredMock, isNuiteeConfiguredMock } =
  vi.hoisted(() => ({
    getFlightOfferMock: vi.fn(),
    prebookStayOfferMock: vi.fn(),
    isDuffelConfiguredMock: vi.fn(),
    isNuiteeConfiguredMock: vi.fn(),
  }));

vi.mock("@/lib/providers/duffel", () => ({
  getFlightOffer: (...args: unknown[]) => getFlightOfferMock(...args),
  isDuffelConfigured: () => isDuffelConfiguredMock(),
}));

vi.mock("@/lib/providers/nuitee", () => ({
  prebookStayOffer: (...args: unknown[]) => prebookStayOfferMock(...args),
  isNuiteeConfigured: () => isNuiteeConfiguredMock(),
}));

import {
  computePlatformFeeCents,
  OfferPricingError,
  resolveExploreItemPrice,
} from "./offer-pricing";

const TRIP = "22222222-2222-2222-2222-222222222222";
const ITEM = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

function fakeDb(item: Record<string, unknown> | null) {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => (item ? [item] : []),
        }),
      }),
    }),
  };
}

describe("computePlatformFeeCents", () => {
  beforeEach(() => {
    delete process.env.TRAVIS_PLATFORM_FEE_BPS;
  });

  it("defaults to zero fee", () => {
    expect(computePlatformFeeCents(10_000)).toBe(0);
  });

  it("applies basis points from env", () => {
    process.env.TRAVIS_PLATFORM_FEE_BPS = "250"; // 2.5%
    expect(computePlatformFeeCents(10_000)).toBe(250);
  });
});

describe("resolveExploreItemPrice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.TRAVIS_PLATFORM_FEE_BPS;
    isDuffelConfiguredMock.mockReturnValue(true);
    isNuiteeConfiguredMock.mockReturnValue(true);
  });

  it("prices flights from live Duffel offer and ignores client amount unless mismatched", async () => {
    getFlightOfferMock.mockResolvedValue({
      id: "off_live",
      totalAmount: "199.00",
      totalCurrency: "USD",
      taxAmount: "20.00",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      conditions: { refundBeforeDeparture: { allowed: true, penaltyAmount: null, penaltyCurrency: null } },
    });

    const db = fakeDb({
      id: ITEM,
      tripId: TRIP,
      category: "flight",
      provider: "duffel",
      externalId: "off_live",
      title: "UX TLV-MAD",
      priceMinor: 15000, // stale cached price
      currency: "USD",
      cancellationPolicy: {},
      metadata: {},
    });

    const priced = await resolveExploreItemPrice(db as never, {
      exploreItemId: ITEM,
      tripId: TRIP,
    });

    expect(priced.totalCents).toBe(19900);
    expect(priced.offerAmountCents).toBe(19900);
    expect(priced.taxCents).toBe(2000);
    expect(priced.provider).toBe("duffel");
    expect(getFlightOfferMock).toHaveBeenCalledWith("off_live");
  });

  it("rejects tampered client expectedAmountCents with 409", async () => {
    getFlightOfferMock.mockResolvedValue({
      id: "off_live",
      totalAmount: "199.00",
      totalCurrency: "USD",
      taxAmount: null,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      conditions: { refundBeforeDeparture: null },
    });

    const db = fakeDb({
      id: ITEM,
      tripId: TRIP,
      category: "flight",
      provider: "duffel",
      externalId: "off_live",
      title: "UX TLV-MAD",
      priceMinor: 19900,
      currency: "USD",
      cancellationPolicy: {},
      metadata: {},
    });

    await expect(
      resolveExploreItemPrice(db as never, {
        exploreItemId: ITEM,
        tripId: TRIP,
        expectedAmountCents: 1, // attacker underpay
      }),
    ).rejects.toMatchObject({
      name: "OfferPricingError",
      status: 409,
      code: "price_mismatch",
    } satisfies Partial<OfferPricingError>);
  });

  it("rejects expired Duffel offers with 409", async () => {
    getFlightOfferMock.mockResolvedValue({
      id: "off_old",
      totalAmount: "99.00",
      totalCurrency: "USD",
      taxAmount: null,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
      conditions: { refundBeforeDeparture: null },
    });

    const db = fakeDb({
      id: ITEM,
      tripId: TRIP,
      category: "flight",
      provider: "duffel",
      externalId: "off_old",
      title: "Expired",
      priceMinor: 9900,
      currency: "USD",
      cancellationPolicy: {},
      metadata: {},
    });

    await expect(
      resolveExploreItemPrice(db as never, { exploreItemId: ITEM, tripId: TRIP }),
    ).rejects.toMatchObject({ status: 409, code: "offer_expired" });
  });

  it("prices stays from Nuitee prebook", async () => {
    prebookStayOfferMock.mockResolvedValue({
      prebookId: "pb_123",
      price: 420.5,
      currency: "USD",
      priceDifferencePercent: 0,
      cancellationChanged: false,
      boardChanged: false,
      raw: {},
    });

    const db = fakeDb({
      id: ITEM,
      tripId: TRIP,
      category: "stay",
      provider: "nuitee",
      externalId: "lp123",
      title: "Hotel Regina",
      priceMinor: 40000,
      currency: "USD",
      cancellationPolicy: { hasFreeCancel: true },
      metadata: {
        stay: { rates: [{ offerId: "offer_abc", totalAmount: 400 }] },
      },
    });

    const priced = await resolveExploreItemPrice(db as never, {
      exploreItemId: ITEM,
      tripId: TRIP,
    });

    expect(prebookStayOfferMock).toHaveBeenCalledWith("offer_abc");
    expect(priced.totalCents).toBe(42050);
    expect(priced.providerOrderId).toBe("pb_123");
    expect(priced.cancellationLabel).toBe("Free cancellation");
  });
});
