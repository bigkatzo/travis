/**
 * Capture calendar day-list, hourly day view, and add-activity sheet.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan";

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const page = await ctx.newPage();

await page.goto(`${base}?profile=Arik&tab=plan&plan=calendar`, { waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  document.getElementById("splash")?.classList.add("hidden");
  document.getElementById("splash")?.remove();
  try { localStorage.removeItem("travis_ui_state"); } catch {}
  try { localStorage.removeItem("travis_calendar_v1"); } catch {}
  try { localStorage.setItem("travis_profile", "Arik"); } catch {}
  document.getElementById("pickerOverlay")?.classList.add("hidden");
});
await page.reload({ waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  document.getElementById("splash")?.classList.add("hidden");
  document.getElementById("splash")?.remove();
  document.getElementById("pickerOverlay")?.classList.add("hidden");
});
await page.waitForSelector(".cal-day-card, #plan-calendar", { timeout: 15000 });
await page.waitForTimeout(800);
await shot(page, "calendar-day-by-day-overview.png");

const thu = page.locator('.cal-day-card[data-open-day="2027-05-27"]');
await thu.click({ force: true });
await page.waitForSelector(".cal-timeline, .cal-day-view", { timeout: 8000 });
await page.waitForTimeout(600);
await shot(page, "calendar-hourly-thu-27.png");

const addSlot = page.locator(".cal-slot-add").first();
if (await addSlot.count()) {
  await addSlot.click({ force: true });
} else {
  await page.locator(".cal-add-top").click({ force: true });
}
await page.waitForSelector("#sheetBackdrop:not(.hidden) .cal-mode-tabs, #sheetContent .cal-mode-tab", { timeout: 8000 });
await page.waitForTimeout(500);
await shot(page, "calendar-add-activity-sheet.png");

await page.locator("[data-close-sheet]").first().click({ force: true });
await page.waitForTimeout(400);
await page.locator("[data-cal-back]").click({ force: true });
await page.waitForSelector(".cal-day-card", { timeout: 8000 });

await page.goto(`${base}?profile=Arik&tab=explore&explore=activities`, { waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  document.getElementById("splash")?.classList.add("hidden");
  document.getElementById("pickerOverlay")?.classList.add("hidden");
});
await page.waitForSelector("#exploreActList .pick-card", { timeout: 12000 });
await page.waitForTimeout(500);
await shot(page, "calendar-explore-add-to-calendar.png");

await browser.close();
console.log("done");
