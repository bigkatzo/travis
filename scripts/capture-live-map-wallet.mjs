/**
 * Capture mobile screenshots for Live Trip Map + Wallet Keys & Passes.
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

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  geolocation: { latitude: 40.4251, longitude: -3.6832 },
  permissions: ["geolocation"],
});
const page = await ctx.newPage();

await page.addInitScript(() => {
  try {
    localStorage.setItem("travis_profile", "Arik");
    localStorage.removeItem("travis_ui_state");
  } catch {}
});

await page.goto(`${base}?profile=Arik&tab=explore&explore=stays`, { waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  document.getElementById("splash")?.classList.add("hidden");
  document.getElementById("splash")?.remove();
  document.getElementById("pickerOverlay")?.classList.add("hidden");
  try { localStorage.setItem("travis_profile", "Arik"); } catch {}
});
await page.waitForTimeout(800);

// Open stays map
const fab = page.locator("#staysViewFab");
await fab.waitFor({ timeout: 15000 });
await fab.click();
await page.waitForSelector("#tripMap", { timeout: 15000 });
await page.waitForTimeout(1500);

// Turn on live share (demo/geolocation)
const share = page.locator("#liveShareToggle");
await share.waitFor({ timeout: 10000 });
await share.click();
await page.waitForTimeout(1200);

// Ensure All filter so friends + stays show
const allChip = page.locator('[data-live-filter="all"]');
if (await allChip.count()) await allChip.click();
await page.waitForTimeout(800);

// Wait for friend pins
await page.waitForSelector(".friend-pin", { timeout: 10000 }).catch(() => {});
await page.waitForTimeout(600);
await shot(page, "live-trip-map-mobile.png");

// Open Wallet Keys & Passes from map shortcut
await page.locator("#mapWalletBtn").click();
await page.waitForSelector(".wallet-card", { timeout: 10000 });
await page.waitForTimeout(700);
await shot(page, "wallet-keys-passes-mobile.png");

await browser.close();
console.log("done");
