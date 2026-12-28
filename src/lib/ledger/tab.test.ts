import { describe, expect, it } from "vitest";
import {
  computeTripBalances,
  LedgerValidationError,
  simplifyDebtsForCurrency,
  validateSplits,
} from "./tab";

describe("validateSplits", () => {
  it("accepts splits that sum exactly to amountCents", () => {
    const splits = validateSplits(10001, [
      { memberId: "a", amountCents: 3334 },
      { memberId: "b", amountCents: 3333 },
      { memberId: "c", amountCents: 3334 },
    ]);
    expect(splits.reduce((s, x) => s + x.amountCents, 0)).toBe(10001);
  });

  it("rejects floating-point cents", () => {
    expect(() =>
      validateSplits(100, [{ memberId: "a", amountCents: 50.5 } as never]),
    ).toThrow(LedgerValidationError);
  });

  it("rejects split sum mismatches", () => {
    expect(() =>
      validateSplits(100, [
        { memberId: "a", amountCents: 40 },
        { memberId: "b", amountCents: 40 },
      ]),
    ).toThrow(/sum to 100/);
  });

  it("rejects empty splits", () => {
    expect(() => validateSplits(100, [])).toThrow(/non-empty/);
  });
});

describe("computeTripBalances", () => {
  it("keeps equal group expense nets at exact zero sum", () => {
    const result = computeTripBalances([
      {
        entryType: "group_expense",
        payerMemberId: "arik",
        currency: "USD",
        amountCents: 10000,
        splitsJson: [
          { memberId: "arik", amountCents: 2500 },
          { memberId: "batya", amountCents: 2500 },
          { memberId: "adina", amountCents: 2500 },
          { memberId: "eitan", amountCents: 2500 },
        ],
      },
    ]);

    const usd = result.byCurrency.find((c) => c.currency === "USD")!;
    expect(usd.sumCents).toBe(0);
    expect(usd.members.find((m) => m.memberId === "arik")?.netCents).toBe(7500);
    expect(usd.members.find((m) => m.memberId === "batya")?.netCents).toBe(-2500);

    const owed = result.settlements.reduce((s, x) => s + x.amountCents, 0);
    expect(owed).toBe(7500);
    expect(result.settlements.every((s) => s.toMemberId === "arik")).toBe(true);
  });

  it("handles odd-cent splits without float drift", () => {
    const result = computeTripBalances([
      {
        entryType: "group_expense",
        payerMemberId: "a",
        currency: "EUR",
        amountCents: 100,
        splitsJson: [
          { memberId: "a", amountCents: 34 },
          { memberId: "b", amountCents: 33 },
          { memberId: "c", amountCents: 33 },
        ],
      },
    ]);
    expect(result.byCurrency[0].sumCents).toBe(0);
    expect(result.byCurrency[0].members.find((m) => m.memberId === "a")?.netCents).toBe(66);
  });

  it("reverses refunds against a prior charge", () => {
    const result = computeTripBalances([
      {
        entryType: "booking_charge",
        payerMemberId: "a",
        currency: "USD",
        amountCents: 5000,
        splitsJson: [
          { memberId: "a", amountCents: 2500 },
          { memberId: "b", amountCents: 2500 },
        ],
      },
      {
        entryType: "refund",
        payerMemberId: "a",
        currency: "USD",
        amountCents: 5000,
        splitsJson: [
          { memberId: "a", amountCents: 2500 },
          { memberId: "b", amountCents: 2500 },
        ],
      },
    ]);
    expect(result.byCurrency[0].members.every((m) => m.netCents === 0)).toBe(true);
    expect(result.settlements).toHaveLength(0);
  });

  it("groups currencies independently and settles each", () => {
    const result = computeTripBalances([
      {
        entryType: "group_expense",
        payerMemberId: "a",
        currency: "USD",
        amountCents: 100,
        splitsJson: [
          { memberId: "a", amountCents: 50 },
          { memberId: "b", amountCents: 50 },
        ],
      },
      {
        entryType: "group_expense",
        payerMemberId: "b",
        currency: "ILS",
        amountCents: 200,
        splitsJson: [
          { memberId: "a", amountCents: 100 },
          { memberId: "b", amountCents: 100 },
        ],
      },
    ]);
    expect(result.byCurrency.map((c) => c.currency)).toEqual(["ILS", "USD"]);
    expect(result.settlements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fromMemberId: "b",
          toMemberId: "a",
          amountCents: 50,
          currency: "USD",
        }),
        expect.objectContaining({
          fromMemberId: "a",
          toMemberId: "b",
          amountCents: 100,
          currency: "ILS",
        }),
      ]),
    );
  });
});

describe("simplifyDebtsForCurrency", () => {
  it("produces a minimal pairwise plan that clears nets", () => {
    const settlements = simplifyDebtsForCurrency("USD", {
      a: 300,
      b: -100,
      c: -200,
    });
    expect(settlements).toEqual([
      { fromMemberId: "c", toMemberId: "a", amountCents: 200, currency: "USD" },
      { fromMemberId: "b", toMemberId: "a", amountCents: 100, currency: "USD" },
    ]);
  });
});
