import { describe, expect, it } from "vitest";

/** Mirrors public/plan/app.js rebuildLiveDateWindows chip labels. */
function nightsBetweenIso(arrive: string, depart: string): number {
  const a = Date.parse(`${arrive}T00:00:00Z`);
  const b = Date.parse(`${depart}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function shiftIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatRangeChipLabel(arrive: string, depart: string, nights: number): string {
  const aDay = Number(arrive.slice(8, 10));
  const bDay = Number(depart.slice(8, 10));
  const aMon = MONTHS[Number(arrive.slice(5, 7)) - 1];
  const bMon = MONTHS[Number(depart.slice(5, 7)) - 1];
  const range =
    aMon === bMon
      ? `${aDay} – ${bDay} ${aMon}`
      : `${aDay} ${aMon} – ${bDay} ${bMon}`;
  return `${range} · ${nights} night${nights === 1 ? "" : "s"}`;
}

function rebuildLiveDateWindows(startDate: string, endDate: string) {
  const nights = Math.max(1, nightsBetweenIso(startDate, endDate) || 1);
  return [
    { key: "all", label: "All dates" },
    {
      key: "anchor",
      label: formatRangeChipLabel(startDate, endDate, nights),
      arrive: startDate,
      depart: endDate,
    },
    {
      key: "flex-m1",
      label: formatRangeChipLabel(shiftIso(startDate, -1), shiftIso(endDate, -1), nights),
      arrive: shiftIso(startDate, -1),
      depart: shiftIso(endDate, -1),
    },
    {
      key: "flex-p1",
      label: formatRangeChipLabel(shiftIso(startDate, 1), shiftIso(endDate, 1), nights),
      arrive: shiftIso(startDate, 1),
      depart: shiftIso(endDate, 1),
    },
  ];
}

describe("dynamic Explore date chips", () => {
  it("builds February Tulum chips from real trip dates (not Madrid May)", () => {
    const chips = rebuildLiveDateWindows("2026-02-10", "2026-02-15");
    expect(chips.some((c) => /May/.test(c.label))).toBe(false);
    expect(chips.find((c) => c.key === "anchor")?.label).toMatch(/10 – 15 Feb/);
    expect(chips.find((c) => c.key === "flex-m1")?.arrive).toBe("2026-02-09");
    expect(chips.find((c) => c.key === "flex-p1")?.depart).toBe("2026-02-16");
  });
});
