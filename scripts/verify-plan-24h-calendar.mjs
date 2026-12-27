/**
 * Verify Plan day-grid 24h adaptive window: Early/Late strips,
 * auto-expand for overnight items, and +1d badge rendering.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";
const CAL_KEY = "travis_trip_rafa-maia-madrid-2027_calendar_v1";

const failures = [];
function assert(cond, msg) {
  if (!cond) {
    failures.push(msg);
    console.error("FAIL:", msg);
  } else {
    console.log("ok:", msg);
  }
}

async function seed(context, entries) {
  const cal = {
    version: 1,
    entries,
    customActivities: [],
    extraDates: [],
    seedMarks: ["verify-24h-v1"],
  };
  await context.addInitScript((payload) => {
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", "dark");
      localStorage.setItem("travis_ui_state", JSON.stringify({
        nav: "plan",
        planTab: "calendar",
        calDay: "2027-05-29",
        dates: "all",
      }));
      localStorage.setItem(payload.key, JSON.stringify(payload.cal));
      localStorage.setItem("travis_calendar_v1", JSON.stringify(payload.cal));
    } catch {}
  }, { key: CAL_KEY, cal });
}

async function openDay(page) {
  await page.goto(`${base}?profile=Arik&tab=plan&plan=calendar`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForSelector("#plan-calendar .cal-timeline, #plan-calendar .cal-day-card", { timeout: 20000 });
  // If overview cards show, open the seeded day.
  const dayBtn = page.locator('[data-open-day="2027-05-29"]');
  if (await dayBtn.count()) {
    await dayBtn.first().click();
    await page.waitForSelector("#plan-calendar .cal-timeline", { timeout: 15000 });
  }
  await page.waitForTimeout(300);
}

const browser = await chromium.launch({ headless: true });

// Compact default: Early + Late strips, no overnight rows.
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await seed(ctx, [{
    id: "cal-day",
    date: "2027-05-29",
    start: "14:00",
    end: "15:00",
    durationMin: 60,
    title: "Daytime lunch",
    place: "Malasaña",
    notes: "",
    category: "food",
    sourceId: null,
    locked: false,
  }]);
  const page = await ctx.newPage();
  await openDay(page);
  const html = await page.locator("#plan-calendar .cal-timeline").innerHTML();
  assert(/data-cal-toggle-band="early"/.test(html), "Early strip present when early hours collapsed");
  assert(/data-cal-toggle-band="late"/.test(html), "Late strip present when late hours collapsed");
  assert(!/is-next-day/.test(html), "no +1d hour rows on compact day");
  assert(/00:00-08:00/.test(html), "Early strip copy shows 00:00-08:00");
  assert(/23:00\+/.test(html), "Late strip copy shows 23:00+");

  await page.locator('[data-cal-toggle-band="early"]').click();
  await page.waitForTimeout(200);
  const earlyOpen = await page.locator("#plan-calendar .cal-timeline").innerHTML();
  assert(/cal-hour-label[^>]*>\s*00:00/.test(earlyOpen) || /">00:00</.test(earlyOpen), "manual Early expand reveals 00:00");
  assert(!/data-cal-toggle-band="early"[^>]*aria-expanded="false"/.test(earlyOpen), "Early strip no longer collapsed");

  await page.screenshot({ path: join(OUT, "plan-24h-compact-early-open.png"), fullPage: false });
  await ctx.close();
}

// Overnight club: auto-expand late, +1d badge, no Late strip.
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await seed(ctx, [{
    id: "cal-club",
    date: "2027-05-29",
    start: "22:30",
    end: "02:30",
    durationMin: 240,
    title: "Afterparty",
    place: "Madrid",
    notes: "",
    category: "activity",
    sourceId: null,
    locked: false,
  }]);
  const page = await ctx.newPage();
  await openDay(page);
  const html = await page.locator("#plan-calendar .cal-timeline").innerHTML();
  assert(/cal-plus1d/.test(html), "+1d badge on midnight-crossing card");
  assert(/is-next-day/.test(html), "extended next-day hour rows rendered");
  assert(/02:00/.test(html), "overnight end hour visible");
  assert(!/data-cal-toggle-band="late"/.test(html), "Late strip hidden when auto-expanded");
  assert(/data-cal-toggle-band="early"/.test(html), "Early strip still available");

  // Add sheet exposes full-day Start/End selects (TravisSelect, not native).
  await page.locator(".cal-add-fab").click();
  await page.waitForSelector("[data-cal-start], [data-travis-select][data-cal-start]", { timeout: 10000 });
  const sheet = await page.locator("#sheetContent").innerHTML();
  assert(/data-cal-start/.test(sheet) && /data-cal-end/.test(sheet), "Add sheet has Start and End Travis selects");
  assert(!/<select[\s>]/i.test(sheet), "no native select in Add sheet");
  assert(/cal-when-hint/.test(sheet), "overnight hint present");

  await page.screenshot({ path: join(OUT, "plan-24h-overnight-plus1d.png"), fullPage: false });
  await ctx.close();
}

// Early red-eye: auto-expand early, no Early strip.
{
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  await seed(ctx, [{
    id: "cal-redeye",
    date: "2027-05-29",
    start: "01:15",
    end: "05:00",
    durationMin: 225,
    title: "Red-eye landing",
    place: "MAD",
    notes: "",
    category: "travel",
    sourceId: null,
    locked: false,
  }]);
  const page = await ctx.newPage();
  await openDay(page);
  const html = await page.locator("#plan-calendar .cal-timeline").innerHTML();
  assert(/01:00|01:15/.test(html), "early hour visible after auto-expand");
  assert(!/data-cal-toggle-band="early"/.test(html), "Early strip hidden when auto-expanded");
  assert(/data-cal-toggle-band="late"/.test(html), "Late strip still available on early-only day");
  await page.screenshot({ path: join(OUT, "plan-24h-early-redeye.png"), fullPage: false });
  await ctx.close();
}

await browser.close();

if (failures.length) {
  console.error("\n" + failures.length + " failure(s)");
  process.exit(1);
}
console.log("\nverify-plan-24h-calendar: all checks passed");
