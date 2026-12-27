/**
 * Capture mobile screenshots for Live Map + Wallet rebuild (390×844).
 */
import { chromium } from "playwright";
import path from "node:path";
import fs from "node:fs";

const BASE = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/index.html?profile=Arik&tab=home";
const OUT = "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, type: "png" });
  console.log("wrote", file);
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  geolocation: { latitude: 40.4251, longitude: -3.6832 },
  permissions: ["geolocation"],
});
const page = await context.newPage();
page.setDefaultTimeout(30000);

await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2200);

// Summary with Live Map card
await page.waitForSelector(".home-live-card", { timeout: 20000 });
await page.waitForTimeout(1200);
await shot(page, "summary-live-map-card-mobile.png");

// Open Travis hub menu from header brand
await page.locator("#brandHomeBtn").click();
await page.waitForSelector("#travisHub:not(.hidden)", { timeout: 8000 });
await page.waitForTimeout(600);
await shot(page, "travis-hub-menu-mobile.png");

// Open Wallet from hub
await page.locator('[data-hub="wallet"]').click();
await page.waitForSelector(".wallet-hero", { timeout: 10000 });
await page.waitForTimeout(800);
await shot(page, "wallet-overview-bookings-mobile.png");

// Vault tab
await page.locator('[data-wallet-tab="vault"]').click();
await page.waitForTimeout(600);
await shot(page, "wallet-vault-mobile.png");

// Apps tab
await page.locator('[data-wallet-tab="apps"]').click();
await page.waitForTimeout(600);
await shot(page, "wallet-apps-mobile.png");

// Send P2P sheet
await page.locator('[data-wallet-mode="send"]').click();
await page.waitForSelector("#walletMoneySubmit", { timeout: 8000 });
await page.waitForTimeout(600);
await shot(page, "wallet-send-p2p-mobile.png");

// Back to Summary via hub, then expand Live Map
await page.locator("#closeSheetBtn").click();
await page.waitForTimeout(500);
await page.locator("#brandHomeBtn").click();
await page.waitForSelector("#travisHub:not(.hidden)", { timeout: 8000 });
await page.locator('[data-hub="summary"]').click();
await page.waitForSelector(".home-live-card", { timeout: 10000 });
await page.waitForTimeout(800);
await page.locator("#homeLiveExpand").click();
await page.waitForSelector("#liveMapFullscreen:not(.hidden)", { timeout: 10000 });
await page.waitForTimeout(1400);
await shot(page, "live-trip-map-mobile.png");

await browser.close();
console.log("done");
