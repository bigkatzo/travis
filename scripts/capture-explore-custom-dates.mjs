/**
 * Capture Explore date-picker chrome + custom range calendar (mobile 390×844).
 * Light + dark screenshots for the PR.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";

async function boot(page, { theme = "dark", profile = "Arik" } = {}) {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("travis_theme", t);
      localStorage.removeItem("travis_ui_state");
      localStorage.setItem("travis_profile", "Arik");
    } catch {}
  }, theme);
  const qs = new URLSearchParams({ profile, tab: "explore", explore: "flights" });
  await page.goto(`${base}?${qs.toString()}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
    document.documentElement.setAttribute("data-theme", localStorage.getItem("travis_theme") || "dark");
  });
  await page.waitForSelector("#exploreTabs .explore-tab.active", { timeout: 15000 });
  await page.waitForTimeout(500);
}

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("SHOT", path);
}

async function openCustomPicker(page) {
  await page.locator("#datesEditBtn").click({ force: true });
  await page.waitForSelector("[data-xcal-apply]", { timeout: 8000 });
  await page.waitForTimeout(250);
}

const browser = await chromium.launch({ headless: true });
try {
  for (const theme of ["dark", "light"]) {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: theme,
    });
    const page = await ctx.newPage();
    await boot(page, { theme });

    // Ensure dates strip is open
    const pressed = await page.locator("#datesToggleBtn").getAttribute("aria-pressed");
    if (pressed !== "true") {
      await page.locator("#datesToggleBtn").click({ force: true });
      await page.waitForTimeout(200);
    }

    await shot(page, `explore-dates-inline-${theme}-390.png`);

    await openCustomPicker(page);
    // Select 24 May – 1 Jun so range highlight is visible
    // Start
    await page.locator('[data-xcal-day="2027-05-24"]').click({ force: true });
    await page.waitForTimeout(100);
    // Move to June for end date
    await page.locator("[data-xcal-next]").click();
    await page.waitForTimeout(120);
    await page.locator('[data-xcal-day="2027-06-01"]').click({ force: true });
    await page.waitForTimeout(200);
    await shot(page, `explore-custom-calendar-${theme}-390.png`);

    await page.locator("[data-xcal-apply]").click({ force: true });
    await page.waitForTimeout(300);
    await shot(page, `explore-custom-applied-${theme}-390.png`);

    await ctx.close();
  }
  console.log("capture-explore-custom-dates: OK");
} catch (err) {
  console.error("capture-explore-custom-dates: FAIL", err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
