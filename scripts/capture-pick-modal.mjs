import { chromium } from "playwright";
import { mkdir } from "fs/promises";

const BASE = process.env.TRAVIS_BASE || "http://127.0.0.1:3456";
const OUT = "/opt/cursor/artifacts";

async function dismissChrome(page) {
  const splash = page.locator("#splash:not(.hidden)");
  if (await splash.isVisible().catch(() => false)) {
    await splash.click({ force: true }).catch(() => {});
    await page.waitForTimeout(600);
  }
  const picker = page.locator("#pickerOverlay:not(.hidden)");
  if (await picker.isVisible().catch(() => false)) {
    const skip = page.locator("#pickerSkip");
    if (await skip.isVisible().catch(() => false)) {
      await skip.click();
    } else {
      const person = page.locator("#pickerOverlay button, #pickerOverlay [data-id], #pickerList button").first();
      if (await person.count()) await person.click().catch(() => {});
    }
    await page.waitForTimeout(500);
    await page.locator("#pickerOverlay.hidden").waitFor({ timeout: 5000 }).catch(() => {});
  }
}

async function openExploreActivities(page, section) {
  await page.locator('#navExplore, [data-nav="explore"], #bottomNav [data-nav="explore"]').first().click().catch(() => {});
  await page.waitForTimeout(200);
  await page.locator('#exploreTabs [data-explore="activities"]').click();
  await page.waitForTimeout(300);
  if (section) {
    await page.locator(`#actSectionPills [data-actsec="${section}"]`).click();
    await page.waitForTimeout(300);
  }
}

async function openFirstPick(page) {
  const card = page.locator("#exploreActList .pick-card[data-pick-id]").first();
  await card.waitFor({ state: "visible", timeout: 10000 });
  await card.click({ position: { x: 40, y: 40 } });
  await page.locator(".sheet.pick-sheet").waitFor({ state: "visible", timeout: 8000 });
  await page.waitForTimeout(600);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });

  // Mobile restaurant modal
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      colorScheme: "light",
    });
    const page = await context.newPage();
    await page.goto(`${BASE}/plan/index.html?explore=activities`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await dismissChrome(page);
    await openExploreActivities(page, "food");
    await openFirstPick(page);
    await page.waitForTimeout(900);
    await page.locator(".pick-reviews-link").waitFor({ state: "attached", timeout: 5000 });
    await page.locator(".pick-reviews-link").evaluate(el => {
      el.scrollIntoView({ block: "end", inline: "nearest" });
    });
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${OUT}/modal-restaurant-mobile.png`, fullPage: false });

    await page.locator(".pick-sheet-scroll").evaluate(el => {
      el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/modal-restaurant-mobile-bottom.png`, fullPage: false });
    await context.close();
  }

  // Desktop activity modal — Museo del Prado (hero photo check)
  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: "light",
    });
    const page = await context.newPage();
    await page.goto(`${BASE}/plan/index.html?explore=activities`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await dismissChrome(page);
    await openExploreActivities(page, "culture");
    let card = page.locator('#exploreActList .pick-card[data-pick-id="xp-prado"]');
    if ((await card.count()) === 0) {
      await page.locator('#actSectionPills [data-actsec="all"]').click();
      await page.waitForTimeout(300);
      card = page.locator('#exploreActList .pick-card[data-pick-id="xp-prado"]');
    }
    if ((await card.count()) === 0) {
      card = page.locator('#exploreActList .pick-card[data-pick-id^="xp-"]').first();
    }
    await card.first().waitFor({ state: "visible", timeout: 10000 });
    await card.first().click({ position: { x: 60, y: 50 } });
    await page.locator(".sheet.pick-sheet").waitFor({ state: "visible", timeout: 8000 });
    await page.waitForTimeout(1100);
    // Confirm Google reviews link exists; keep hero in frame for Prado photo check
    await page.locator(".pick-reviews-link").waitFor({ state: "attached", timeout: 5000 });
    await page.locator(".pick-sheet-scroll").evaluate(el => { el.scrollTop = 0; });
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${OUT}/modal-activity-desktop.png`, fullPage: false });
    await context.close();
  }

  await browser.close();
  console.log("Screenshots written to", OUT);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
