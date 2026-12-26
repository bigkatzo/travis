/**
 * Capture Plan calendar redesign screenshots (overview, Thursday, Saturday poll, empty day)
 * in light/dark × mobile/desktop.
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

function seedPayload(calDay) {
  return {
    ui: {
      nav: "plan",
      dates: "all",
      planTab: "calendar",
      calDay: calDay || null,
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

async function installSeed(context, theme, calDay) {
  const seed = seedPayload(calDay);
  await context.addInitScript(({ s, theme }) => {
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", theme);
      localStorage.setItem("travis_ui_state", JSON.stringify(s.ui));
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

  const liveVotes = structuredClone(seed.votes);
  await context.route("**/api/votes**", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      try {
        const body = req.postDataJSON() || {};
        const voter = body.voter;
        const itemId = body.itemId;
        if (voter && itemId) {
          if (!liveVotes[voter]) liveVotes[voter] = {};
          if (body.vote == null && !body.comment) delete liveVotes[voter][itemId];
          else {
            liveVotes[voter][itemId] = {
              vote: body.vote ?? null,
              comment: body.comment || "",
              at: new Date().toISOString(),
            };
          }
        }
      } catch { /* keep prior liveVotes */ }
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        votes: liveVotes,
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

async function gotoPlan(page) {
  await page.goto(`${base}?profile=Arik&tab=plan&plan=calendar`, { waitUntil: "networkidle" });
  await dismissChrome(page);
  await page.waitForSelector("#plan-calendar", { timeout: 20000 });
  await page.waitForTimeout(400);
}

async function openDay(page, iso) {
  const dayBtn = page.locator(`[data-open-day="${iso}"]`);
  if (await dayBtn.count()) {
    await dayBtn.first().click();
  } else {
    await page.evaluate((d) => {
      const st = window.__travisPlanState;
      if (st) st.calDay = d;
      document.querySelector('[data-nav="plan"]')?.click();
    }, iso);
  }
  await page.waitForSelector(".cal-day-view", { timeout: 15000 });
  await page.waitForTimeout(350);
}

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

async function assertNoWithdraw(page) {
  const html = await page.locator("#plan-calendar").innerHTML();
  if (/Withdraw(?! my pick)/.test(html) || /Withdrawn/.test(html)) {
    throw new Error("Found Withdraw/Withdrawn copy in calendar");
  }
  if (/2 options|Voting/.test(html) && /cal-poll-head/.test(html)) {
    // poll header should not include options/voting labels
    const head = await page.locator(".cal-poll-head-main").first().innerText().catch(() => "");
    if (/options|Voting/i.test(head)) throw new Error("Poll header still shows options/Voting: " + head);
  }
}

