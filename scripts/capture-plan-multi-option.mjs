/**
 * Capture Plan multi-option slot voting screenshots (mobile dark/light + desktop light).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan";

const SENOR = "rec-mr-el-senor-martin";
const CHARRUA = "rec-mr-charrua";
const at = "2026-12-25T22:00:00.000Z";

function seedPayload() {
  return {
    ui: {
      nav: "plan",
      dates: "all",
      planTab: "calendar",
      calDay: "2027-05-29",
      datesOpen: false,
    },
    cal: {
      version: 1,
      entries: [
        {
          id: "cal-seed-sat-dinner-senor",
          date: "2027-05-29",
          start: "20:30",
          durationMin: 90,
          title: "El Señor Martín",
          place: "Salesas",
          notes: "Seafood, cooked simply.",
          category: "food",
          sourceId: SENOR,
          locked: false,
        },
        {
          id: "cal-seed-sat-dinner-charrua",
          date: "2027-05-29",
          start: "20:30",
          durationMin: 90,
          title: "Charrúa",
          place: "Salesas",
          notes: "Uruguayan, and all about the grill.",
          category: "food",
          sourceId: CHARRUA,
          locked: false,
        },
      ],
      customActivities: [],
      extraDates: [],
      seedMarks: ["sat-dinner-poll-v1"],
    },
    votes: {
      Arik: {
        [SENOR]: { vote: "yes", comment: "", at },
        [CHARRUA]: { vote: "maybe", comment: "", at },
      },
      Batya: {
        [SENOR]: { vote: "yes", comment: "", at },
        [CHARRUA]: { vote: "yes", comment: "", at },
      },
      Adina: {
        [SENOR]: { vote: "yes", comment: "", at },
        [CHARRUA]: { vote: "yes", comment: "", at },
      },
      "Eitan & Gabi": {
        [SENOR]: { vote: "yes", comment: "", at },
        [CHARRUA]: { vote: "maybe", comment: "", at },
      },
      "Noy & Sebas": {
        [SENOR]: { vote: "yes", comment: "", at },
        [CHARRUA]: { vote: "maybe", comment: "", at },
      },
    },
  };
}

async function installSeed(context, theme) {
  const seed = seedPayload();
  await context.addInitScript(({ s, theme }) => {
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", theme);
      localStorage.setItem("travis_ui_state", JSON.stringify(s.ui));
      // Trip-scoped + legacy keys so hydrate always finds the seed.
      const calKeys = [
        "travis_calendar_v1",
        "travis_trip_rafa-maia-madrid-2027_calendar_v1",
      ];
      for (const k of calKeys) localStorage.setItem(k, JSON.stringify(s.cal));
      const voteKeys = [
        "travis_votes_cache",
        "travis_trip_rafa-maia-madrid-2027_votes_cache",
      ];
      for (const k of voteKeys) localStorage.setItem(k, JSON.stringify(s.votes));
    } catch {}
  }, { s: seed, theme });

  await context.route("**/api/votes**", async (route) => {
    const s = seedPayload();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        votes: s.votes,
        activity: [],
        proposals: [],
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
    document.documentElement.setAttribute("data-theme", localStorage.getItem("travis_theme") || "light");
  });
}

async function openDinnerPoll(page) {
  await page.goto(`${base}?profile=Arik&tab=plan&plan=calendar`, { waitUntil: "networkidle" });
  await dismissChrome(page);
  await page.waitForSelector("#plan-calendar", { timeout: 20000 });
  // Prefer restored day view from ui.calDay; otherwise open Sat 29 via day card.
  const poll = page.locator(".cal-slot-poll");
  if (!(await poll.count())) {
    const dayBtn = page.locator('[data-open-day="2027-05-29"]');
    if (await dayBtn.count()) {
      await dayBtn.first().click();
    } else {
      await page.evaluate(() => {
        const st = window.__travisPlanState;
        if (st) {
          st.calDay = "2027-05-29";
          st.nav = "plan";
          st.dates = "all";
        }
        document.querySelector('[data-nav="plan"]')?.click();
      });
      await page.waitForTimeout(300);
      await page.evaluate(() => {
        const st = window.__travisPlanState;
        if (st) st.calDay = "2027-05-29";
        // Force re-render via plan nav again after calDay set
        document.querySelector('[data-nav="plan"]')?.click();
      });
    }
  }
  await page.waitForSelector(".cal-slot-poll", { timeout: 20000 });
  await page.evaluate(() => {
    const poll = document.querySelector(".cal-slot-poll");
    if (!poll) return;
    // Keep the full poll (header + both options + vote rows) in frame.
    poll.scrollIntoView({ block: "start", behavior: "instant" });
    window.scrollBy(0, -56);
  });
  await page.waitForTimeout(500);
  const html = await page.locator(".cal-slot-poll").innerHTML();
  if (!/El Señor Martín|Charrúa|Leading|Yes/.test(html)) {
    console.warn("WARN: dinner poll content incomplete");
  }
}

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

const browser = await chromium.launch({ headless: true });

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
  });
  await installSeed(ctx, "dark");
  const page = await ctx.newPage();
  await openDinnerPoll(page);
  await shot(page, "plan-multi-option-dark-mobile.png");
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
  });
  await installSeed(ctx, "light");
  const page = await ctx.newPage();
  await openDinnerPoll(page);
  await shot(page, "plan-multi-option-light-mobile.png");
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: "light",
  });
  await installSeed(ctx, "light");
  const page = await ctx.newPage();
  await openDinnerPoll(page);
  await shot(page, "plan-multi-option-light-desktop.png");
  await ctx.close();
}

await browser.close();
console.log("done");
