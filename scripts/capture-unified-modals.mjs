import { chromium } from "playwright";
import { mkdir } from "fs/promises";

const BASE = process.env.TRAVIS_BASE || "http://127.0.0.1:3456";
const OUT = "/opt/cursor/artifacts";

async function dismissChrome(page) {
  const splash = page.locator("#splash:not(.hidden)");
  if (await splash.isVisible().catch(() => false)) {
    await splash.click({ force: true }).catch(() => {});
    await page.waitForTimeout(500);
  }
  const picker = page.locator("#pickerOverlay:not(.hidden)");
  if (await picker.isVisible().catch(() => false)) {
    const skip = page.locator("#pickerSkip");
    if (await skip.isVisible().catch(() => false)) await skip.click();
    else {
      const person = page.locator("#pickerOverlay button, #pickerList button").first();
      if (await person.count()) await person.click().catch(() => {});
    }
    await page.waitForTimeout(400);
    await page.locator("#pickerOverlay.hidden").waitFor({ timeout: 5000 }).catch(() => {});
  }
}

async function openExplore(page, section) {
  const exploreBtn = page.locator('[data-nav="explore"]').locator("visible=true").first();
  if (await exploreBtn.count()) await exploreBtn.click().catch(() => {});
  await page.waitForTimeout(200);
  await page.locator(`#exploreTabs [data-explore="${section}"]`).click({ force: true });
  await page.waitForTimeout(400);
}

async function assertUnifiedFoot(page, label) {
  const foot = page.locator("#sheetContent > .sheet-foot");
  await foot.waitFor({ state: "visible", timeout: 8000 });
  const votes = foot.locator(".vote-row .vbtn");
  if ((await votes.count()) < 3) throw new Error(`${label}: sticky foot missing Yes/Maybe/No`);
  if (await page.locator("#sheetContent .sheet-vote").count()) {
    throw new Error(`${label}: top sheet-vote should be gone`);
  }
  const cta = foot.locator(".sheet-foot-cta");
  if (!(await cta.count())) throw new Error(`${label}: missing primary CTA in foot`);
  console.log(`ok ${label}: cta="${(await cta.first().innerText()).replace(/\s+/g, " ").trim()}"`);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });

  // Stay modal mobile
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      colorScheme: "light",
    });
    const page = await context.newPage();
    await page.goto(`${BASE}/plan/index.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(700);
    await dismissChrome(page);
    await openExplore(page, "stays");
    await page.locator("[data-open-stay]").locator("visible=true").first().click({ position: { x: 40, y: 40 } });
    await assertUnifiedFoot(page, "stay-mobile");
    const bodyText = await page.locator("#sheetContent .sheet-body").innerText();
    if (/Opens on /i.test(bodyText)) throw new Error("stay still shows Opens on helper");
    if (await page.locator(".sheet-listing-row").count()) throw new Error("stay still has sheet-listing-row");
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/unified-stay-modal-mobile.png`, fullPage: false });
    await context.close();
  }

  // Flight modal desktop
  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: "light",
    });
    const page = await context.newPage();
    await page.goto(`${BASE}/plan/index.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(700);
    await dismissChrome(page);
    await openExplore(page, "flights");
    await page.locator("[data-open-flight]").locator("visible=true").first().click({ position: { x: 60, y: 40 } });
    await assertUnifiedFoot(page, "flight-desktop");
    if (await page.locator(".f-engines-row, a.f-engine").count()) {
      throw new Error("flight still has duplicate Google Flights engine link in body");
    }
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/unified-flight-modal-desktop.png`, fullPage: false });
    await context.close();
  }

  // Restaurant pick modal mobile
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      colorScheme: "light",
    });
    const page = await context.newPage();
    await page.goto(`${BASE}/plan/index.html?explore=activities`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(700);
    await dismissChrome(page);
    await openExplore(page, "activities");
    await page.locator('#actSectionPills [data-actsec="food"]').click();
    await page.waitForTimeout(300);
    await page.locator("#exploreActList .pick-card[data-pick-id]").locator("visible=true").first().click({ position: { x: 40, y: 40 } });
    await assertUnifiedFoot(page, "restaurant-mobile");
    const bodyText = await page.locator("#sheetContent .sheet-body").innerText();
    if (/Dinner slots for the Madrid|Daytime slots for the Madrid/i.test(bodyText)) {
      throw new Error("restaurant still has slot helper legends");
    }
    if (/Booking slots · party of 7/i.test(bodyText)) {
      throw new Error("restaurant still uses party-of-7 booking heading");
    }
    if (/Hosts|Host pick/i.test(bodyText)) throw new Error("restaurant modal still shows Hosts");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/modal-restaurant-mobile.png`, fullPage: false });
    await context.close();
  }

  await browser.close();
  console.log("Screenshots written to", OUT);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
