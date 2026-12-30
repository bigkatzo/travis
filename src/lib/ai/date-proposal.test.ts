import { describe, expect, it } from "vitest";
import { adjustProposedDates, clampProposedRange, earliestProposedStart, nextMonthOccurrence } from "@/lib/ai/date-proposal";
import { alternativeDatePairs } from "@/lib/ai/trip-chat-search";

describe("date proposal helper", () => {
  const today = "2026-12-29";

  it("Dec 29 2026: earliest proposal is January 2027 or later", () => {
    expect(earliestProposedStart(today)).toBe("2027-01-08");
  });

  it("Dec 29 2026 with no cue moves a December proposal to January 2027, never November 2027", () => {
    const r = adjustProposedDates("2026-12-30", "2027-01-03", ["trip to lisbon with friends"], today);
    expect(r.start).toBe("2027-01-08");
    expect(r.end).toBe("2027-01-12");
    const far = adjustProposedDates("2027-11-10", "2027-11-14", ["trip to lisbon"], today);
    expect(far.start).toBe("2027-11-10");
  });

  it("november with no year on Dec 29 2026 means November 2027", () => {
    expect(nextMonthOccurrence(10, today).start).toBe("2027-11-01");
    const r = adjustProposedDates("2026-11-10", "2026-11-14", ["lisbon in november"], today);
    expect(r.start).toBe("2027-11-10");
    expect(r.end).toBe("2027-11-14");
  });

  it("explicit dates from the traveler win", () => {
    const r = adjustProposedDates("2027-01-02", "2027-01-05", ["lisbon january 2 to january 5"], today);
    expect(r.start).toBe("2027-01-02");
    const cue = adjustProposedDates("2026-12-31", "2027-01-04", ["ski trip to the alps"], today);
    expect(cue.start).toBe("2026-12-31");
  });

  it("mid-month keeps the 10 day lead", () => {
    expect(earliestProposedStart("2027-03-10")).toBe("2027-03-20");
    expect(clampProposedRange("2027-03-12", "2027-03-15", "2027-03-10").start).toBe("2027-03-20");
  });

  it("other-dates alternatives stay at least about 10 days out", () => {
    const pairs = alternativeDatePairs({ depart: "2027-01-12", ret: "2027-01-16" }, [], 6);
    for (const p of pairs) expect(p.depart >= "2027-01-01").toBe(true);
  });
});