async function runViewport({ width, height, isMobile, theme, prefix }) {
  const browser = await chromium.launch({ headless: true });

  // Overview
  {
    const ctx = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: isMobile ? 2 : 1,
      isMobile,
      hasTouch: isMobile,
      colorScheme: theme,
    });
    await installSeed(ctx, theme, null);
    const page = await ctx.newPage();
    await gotoPlan(page);
    // Ensure overview (not day view)
    if (await page.locator(".cal-day-view").count()) {
      await page.locator("[data-cal-back]").click();
      await page.waitForSelector(".cal-day-list", { timeout: 10000 });
    }
    await assertNoWithdraw(page);
    // Saturday preview should be one row, not duplicate Charrúa
    const satCard = page.locator('[data-open-day="2027-05-29"]');
    if (await satCard.count()) {
      const text = await satCard.innerText();
      const charruaHits = (text.match(/Charrúa/g) || []).length;
      const optionHits = (text.match(/options/gi) || []).length;
      if (optionHits > 0) console.warn("WARN: overview still says options:", text);
      // Leading title may be El Señor Martín; Charrúa should not appear as its own row
      // (avatar-only rows don't include the name). Zero or one mention is fine if lead is Charrúa.
      console.log("Saturday overview text:", JSON.stringify(text.replace(/\s+/g, " ").trim()));
      if (charruaHits > 1) throw new Error("Duplicate Charrúa rows in overview");
    }
    await shot(page, `${prefix}-overview-${theme}.png`);
    await ctx.close();
  }

  // Thursday (wedding multi-hour anchors) — 2027-05-27 is typically Thursday wedding day
  {
    const ctx = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: isMobile ? 2 : 1,
      isMobile,
      hasTouch: isMobile,
      colorScheme: theme,
    });
    await installSeed(ctx, theme, "2027-05-27");
    const page = await ctx.newPage();
    await gotoPlan(page);
    if (!(await page.locator(".cal-day-view").count())) {
      await openDay(page, "2027-05-27");
    }
    await page.waitForSelector(".cal-day-sticky", { timeout: 10000 });
    await assertNoWithdraw(page);
    // Scroll to show multi-hour blocks
    await page.evaluate(() => {
      document.querySelector(".cal-timeline")?.scrollIntoView({ block: "start" });
    });
    await page.waitForTimeout(300);
    await shot(page, `${prefix}-thursday-${theme}.png`);
    await ctx.close();
  }

  // Saturday poll
  {
    const ctx = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: isMobile ? 2 : 1,
      isMobile,
      hasTouch: isMobile,
      colorScheme: theme,
    });
    await installSeed(ctx, theme, "2027-05-29");
    const page = await ctx.newPage();
    await gotoPlan(page);
    if (!(await page.locator(".cal-slot-poll").count())) {
      await openDay(page, "2027-05-29");
    }
    await page.waitForSelector(".cal-slot-poll", { timeout: 15000 });
    await page.evaluate(() => {
      document.querySelector(".cal-slot-poll")?.scrollIntoView({ block: "start", behavior: "instant" });
      window.scrollBy(0, -70);
    });
    await page.waitForTimeout(400);
    const html = await page.locator(".cal-slot-poll").innerHTML();
    if (!/El Señor Martín|Charrúa|Yes/.test(html)) throw new Error("Dinner poll incomplete");
    if (/Withdraw/.test(html)) throw new Error("Withdraw still present in poll");
    if (!/cal-poll-remove|aria-label="Remove/.test(html)) console.warn("WARN: remove control missing?");
    // Toggle vote: tap active Yes on Señor to clear
    const yesBtn = page.locator('.cal-poll-option [data-calvote="' + SENOR + ':yes"].active').first();
    if (await yesBtn.count()) {
      await yesBtn.click();
      await page.waitForTimeout(400);
      const pressed = await page.locator('.cal-poll-option [data-calvote="' + SENOR + ':yes"]').first().getAttribute("aria-pressed");
      if (pressed === "true") console.warn("WARN: vote may not have cleared");
      else console.log("vote toggle cleared OK");
    }
    await assertNoWithdraw(page);
    await shot(page, `${prefix}-saturday-poll-${theme}.png`);
    await ctx.close();
  }

  // Empty day — find a day with no items or use a quiet mid-week day after clearing view
  {
    const ctx = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: isMobile ? 2 : 1,
      isMobile,
      hasTouch: isMobile,
      colorScheme: theme,
    });
    // Mon 25 May is typically empty in the Madrid demo.
    await installSeed(ctx, theme, "2027-05-25");
    const page = await ctx.newPage();
    await gotoPlan(page);
    if (!(await page.locator(".cal-day-view").count())) {
      await openDay(page, "2027-05-25");
    }
    await page.waitForSelector(".cal-day-view, .cal-timeline", { timeout: 12000 });
    await page.waitForTimeout(300);
    await shot(page, `${prefix}-empty-day-${theme}.png`);
    await ctx.close();
  }

  await browser.close();
}

console.log("capturing mobile…");
await runViewport({ width: 390, height: 844, isMobile: true, theme: "light", prefix: "cal-mobile" });
await runViewport({ width: 390, height: 844, isMobile: true, theme: "dark", prefix: "cal-mobile" });
console.log("capturing desktop…");
await runViewport({ width: 1440, height: 900, isMobile: false, theme: "light", prefix: "cal-desktop" });
await runViewport({ width: 1440, height: 900, isMobile: false, theme: "dark", prefix: "cal-desktop" });
console.log("done");
