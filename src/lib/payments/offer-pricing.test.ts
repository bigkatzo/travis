import { beforeEach, describe, expect, it, vi } from "vitest";

const { getFlightOfferMock, prebookStayOfferMock, isDuffelConfiguredMock, isNuiteeConfiguredMock } =
  vi.hoisted(() => ({
    getFlightOfferMock: vi.fn(),
    prebookStayOfferMock: vi.fn(),
    isDuffelConfiguredMock: vi.fn(),
    isNuiteeConfiguredMock: vi.fn(),
  }));

vi.mock("@/lib/providers/duffel", () => ({
  refreshFlightOffer: (...args: unknown[]) => getFlightOfferMock(...args),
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

  it("prices flights from the live Duffel offer", async () => {
    getFlightOfferMock.mockResolvedValue({
      id: "off_live1",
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
      externalId: "off_live1",
      title: "UX TLV-MAD",
      priceMinor: 19900,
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
    expect(getFlightOfferMock).toHaveBeenCalledWith("off_live1");
  });

  it("rejects tampered client expectedAmountCents with 409", async () => {
    getFlightOfferMock.mockResolvedValue({
      id: "off_live1",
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
      externalId: "off_live1",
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
      id: "off_old1",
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
      externalId: "off_old1",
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

  it("asks for review when the live price drifted from the Explore price", async () => {
    getFlightOfferMock.mockResolvedValue({
      id: "off_drift",
      totalAmount: "210.00",
      totalCurrency: "USD",
      taxAmount: "0.00",
      expiresAt: null,
      conditions: { refundBeforeDeparture: null },
    });
    const db = fakeDb({
      id: ITEM,
      tripId: TRIP,
      category: "flight",
      provider: "duffel",
      externalId: "off_drift",
      title: "Flight",
      priceMinor: 19900,
      currency: "USD",
      metadata: {},
    });
    await expect(resolveExploreItemPrice(db as never, { exploreItemId: ITEM, tripId: TRIP })).rejects.toMatchObject({
      status: 409,
      code: "offer_changed",
      quote: { totalCents: 21000 },
    });
    const accepted = await resolveExploreItemPrice(db as never, {
      exploreItemId: ITEM,
      tripId: TRIP,
      expectedAmountCents: 21000,
      expectedCurrency: "usd",
    });
    expect(accepted.totalCents).toBe(21000);
    expect(accepted.taxCents).toBe(0);
    await expect(
      resolveExploreItemPrice(db as never, { exploreItemId: ITEM, tripId: TRIP, expectedCurrency: "EUR" }),
    ).rejects.toMatchObject({ status: 409, code: "price_mismatch" });
  });

  const stay = {
    id: ITEM,
    tripId: TRIP,
    category: "stay",
    provider: "nuitee",
    externalId: "lp123",
    title: "Hotel Regina",
    priceMinor: 42050,
    currency: "USD",
    cancellationPolicy: { hasFreeCancel: true },
    metadata: {
      stay: { rates: [{ offerId: "offer_pricey", totalAmount: 900 }, { offerId: "offer_abc", totalAmount: 420.5 }] },
    },
  };
  const prebook = {
    prebookId: "pb_123",
    hotelId: "lp123",
    checkin: "2027-05-26",
    checkout: "2027-05-31",
    price: 420.5,
    currency: "USD",
    includedTaxes: 20.5,
    cancellationPolicy: { refundableTag: "NRFN", cancelTime: null, amount: null, currency: null, timezone: "GMT", infos: [] },
    priceDifferencePercent: 0,
    cancellationChanged: false,
    boardChanged: false,
  };

  it("prices the cheapest stay rate from Nuitee prebook", async () => {
    prebookStayOfferMock.mockResolvedValue(prebook);
    const priced = await resolveExploreItemPrice(fakeDb(stay) as never, { exploreItemId: ITEM, tripId: TRIP });
    expect(prebookStayOfferMock).toHaveBeenCalledWith("offer_abc");
    expect(priced.totalCents).toBe(42050);
    expect(priced.taxCents).toBe(2050);
    expect(priced.providerOrderId).toBe("pb_123");
    expect(priced.cancellationLabel).toBe("Non-refundable");
  });

  it("rejects stay offers that belong to another hotel", async () => {
    await expect(
      resolveExploreItemPrice(fakeDb(stay) as never, { exploreItemId: ITEM, tripId: TRIP, offerId: "offer_other" }),
    ).rejects.toMatchObject({ status: 422, code: "offer_mismatch" });
    prebookStayOfferMock.mockResolvedValue({ ...prebook, hotelId: "lp999" });
    await expect(
      resolveExploreItemPrice(fakeDb(stay) as never, { exploreItemId: ITEM, tripId: TRIP }),
    ).rejects.toMatchObject({ status: 422, code: "offer_mismatch" });
  });

  it("never charges a stored price without a live provider quote", async () => {
    isNuiteeConfiguredMock.mockReturnValue(false);
    await expect(
      resolveExploreItemPrice(fakeDb(stay) as never, { exploreItemId: ITEM, tripId: TRIP }),
    ).rejects.toMatchObject({ status: 422, code: "provider_unavailable" });
    await expect(
      resolveExploreItemPrice(fakeDb({ ...stay, category: "activity", provider: null }) as never, {
        exploreItemId: ITEM,
        tripId: TRIP,
      }),
    ).rejects.toMatchObject({ status: 422, code: "not_bookable" });
  });
});
