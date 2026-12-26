/**
 * Capture Explore date-picker chrome + custom range calendar.
 * Mobile 390×844: inline calendar + under-tabs strip.
 * Desktop 1280×800: header calendar + folded date strip.
 * Light + dark for both.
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
  await page.evaluate((t) => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
    document.documentElement.setAttribute("data-theme", t);
  }, theme);
  await page.waitForSelector("#exploreTabs .explore-tab.active", { timeout: 15000 });
  await page.waitForTimeout(500);
}

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("SHOT", path);
}

async function ensureDatesOpen(page) {
  const pressed = await page.locator("#datesToggleBtn").getAttribute("aria-pressed");
  if (pressed !== "true") {
    await page.locator("#datesToggleBtn").click({ force: true });
    await page.waitForTimeout(200);
  }
}

async function openCustomPicker(page) {
  await page.locator("#datesMoreBtn, #dateStrip [data-dates-more]").first().click({ force: true });
  await page.waitForSelector("[data-xcal-apply]", { timeout: 8000 });
  await page.waitForTimeout(250);
}

async function pickMay24ToJun1(page) {
  await page.locator('[data-xcal-day="2027-05-24"]').click({ force: true });
  await page.waitForTimeout(100);
  await page.locator("[data-xcal-next]").click();
  await page.waitForTimeout(120);
  await page.locator('[data-xcal-day="2027-06-01"]').click({ force: true });
  await page.waitForTimeout(200);
}

async function assertPlacement(page, expectDesktop) {
  const info = await page.evaluate((expectDesktop) => {
    const cal = document.getElementById("datesToggleBtn");
    const strip = document.getElementById("dateStripWrap");
    const tabsRow = document.getElementById("exploreTabsRow");
    return {
      placement: document.documentElement.dataset.datesChrome || null,
      calInHeader: !!cal?.closest(".header-actions, #datesToggleSlot"),
      calInlineTabs: !!(tabsRow && cal && tabsRow.contains(cal)),
      stripInHeader: !!strip?.closest("#dateStripDesktopHost, .header-collapse"),
      stripUnderTabs: !!strip?.closest("#exploreTabsBand, #dateStripMobileHost"),
      expectDesktop,
    };
  }, expectDesktop);
  const ok = expectDesktop
    ? info.calInHeader && !info.calInlineTabs && info.stripInHeader && !info.stripUnderTabs
    : !info.calInHeader && info.calInlineTabs && !info.stripInHeader && info.stripUnderTabs;
  if (!ok) {
    console.error("FAIL: placement mismatch", info);
    process.exitCode = 1;
  } else {
    console.log("PLACEMENT_OK", JSON.stringify(info));
  }
}

const browser = await chromium.launch({ headless: true });
try {
  for (const theme of ["dark", "light"]) {
    // Mobile
    {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        colorScheme: theme,
      });
      const page = await ctx.newPage();
      await boot(page, { theme });
      await ensureDatesOpen(page);
      await assertPlacement(page, false);
      await shot(page, `explore-dates-inline-${theme}-390.png`);
      await openCustomPicker(page);
      await pickMay24ToJun1(page);
      await shot(page, `explore-custom-calendar-${theme}-390.png`);
      await page.locator("[data-xcal-apply]").click({ force: true });
      await page.waitForTimeout(300);
      await shot(page, `explore-custom-applied-${theme}-390.png`);
      await ctx.close();
    }

    // Desktop
    {
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 1,
        colorScheme: theme,
      });
      const page = await ctx.newPage();
      await boot(page, { theme });
      await ensureDatesOpen(page);
      await assertPlacement(page, true);
      await shot(page, `explore-dates-header-${theme}-1280.png`);
      await openCustomPicker(page);
      await pickMay24ToJun1(page);
      await shot(page, `explore-custom-calendar-${theme}-1280.png`);
      await page.locator("[data-xcal-apply]").click({ force: true });
      await page.waitForTimeout(300);
      await shot(page, `explore-custom-applied-${theme}-1280.png`);
      await ctx.close();
    }
  }
  console.log("capture-explore-custom-dates: OK");
} catch (err) {
  console.error("capture-explore-custom-dates: FAIL", err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
