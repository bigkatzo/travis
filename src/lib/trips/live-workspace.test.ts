import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildExploreIdMap,
  buildLiveSplashConfig,
  createVisiblePoller,
  ledgerEntriesToTabExpenses,
  liveProfilesFromMembers,
  liveVotesToUi,
  splashConfigLeaksMadridDemo,
  tabExpenseToLedgerBody,
  tabVoidLedgerBody,
} from "../../../public/plan/live-trip.js";

describe("live plan workspace helpers", () => {
  afterEach(() => vi.useRealTimers());

  it("builds a Rio splash that never leaks Rafa & Maia / Madrid", () => {
    const splash = buildLiveSplashConfig({
      name: "Rio Carnival Crew",
      location: "Rio de Janeiro",
      dateLabel: "Feb 2027",
      coverUrl: "/images/trips/destination-coast.jpg",
    });
    const blob = [
      splash.ariaLabel,
      splash.badge,
      splash.kicker,
      splash.titleHtml,
      splash.tagline,
      splash.video,
      splash.poster,
    ].join(" ");
    expect(blob).toMatch(/Rio/i);
    expect(blob).not.toMatch(/Rafa|Maia|Madrid|madrid-group/i);
    expect(splashConfigLeaksMadridDemo(splash)).toBe(false);

    const loading = buildLiveSplashConfig({ loading: true });
    expect(splashConfigLeaksMadridDemo(loading)).toBe(false);
    expect(
      [loading.ariaLabel, loading.badge, loading.kicker, loading.titleHtml, loading.tagline].join(
        " ",
      ),
    ).not.toMatch(/Rafa|Maia|Madrid/i);

    // Missing / coast cover uses neutral Travis splash (empty poster).
    expect(splash.poster).toBe("");
    expect(loading.poster).toBe("");

    // Even if a bad caller passes wedding demo leftovers, scrub Rafa & Maia + madrid-group.
    const scrubbed = buildLiveSplashConfig({
      name: "Rafa & Maia · Madrid",
      location: "Madrid",
      dateLabel: "May 2027",
      coverUrl: "/plan/splash/madrid-group.jpg",
    });
    expect(splashConfigLeaksMadridDemo(scrubbed)).toBe(false);
    expect(
      [scrubbed.ariaLabel, scrubbed.badge, scrubbed.kicker, scrubbed.titleHtml].join(" "),
    ).not.toMatch(/Rafa|Maia|R&M/i);
    expect(scrubbed.poster).toBe("");

    // A normal user Madrid trip keeps its own Madrid name and generated cover.
    const realMadrid = buildLiveSplashConfig({
      name: "Malasaña · Madrid Trip",
      location: "Madrid, Spain",
      dateLabel: "May 2027",
      coverUrl: "https://example.supabase.co/storage/v1/object/public/travis-assets/trips/mad-1/cover.png",
    });
    expect(realMadrid.kicker).toBe("Madrid");
    expect(realMadrid.titleHtml).toContain("Madrid");
    expect(realMadrid.poster).toContain("cover.png");
    expect(splashConfigLeaksMadridDemo(realMadrid)).toBe(false);
  });

  it("maps members and votes into workspace ids", () => {
    const [captain] = liveProfilesFromMembers([{ id: "m1", displayName: "Ana Ruiz", role: "captain" }]);
    expect(captain).toMatchObject({ id: "m1", label: "Ana Ruiz", initials: "AR", tag: "Captain" });
    const map = buildExploreIdMap({ flights: [{ id: "off_1", exploreItemId: "db1" }], stays: [] });
    expect(map.toDb.get("off_1")).toBe("db1");
    expect(liveVotesToUi({ m1: { db1: { vote: "yes" } } }, map)).toEqual({ m1: { off_1: { vote: "yes" } } });
  });

  it("round-trips Tab expenses through ledger cents and hides voided rows", () => {
    const body = tabExpenseToLedgerBody(
      {
        description: "Dinner",
        category: "food",
        expenseDate: "2027-05-01",
        amountMinor: 1001,
        currency: "usd",
        payerId: "m1",
        splitIds: ["m1", "m2"],
        splitMode: "exact",
        splitMinors: { m1: 501, m2: 500 },
      },
      "t1",
      "k1",
    );
    expect(body).toMatchObject({ amountCents: 1001, currency: "USD", idempotencyKey: "tab:t1:k1" });
    const entry = { ...body, id: "e1", splitsJson: body.splits, createdAt: "2027-05-02T00:00:00Z" };
    const [expense] = ledgerEntriesToTabExpenses([entry], "t1");
    expect(expense).toMatchObject({
      description: "Dinner",
      category: "food",
      expenseDate: "2027-05-01",
      exactMinors: { m1: 501, m2: 500 },
    });
    const reversal = { ...tabVoidLedgerBody(expense, "t1"), id: "e2" };
    expect(ledgerEntriesToTabExpenses([entry, reversal], "t1")).toEqual([]);
    expect(() =>
      tabExpenseToLedgerBody({ amountMinor: 10, splitIds: ["m1"], splitMinors: { m1: 9 } }, "t1", "k"),
    ).toThrow();
  });

  it("polls every 5 seconds only while visible and aborts on stop", async () => {
    vi.useFakeTimers();
    const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
    const win = new EventTarget();
    const signals: AbortSignal[] = [];
    const run = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise(() => undefined);
    });
    const poller = createVisiblePoller({ intervalMs: 5000, run, doc, win } as never);
    await vi.advanceTimersByTimeAsync(4999);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);

    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(signals[0]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(20000);
    expect(run).toHaveBeenCalledTimes(1);

    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(run).toHaveBeenCalledTimes(2);
    poller.stop();
    expect(signals[1]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(20000);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
