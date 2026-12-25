/**
 * Verify flexible Plan calendar: free date pick, trip range edit, flight sync.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan";
const FLIGHT_ID = "flt-ux-25-1-0115"; // Tue 25 May – Tue 1 Jun
const STAY_ID = "stay-bastardo";
const CAL_KEY = "travis_trip_rafa-maia-madrid-2027_calendar_v1";

function seedPayload({ manual = false, theme = "light" } = {}) {
  const at = new Date().toISOString();
  return {
    theme,
    ui: {
      nav: "plan",
      dates: "all",
      planTab: "calendar",
      calDay: null,
      datesOpen: false,
      planArrive: manual ? "2027-05-24" : null,
      planDepart: manual ? "2027-06-02" : null,
      planDatesManual: manual,
    },
    cal: {
      version: 1,
      entries: [
        {
          id: "cal-seed-dinner",
          date: "2027-05-17",
          start: "20:00",
          durationMin: 90,
          title: "Early dinner",
          place: "Malasaña",
          notes: "Week before",
          category: "food",
          sourceId: "xp-custom-seed",
          locked: false,
        },
      ],
      customActivities: [
        { id: "xp-custom-seed", name: "Early dinner", area: "Malasaña", tag: "Food", note: "", category: "Food", couple: false },
      ],
      extraDates: ["2027-05-17"],
      seedMarks: ["sat-dinner-poll-v1"],
    },
    votes: {
      Arik: {
        [FLIGHT_ID]: { vote: "yes", at },
        [STAY_ID]: { vote: "yes", at },
      },
      Batya: {
        [FLIGHT_ID]: { vote: "yes", at },
      },
    },
    locks: { [FLIGHT_ID]: true, [STAY_ID]: true },
  };
}

async function installSeed(context, opts) {
  const seed = seedPayload(opts);
  await context.addInitScript((s) => {
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", s.theme);
      localStorage.setItem("travis_ui_state", JSON.stringify(s.ui));
      localStorage.setItem("travis_trip_rafa-maia-madrid-2027_calendar_v1", JSON.stringify(s.cal));
      localStorage.setItem("travis_calendar_v1", JSON.stringify(s.cal));
      localStorage.setItem("travis_votes_cache", JSON.stringify(s.votes));
      localStorage.setItem("travis_trip_rafa-maia-madrid-2027_votes_cache", JSON.stringify(s.votes));
      localStorage.setItem("travis_trip_rafa-maia-madrid-2027_locks", JSON.stringify(s.locks));
      localStorage.setItem("travis_locks", JSON.stringify(s.locks));
    } catch {}
  }, seed);

  await context.route("**/api/votes**", async (route) => {
    const s = seedPayload(opts);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        votes: s.votes,
        activity: [],
        proposals: {},
        locks: s.locks,
        round2: { flight: { votes: {}, proposers: {} }, stay: { votes: {}, proposers: {} } },
        storeMeta: { demo: true },
      }),
    });
  });
}

async function dismissChrome(page) {
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
}

async function openPlan(page) {
  await page.goto(`${base}?profile=Arik&tab=plan&plan=calendar`, { waitUntil: "domcontentloaded" });
  await dismissChrome(page);
  await page.waitForSelector("#plan-calendar .cal-day-card, #plan-calendar .cal-range-bar", { timeout: 20000 });
  await page.waitForTimeout(500);
}

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
  return path;
}

const failures = [];
function assert(cond, msg) {
  if (!cond) {
    failures.push(msg);
    console.error("FAIL:", msg);
  } else {
    console.log("ok:", msg);
  }
}

const browser = await chromium.launch({ headless: true });

