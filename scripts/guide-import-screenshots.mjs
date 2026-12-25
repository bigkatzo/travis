import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const BASE = process.env.TRAVIS_BASE || "http://127.0.0.1:3456";
const OUT = "/opt/cursor/artifacts";

async function dismissSplash(page) {
  // Trip splash video / poster
  for (let i = 0; i < 4; i++) {
    const splash = page.locator("#tripSplash:not(.hidden), .trip-splash:not(.hidden)");
    if (await splash.first().isVisible().catch(() => false)) {
      await splash.first().click({ force: true }).catch(() => {});
      await page.waitForTimeout(350);
    } else break;
  }
  // Profile picker
  const overlay = page.locator("#pickerOverlay");
  if (await overlay.isVisible().catch(() => false)) {
    const arik = page.locator('#profileGrid [data-pick="Arik"]').first();
    if (await arik.isVisible().catch(() => false)) {
      await arik.click();
    } else {
      const skip = page.locator("#pickerSkip");
      if (await skip.isVisible().catch(() => false)) await skip.click();
      else await page.locator("#profileGrid [data-pick]").first().click();
    }
    await page.waitForSelector("#pickerOverlay.hidden, #pickerOverlay[hidden]", { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}

async function prepStorage(page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.removeItem("travis_guide_imports_v1");
    } catch {}
  });
}

async function goExploreActivities(page) {
  await prepStorage(page);
  await page.goto(`${BASE}/plan/index.html`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await dismissSplash(page);
  // Explore → Activities
  const actTab = page.locator('[data-explore="activities"], button:has-text("Activities")').first();
  await actTab.click({ timeout: 10000 });
  await page.waitForTimeout(600);
  // Food subsection for From guides filter
  const foodPill = page.locator('[data-actsec="food"]').first();
  if (await foodPill.isVisible().catch(() => false)) {
    await foodPill.click();
    await page.waitForTimeout(400);
  }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });

  // Desktop: Activities with From guides filter + badges
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await goExploreActivities(page);
    // Seed a guide import via chat so imported badges also appear
    const openTravis = page.locator("[data-open-travis], #travisFab, button:has-text(\"Travis\")").first();
    // Prefer voyager fab
    const fab = page.locator("[data-open-travis]").first();
    if (await fab.isVisible().catch(() => false)) await fab.click();
    else await page.evaluate(() => document.querySelector("[data-open-travis]")?.click());
    await page.waitForTimeout(500);
    const input = page.locator("#travisInput");
    await input.fill("add these to the list https://www.instagram.com/madridfoodies/");
    await page.locator("#travisCompose button[type=submit], .travis-compose button").first().click();
    await page.waitForTimeout(1200);
    // Close travis
    await page.locator("#travisCloseBtn").click().catch(() => {});
    await page.waitForTimeout(400);
    // Ensure Food + From guides
    await page.locator('[data-explore="activities"]').click().catch(() => {});
    await page.waitForTimeout(300);
    await page.locator('[data-actsec="food"]').click().catch(() => {});
    await page.waitForTimeout(300);
    await page.locator('[data-foodf="guides"]').click();
    await page.waitForTimeout(600);
    // Assert no Hosts pill
    const hosts = await page.locator('button:has-text("Hosts")').count();
    if (hosts > 0) console.warn("WARN: Hosts button still visible:", hosts);
    await page.screenshot({ path: `${OUT}/guide-import-cards-desktop.png`, fullPage: false });
    await page.close();
  }

  // Mobile: Travis chat importing spots
  {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await prepStorage(page);
    await page.goto(`${BASE}/plan/index.html`, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    await dismissSplash(page);
    const fab = page.locator("[data-open-travis]").first();
    if (await fab.isVisible().catch(() => false)) await fab.click();
    else await page.evaluate(() => document.querySelector("[data-open-travis]")?.click());
    await page.waitForSelector("#travisSheet:not(.hidden)", { timeout: 8000 });
    await page.waitForTimeout(400);
    // Clear and send import
    await page.locator("#travisInput").fill("scan this guide and add to activities https://www.eater.com/maps/best-madrid-restaurants-38");
    await page.locator("#travisCompose button[type=submit]").click();
    // Wait for scanning then results
    await page.waitForTimeout(1400);
    await page.waitForSelector(".travis-guide-pill, .travis-prevs, .travis-intro", { timeout: 5000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/guide-import-chat-mobile.png`, fullPage: false });
    await page.close();
  }

  await browser.close();
  console.log("Wrote screenshots to", OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
