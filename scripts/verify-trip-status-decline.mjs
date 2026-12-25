/**
 * Verify Home readiness status + Can't make it / Rejoin flow.
 * Captures light/dark × desktop/mobile screenshots under /opt/cursor/artifacts.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
mkdirSync(OUT, { recursive: true });

async function goHome(page) {
  await page.evaluate(() => {
    try {
      if (typeof setNav === "function") setNav("home");
      else document.querySelector('[data-nav="home"]')?.click();
    } catch {}
  });
  await page.waitForTimeout(400);
}

async function ensureGoing(page) {
  const rejoin = page.locator('[data-leave-action="rejoin"]');
  if (await rejoin.count()) {
    await rejoin.click();
    await page.waitForTimeout(900);
  }
  await page.locator('[data-leave-action="ask"]').waitFor({ timeout: 10000 });
}

async function dismissSplashAndPickProfile(page) {
  await page.goto(`${BASE}/plan`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const el = document.getElementById("splash");
    if (el) el.classList.add("hidden");
    document.querySelector(".splash")?.classList?.add("hidden");
  });
  const tile = page.locator(".profile-tile, [data-pick]").first();
  if (await tile.count()) {
    await tile.click();
    await page.waitForTimeout(700);
  } else if (await page.locator("#pickerSkip").count()) {
    await page.locator("#pickerSkip").click();
    await page.waitForTimeout(400);
  }
  await goHome(page);
  await page.waitForSelector(".home-readiness, .home-status", { timeout: 15000 });
  await page.locator(".home-status").scrollIntoViewIfNeeded();
  await ensureGoing(page);
  await page.locator(".home-status").scrollIntoViewIfNeeded();
}

async function shot(page, name) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

async function runViewport(browser, { w, h, suffix }) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await dismissSplashAndPickProfile(page);

  // Light mode baseline
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
  await page.waitForTimeout(200);
  await page.locator(".home-status").scrollIntoViewIfNeeded();
  await shot(page, `trip-status-home-light-${suffix}`);

  // Open confirm
  await page.locator('[data-leave-action="ask"]').click();
  await page.waitForTimeout(300);
  await page.locator(".home-leave.is-confirm").scrollIntoViewIfNeeded();
  await shot(page, `trip-status-leave-confirm-light-${suffix}`);
  await page.locator('[data-leave-action="confirm"]').click();
  await page.waitForTimeout(2200); // wait for toast to clear
  await page.locator(".home-status").scrollIntoViewIfNeeded();
  await shot(page, `trip-status-declined-light-${suffix}`);
  await page.locator('[data-leave-action="rejoin"]').click();
  await page.waitForTimeout(2200);
  await page.locator(".home-status").scrollIntoViewIfNeeded();
  await shot(page, `trip-status-rejoined-light-${suffix}`);

  // Dark mode with declined state
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await page.waitForTimeout(200);
  await page.locator(".home-status").scrollIntoViewIfNeeded();
  await shot(page, `trip-status-home-dark-${suffix}`);
  await page.locator('[data-leave-action="ask"]').click();
  await page.waitForTimeout(300);
  await page.locator(".home-leave.is-confirm").scrollIntoViewIfNeeded();
  await shot(page, `trip-status-leave-confirm-dark-${suffix}`);
  await page.locator('[data-leave-action="confirm"]').click();
  await page.waitForTimeout(2200);
  await page.locator(".home-status").scrollIntoViewIfNeeded();
  await shot(page, `trip-status-declined-dark-${suffix}`);
  // Rejoin for clean store
  await page.locator('[data-leave-action="rejoin"]').click();
  await page.waitForTimeout(800);

  // Assert no Booked/Cancel toggles
  const booked = await page.locator('button:has-text("Booked")').count();
  const cancelToggle = await page.locator('.home-status button:has-text("Cancel")').count();
  if (booked > 0 || cancelToggle > 0) {
    throw new Error(`Legacy Booked/Cancel still present (booked=${booked}, cancel=${cancelToggle})`);
  }
  const readiness = await page.locator(".home-readiness-label").first().textContent();
  console.log(suffix, "readiness:", readiness?.trim());
  await page.close();
}

const browser = await chromium.launch({ headless: true });
try {
  await runViewport(browser, { w: 390, h: 844, suffix: "mobile" });
  await runViewport(browser, { w: 1280, h: 800, suffix: "desktop" });
  console.log("ok");
} finally {
  await browser.close();
}
