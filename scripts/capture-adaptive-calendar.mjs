/**
 * Capture adaptive calendar: pre-trip + core + post-trip (mobile + desktop).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan";

const FLIGHT_ID = "flt-ux-25-1-0115";
const STAY_ID = "stay-bastardo";

function seedPayload() {
  const at = new Date().toISOString();
  return {
    ui: {
      nav: "plan",
      dates: "4n",
      planTab: "calendar",
      calDay: null,
      datesOpen: false,
    },
    cal: {
      version: 1,
      entries: [
        {
          id: "cal-seed-dinner",
          date: "2027-05-25",
          start: "20:00",
          durationMin: 90,
          title: "Pre-trip dinner",
          place: "Malasaña",
          notes: "Warm-up night",
          category: "food",
          sourceId: "xp-custom-seed",
          locked: false,
        },
        {
          id: "cal-seed-bcn",
          date: "2027-06-02",
          start: "11:00",
          durationMin: 180,
          title: "Barcelona day",
          place: "Barcelona",
          notes: "Post-trip",
          category: "activity",
          sourceId: "xp-custom-bcn",
          locked: false,
        },
      ],
      customActivities: [
        { id: "xp-custom-seed", name: "Pre-trip dinner", area: "Malasaña", tag: "Food", note: "", category: "Food", couple: false },
        { id: "xp-custom-bcn", name: "Barcelona day", area: "Barcelona", tag: "Activity", note: "", category: "Activity", couple: false },
      ],
      extraDates: ["2027-05-25", "2027-06-02"],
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
  };
}

async function installSeed(context) {
  const seed = seedPayload();
  await context.addInitScript((s) => {
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", "light");
      localStorage.setItem("travis_ui_state", JSON.stringify(s.ui));
      localStorage.setItem("travis_calendar_v1", JSON.stringify(s.cal));
      localStorage.setItem("travis_votes_cache", JSON.stringify(s.votes));
    } catch {}
  }, seed);

  await context.route("**/api/votes**", async (route) => {
    const s = seedPayload();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        votes: s.votes,
        activity: [],
        proposals: {},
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

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

async function openAdaptiveCalendar(page, { showPostCtrl = false } = {}) {
  await page.goto(`${base}?profile=Arik&tab=plan&plan=calendar`, { waitUntil: "domcontentloaded" });
  await dismissChrome(page);
  await page.waitForSelector(".cal-edge-btn, .cal-day-card, #plan-calendar", { timeout: 20000 });
  await page.evaluate(() => {
    document.querySelector('[data-plan-tab="calendar"]')?.click();
  });
  await page.waitForTimeout(700);
  const pre = page.locator("[data-add-pre-day]");
  const post = page.locator("[data-add-post-day]");
  await pre.waitFor({ timeout: 10000 });
  await post.waitFor({ timeout: 5000 });
  // Pin the edge control into the viewport (chrome is sticky)
  await page.evaluate((wantPost) => {
    const target = wantPost
      ? document.querySelector("[data-add-post-day]")
      : document.querySelector("[data-add-pre-day]");
    target?.scrollIntoView({ block: "start", behavior: "instant" });
    // Nudge so sticky header doesn't cover the control
    window.scrollBy(0, -72);
  }, showPostCtrl);
  await page.waitForTimeout(400);
}

const browser = await chromium.launch({ headless: true });

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await installSeed(ctx);
  const page = await ctx.newPage();
  await openAdaptiveCalendar(page, { showPostCtrl: false });
  // Confirm adaptive markers present
  const html = await page.locator("#plan-calendar").innerHTML();
  if (!/Pre-trip/.test(html)) console.warn("WARN: Pre-trip pill missing");
  if (!/Post-trip/.test(html)) console.warn("WARN: Post-trip pill missing");
  if (!/Outbound|Return|Flight|Check-in|Pre-trip dinner/.test(html)) {
    console.warn("WARN: expected flight/activity preview missing");
  }
  if (!(await page.locator("[data-add-pre-day]").isVisible())) {
    console.warn("WARN: + Pre-trip day control not visible");
  }
  await shot(page, "adaptive-calendar-mobile.png");
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  await installSeed(ctx);
  const page = await ctx.newPage();
  await openAdaptiveCalendar(page, { showPostCtrl: false });
  // Desktop: keep pre control + first days + sidebar overview in frame
  await page.evaluate(() => {
    document.querySelector("[data-add-pre-day]")?.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await page.waitForTimeout(300);
  await shot(page, "adaptive-calendar-desktop.png");
  await ctx.close();
}

await browser.close();
console.log("done");
