import { describe, expect, it } from "vitest";
import {
  equalSplitCents,
  moneyStringToCents,
  parseWhatsAppExpense,
} from "@/lib/whatsapp/parse-expense";

describe("moneyStringToCents", () => {
  it("parses whole and decimal amounts", () => {
    expect(moneyStringToCents("120")).toBe(12000);
    expect(moneyStringToCents("45.5")).toBe(4550);
    expect(moneyStringToCents("45.50")).toBe(4550);
    expect(moneyStringToCents("1,200.10")).toBe(120010);
  });

  it("rejects junk", () => {
    expect(moneyStringToCents("")).toBeNull();
    expect(moneyStringToCents("12.345")).toBeNull();
    expect(moneyStringToCents("abc")).toBeNull();
  });
});

describe("parseWhatsAppExpense", () => {
  it("parses paid 120 dinner", () => {
    expect(parseWhatsAppExpense("paid 120 dinner")).toEqual({
      amountCents: 12000,
      currency: null,
      note: "dinner",
      rawAmount: "120",
    });
  });

  it("parses currency symbols and codes", () => {
    expect(parseWhatsAppExpense("I paid $45.50 for taxis")).toMatchObject({
      amountCents: 4550,
      currency: "USD",
      note: "taxis",
    });
    expect(parseWhatsAppExpense("spent 80 EUR on drinks")).toMatchObject({
      amountCents: 8000,
      currency: "EUR",
      note: "drinks",
    });
  });

  it("parses add expense forms", () => {
    expect(parseWhatsAppExpense("log 30 parking")).toMatchObject({
      amountCents: 3000,
      note: "parking",
    });
  });

  it("returns null for non-expense text", () => {
    expect(parseWhatsAppExpense("where's the trip link?")).toBeNull();
    expect(parseWhatsAppExpense("votes")).toBeNull();
    expect(parseWhatsAppExpense("")).toBeNull();
  });
});

describe("equalSplitCents", () => {
  it("splits evenly with remainder on first seats", () => {
    expect(equalSplitCents(100, ["a", "b", "c"])).toEqual([
      { memberId: "a", amountCents: 34 },
      { memberId: "b", amountCents: 33 },
      { memberId: "c", amountCents: 33 },
    ]);
    const sum = equalSplitCents(1001, ["a", "b"]).reduce(
      (s, x) => s + x.amountCents,
      0,
    );
    expect(sum).toBe(1001);
  });
});
