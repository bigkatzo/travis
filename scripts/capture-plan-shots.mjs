/**
 * Capture /plan verification screenshots (mobile + desktop).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

async function boot(page, { profile = "Arik", tab = "flights", showPicker = false } = {}) {
  const url = showPicker
    ? `${base}?tab=${tab}`
    : `${base}?profile=${encodeURIComponent(profile)}&tab=${tab}`;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.evaluate(({ profile, showPicker }) => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    if (showPicker) {
      try { localStorage.removeItem("travis_profile"); } catch {}
      const ov = document.getElementById("pickerOverlay");
      if (ov) ov.classList.remove("hidden");
    } else {
      try { localStorage.setItem("travis_profile", profile); } catch {}
      document.getElementById("pickerOverlay")?.classList.add("hidden");
    }
  }, { profile, showPicker });
  await page.waitForTimeout(500);
}

const browser = await chromium.launch({ headless: true });

// Mobile
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();

  await boot(page, { showPicker: true });
  await page.waitForSelector(".picker-eyebrow, .picker-brand, .profile-tile", { timeout: 8000 });
  await page.waitForTimeout(600);
  await shot(page, "plan-mobile-01-profile-picker.png");

  await boot(page, { profile: "Arik", tab: "flights" });
  await page.waitForSelector("#flightsList", { timeout: 15000 });
  await page.waitForTimeout(1000);
  await shot(page, "plan-mobile-02-flights-dock.png");

  await page.locator(".bnav-travis").click({ force: true });
  await page.waitForSelector("#travisSheet:not(.hidden)", { timeout: 8000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const input = document.getElementById("travisInput");
    const form = document.getElementById("travisCompose");
    if (input && form) {
      input.value = "Cheapest nonstop flight";
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    }
  });
  await page.waitForTimeout(700);
  await shot(page, "plan-mobile-03-travis-assistant.png");
  await page.locator("#travisCloseBtn").click({ force: true }).catch(() => {});
  await page.waitForTimeout(200);

  await page.locator('.bottom-nav [data-nav="stays"]').click({ force: true });
  await page.waitForTimeout(1100);
  await shot(page, "plan-mobile-04-stays.png");

  await page.locator("#tabTriggerBtn").click({ force: true });
  await page.waitForSelector("#tabSummary .tab-net, #view-tab:not(.hidden)", { timeout: 8000 });
  await page.waitForTimeout(700);
  await shot(page, "plan-mobile-05-tab.png");
  await ctx.close();
}

// Desktop
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();

  await boot(page, { showPicker: true });
  await page.waitForSelector(".picker-eyebrow, .picker-brand, .profile-tile", { timeout: 8000 });
  await page.waitForTimeout(600);
  await shot(page, "plan-desktop-01-profile-picker.png");

  await boot(page, { profile: "Arik", tab: "flights" });
  await page.waitForSelector("#flightsList", { timeout: 15000 });
  await page.waitForTimeout(1000);
  await shot(page, "plan-desktop-02-flights.png");

  await page.locator(".dnav-travis").first().click({ force: true });
  await page.waitForSelector("#travisSheet:not(.hidden)", { timeout: 8000 });
  await page.evaluate(() => {
    const form = document.getElementById("travisCompose");
    const input = document.getElementById("travisInput");
    if (input && form) {
      input.value = "What's leading the vote?";
      form.requestSubmit();
    }
  });
  await page.waitForTimeout(700);
  await shot(page, "plan-desktop-03-travis-assistant.png");
  await page.locator("#travisCloseBtn").click({ force: true }).catch(() => {});

  await page.locator('.desktop-nav [data-nav="stays"]').click({ force: true });
  await page.waitForTimeout(1100);
  await shot(page, "plan-desktop-04-stays.png");

  await page.locator("#tabTriggerBtn").click({ force: true });
  await page.waitForTimeout(900);
  await shot(page, "plan-desktop-05-tab.png");
  await ctx.close();
}

await browser.close();
console.log("done");
