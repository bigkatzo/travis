/**
 * Measure fixed header vs first content card overlap on /plan views.
 */
import { chromium } from "playwright";

const BASE = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";

async function boot(page, { profile = "Arik", tab = "explore", explore = "flights" } = {}) {
  const qs = new URLSearchParams({ profile, tab, explore, trip: "rafa-maia-madrid-2027" });
  await page.goto(`${BASE}?${qs}`, { waitUntil: "networkidle", timeout: 45000 });
  await page.evaluate(({ profile }) => {
    try {
      localStorage.setItem("travis_profile", profile);
    } catch {}
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  }, { profile });
  await page.waitForTimeout(1200);
}

async function measure(page, label) {
  const data = await page.evaluate(() => {
    const header = document.getElementById("planChrome") || document.querySelector(".header");
    const pad = getComputedStyle(document.documentElement).getPropertyValue("--plan-chrome-pad").trim();
    const padInline = document.documentElement.style.getPropertyValue("--plan-chrome-pad");
    const hdr = header?.getBoundingClientRect();
    const main = document.querySelector(".main");
    const mainPad = main ? getComputedStyle(main).paddingTop : null;
    const hasSync = typeof window.__syncPlanChromeMetrics === "function";
    if (hasSync) window.__syncPlanChromeMetrics();
    const padAfter = getComputedStyle(document.documentElement).getPropertyValue("--plan-chrome-pad").trim();
    const hdrAfter = header?.getBoundingClientRect();

    const selectors = {
      flights: "#flightsList .card, #flightsList article, #explore-flights .card, #explore-flights article",
      stays: "#staysGrid .card, #explore-stays .card, #explore-stays article",
      activities: "#exploreActList .pick-card, #explore-activities .pick-card, #explore-activities .card",
      plan: "#view-plan .cal-day-card, #plan-calendar .cal-day-card",
      votes: "#rankList .res-card, #view-results .res-card, #finalPicks .fp-item",
      tab: "#view-tab .tab-summary, #tabExpenseList .tab-expense-row",
    };
    const found = {};
    for (const [k, sel] of Object.entries(selectors)) {
      const el = document.querySelector(sel);
      if (!el) { found[k] = null; continue; }
      const r = el.getBoundingClientRect();
      found[k] = {
        top: Math.round(r.top),
        height: Math.round(r.height),
        parentHidden: !!el.closest(".hidden"),
        text: (el.textContent || "").trim().slice(0, 40),
      };
    }

    const pageTitle = document.querySelector("#view-explore .page-title, #view-plan .page-title, #view-results .page-title, #view-tab .page-title, .page-title");
    return {
      pad,
      padInline,
      padAfter,
      mainPad,
      hasSync,
      header: hdr ? { top: Math.round(hdr.top), bottom: Math.round(hdr.bottom), height: Math.round(hdr.height), hidden: header.classList.contains("is-chrome-hidden"), id: header.id, className: header.className } : null,
      headerAfter: hdrAfter ? { bottom: Math.round(hdrAfter.bottom), height: Math.round(hdrAfter.height) } : null,
      found,
      pageTitle: pageTitle ? { top: Math.round(pageTitle.getBoundingClientRect().top), text: pageTitle.textContent.trim().slice(0, 40) } : null,
      scrollY: window.scrollY,
      flightsListChildren: document.getElementById("flightsList")?.children?.length ?? -1,
      nav: window.state?.nav,
      exploreTab: window.state?.exploreTab,
    };
  });

  const bottom = data.headerAfter?.bottom ?? data.header?.bottom ?? 0;
  const active = Object.entries(data.found).filter(([, v]) => v && !v.parentHidden);
  const overlaps = active.filter(([, v]) => v.top < bottom - 1).map(([k, v]) => `${k}@${v.top}<${bottom}`);
  console.log(`\n=== ${label} ===`);
  console.log(JSON.stringify(data, null, 2));
  console.log(overlaps.length ? "OVERLAP: " + overlaps.join("; ") : "OK clear");
  return { label, bottom, overlaps, data };
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const page = await ctx.newPage();
page.on("pageerror", e => console.log("PAGEERROR", e.message));
page.on("console", m => { if (m.type() === "error") console.log("CONSOLE", m.text()); });

const results = [];
await boot(page, { explore: "flights" });
results.push(await measure(page, "Explore Flights (boot)"));

await page.evaluate(() => {
  document.querySelector('[data-explore="stays"]')?.click();
});
await page.waitForTimeout(500);
results.push(await measure(page, "Explore Stays (click)"));

await page.evaluate(() => {
  document.querySelector('[data-explore="activities"]')?.click();
});
await page.waitForTimeout(500);
results.push(await measure(page, "Explore Activities (click)"));

await page.evaluate(() => {
  document.querySelector('[data-nav="plan"]')?.click();
});
await page.waitForTimeout(500);
results.push(await measure(page, "Plan (click)"));

await page.evaluate(() => {
  document.querySelector('[data-nav="results"]')?.click();
});
await page.waitForTimeout(500);
results.push(await measure(page, "Votes (click)"));

await page.evaluate(() => {
  document.querySelector('[data-nav="tab"]')?.click();
});
await page.waitForTimeout(500);
results.push(await measure(page, "Tab (click)"));

await page.evaluate(() => {
  document.querySelector('[data-nav="explore"]')?.click();
});
await page.waitForTimeout(300);
await page.evaluate(() => {
  document.querySelector('[data-explore="flights"]')?.click();
});
await page.waitForTimeout(300);
await page.evaluate(() => window.scrollTo(0, 500));
await page.waitForTimeout(400);
await page.evaluate(() => document.querySelector('[data-explore="stays"]')?.click());
await page.waitForTimeout(500);
results.push(await measure(page, "After scroll-hide → Stays"));

console.log("\n==== SUMMARY ====");
for (const r of results) {
  const pad = r.data.padAfter || r.data.pad;
  console.log(`${r.label}: pad=${pad} hdrBottom=${r.bottom} ${r.overlaps.length ? "FAIL " + r.overlaps.join("|") : "pass"}`);
}

await browser.close();
process.exit(results.some(r => r.overlaps.length) ? 1 : 0);