// --- Light mobile: free date pick + gap label + flight-adapted range ---
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await installSeed(ctx, { theme: "light", manual: false });
  const page = await ctx.newPage();
  await openPlan(page);

  const html = await page.locator("#plan-calendar").innerHTML();
  assert(/From flight|Sync to flight|Edit/.test(html), "range bar / flight source visible");
  assert(/Pre-trip/.test(html), "pre-trip day present (May 17)");
  assert(/1 week later|7 days later/.test(html), "non-contiguous gap label present");
  assert(/data-add-pre-day/.test(html), "+ Pre-trip day control present");

  // Open free date picker
  await page.locator("[data-add-pre-day]").click();
  await page.waitForSelector("[data-pick-date], [data-quick-date]", { timeout: 8000 });
  assert(await page.locator("[data-pick-date]").isVisible(), "date input visible in sheet");
  assert(await page.locator("[data-quick-date]").count() >= 2, "quick shortcuts present");
  await shot(page, "flexible-cal-add-day-sheet-mobile-light.png");

  // Pick a week-before-ish date via input (May 16)
  await page.locator("[data-pick-date]").fill("2027-05-16");
  await page.locator("[data-pick-confirm]").click();
  await page.waitForTimeout(600);
  const afterAdd = await page.locator("#plan-calendar").innerHTML();
  assert(/2027-05-16|May 16|16/.test(afterAdd) || /Pre-trip/.test(afterAdd), "new pre day added");
  // Confirm May 16 card exists
  const may16 = page.locator('[data-open-day="2027-05-16"]');
  assert(await may16.count() > 0, "May 16 day card exists");
  await shot(page, "flexible-cal-week-before-mobile-light.png");

  // Open day view
  await may16.first().click();
  await page.waitForSelector(".cal-day-view, .cal-day-strip", { timeout: 8000 });
  assert(await page.locator(".cal-day-strip").isVisible(), "day strip visible on May 16");
  await shot(page, "flexible-cal-day-view-mobile-light.png");
  await page.locator("[data-cal-back]").click();
  await page.waitForTimeout(400);

  // Edit trip range
  await page.locator("[data-edit-trip-range]").first().click();
  await page.waitForSelector("[data-range-arrive]", { timeout: 8000 });
  await page.locator("[data-range-arrive]").fill("2027-05-26");
  await page.locator("[data-range-depart]").fill("2027-05-31");
  await page.locator("[data-range-save]").click();
  await page.waitForTimeout(600);
  const afterRange = await page.locator("#plan-calendar").innerHTML();
  assert(/Custom|Sync to flight/.test(afterRange), "manual override shows sync pill or Custom");
  await shot(page, "flexible-cal-range-edited-mobile-light.png");

  // Sync back to flight
  if (await page.locator("[data-sync-flight-dates]").count()) {
    await page.locator("[data-sync-flight-dates]").first().click();
    await page.waitForTimeout(500);
  }
  const afterSync = await page.locator("#plan-calendar").innerHTML();
  assert(/From flight/.test(afterSync), "synced back to flight source");
  await shot(page, "flexible-cal-synced-mobile-light.png");

  await ctx.close();
}

// --- Dark mobile ---
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
  });
  await installSeed(ctx, { theme: "dark", manual: true });
  const page = await ctx.newPage();
  await openPlan(page);
  const html = await page.locator("#plan-calendar").innerHTML();
  assert(/Sync to flight/.test(html), "sync pill when manual differs from flight (dark)");
  await shot(page, "flexible-cal-sync-pill-mobile-dark.png");
  await page.locator("[data-add-post-day]").click();
  await page.waitForSelector("[data-pick-date]", { timeout: 8000 });
  await shot(page, "flexible-cal-add-post-sheet-mobile-dark.png");
  await page.locator("[data-close-sheet]").first().click();
  await ctx.close();
}

// --- Desktop light ---
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  await installSeed(ctx, { theme: "light", manual: false });
  const page = await ctx.newPage();
  await openPlan(page);
  assert(await page.locator(".plan-side-card").isVisible(), "desktop dates aside visible");
  await shot(page, "flexible-cal-overview-desktop-light.png");
  await page.locator("[data-add-pre-day]").click();
  await page.waitForSelector("[data-pick-date]", { timeout: 8000 });
  await shot(page, "flexible-cal-add-sheet-desktop-light.png");
  await ctx.close();
}

// --- Desktop dark ---
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: "dark",
  });
  await installSeed(ctx, { theme: "dark", manual: false });
  const page = await ctx.newPage();
  await openPlan(page);
  await shot(page, "flexible-cal-overview-desktop-dark.png");
  await ctx.close();
}

await browser.close();

if (failures.length) {
  console.error("\n" + failures.length + " failure(s)");
  process.exit(1);
}
console.log("\nall checks passed");
