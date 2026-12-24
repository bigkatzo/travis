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

async function boot(page, { profile = "Arik", tab = "explore", explore = "flights", showPicker = false } = {}) {
  const qs = new URLSearchParams();
  if (!showPicker) qs.set("profile", profile);
  qs.set("tab", tab);
  if (explore) qs.set("explore", explore);
  await page.goto(`${base}?${qs.toString()}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(({ profile, showPicker, explore }) => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    try { localStorage.removeItem("travis_ui_state"); } catch {}
    if (showPicker) {
      try { localStorage.removeItem("travis_profile"); } catch {}
      document.getElementById("pickerOverlay")?.classList.remove("hidden");
    } else {
      try { localStorage.setItem("travis_profile", profile); } catch {}
      document.getElementById("pickerOverlay")?.classList.add("hidden");
      if (explore && typeof setExploreTab === "function") {
        // fall through — URL params + applySavedUiState handle it
      }
    }
  }, { profile, showPicker, explore });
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

  await boot(page, { showPicker: true, tab: "explore" });
  await page.waitForSelector(".picker-eyebrow, .picker-brand, .profile-tile", { timeout: 8000 });
  await page.waitForTimeout(600);
  await shot(page, "plan-mobile-01-profile-picker.png");

  await boot(page, { profile: "Arik", tab: "explore", explore: "flights" });
  await page.waitForSelector("#exploreTabs .explore-tab.active, #flightsList", { timeout: 15000 });
  await page.waitForTimeout(1000);
  await shot(page, "plan-mobile-02-explore-flights.png");
  await shot(page, "plan-mobile-02-flights-dock.png");

  await page.locator('#exploreTabs [data-explore="food"]').click({ force: true });
  await page.waitForSelector("#foodList .pick-card, #explore-food:not(.hidden)", { timeout: 8000 });
  await page.waitForTimeout(700);
  await shot(page, "plan-mobile-06-explore-food.png");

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

  await page.locator('#exploreTabs [data-explore="stays"]').click({ force: true });
  await page.waitForTimeout(1100);
  await shot(page, "plan-mobile-04-stays.png");

  await page.locator('.bottom-nav [data-nav="tab"]').click({ force: true });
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

  await boot(page, { profile: "Arik", tab: "explore", explore: "flights" });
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

  await page.locator('#exploreTabs [data-explore="stays"]').click({ force: true });
  await page.waitForTimeout(1100);
  await shot(page, "plan-desktop-04-stays.png");

  await page.locator('.desktop-nav [data-nav="tab"]').click({ force: true });
  await page.waitForTimeout(900);
  await shot(page, "plan-desktop-05-tab.png");
  await ctx.close();
}

// Dark mode — Explore + Tab (system dark + travis_theme)
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await page.addInitScript(() => {
    try { localStorage.setItem("travis_theme", "system"); } catch {}
  });

  await boot(page, { profile: "Arik", tab: "explore", explore: "flights" });
  await page.waitForSelector("#exploreTabs .explore-tab.active, #flightsList", { timeout: 15000 });
  await page.waitForTimeout(1100);
  await shot(page, "plan-mobile-dark-explore.png");

  // Scroll-away chrome: hide brand/avatar row on scroll down; dates + tabs stay pinned
  await page.evaluate(async () => {
    const step = 40;
    for (let i = 0; i < 12; i++) {
      window.scrollBy(0, step);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  });
  await page.waitForTimeout(450);
  const chromeDown = await page.evaluate(() => {
    const header = document.querySelector(".header");
    const top = document.querySelector(".header-top");
    const dates = document.querySelector(".date-strip");
    const tabs = document.getElementById("exploreTabs");
    const filters = document.querySelector("#explore-flights .filter-row");
    const headerTopHidden = header?.classList.contains("is-chrome-hidden");
    const topBox = top?.getBoundingClientRect();
    const datesBox = dates?.getBoundingClientRect();
    const tabsBox = tabs?.getBoundingClientRect();
    const filtersBox = filters?.getBoundingClientRect();
    const actions = [...(document.querySelectorAll(".header-actions > *") || [])].map(
      (el) => el.id || el.className?.toString?.().split(" ")[0] || el.tagName
    );
    return {
      headerTopHidden,
      topHeight: topBox ? Math.round(topBox.height) : null,
      datesTop: datesBox ? Math.round(datesBox.top) : null,
      tabsTop: tabsBox ? Math.round(tabsBox.top) : null,
      filtersTop: filtersBox ? Math.round(filtersBox.top) : null,
      scrollY: window.scrollY,
      actionsOrder: actions,
    };
  });
  console.log("SCROLL_DOWN_CHROME", JSON.stringify(chromeDown));
  if (!chromeDown.headerTopHidden || (chromeDown.topHeight ?? 99) > 4) {
    console.error("FAIL: top chrome should be hidden after scroll down", chromeDown);
    process.exitCode = 1;
  }
  if ((chromeDown.datesTop ?? 99) > 12) {
    console.error("FAIL: date strip should stay near top:0 when chrome hidden", chromeDown);
    process.exitCode = 1;
  }
  // Expect order: curr-switch, openPickerBtn, notiBellBtn
  const orderOk =
    chromeDown.actionsOrder?.[0]?.includes("curr") &&
    chromeDown.actionsOrder?.[1] === "openPickerBtn" &&
    chromeDown.actionsOrder?.[2] === "notiBellBtn";
  if (!orderOk) {
    console.error("FAIL: header actions order should be currency → profile → bell", chromeDown.actionsOrder);
    process.exitCode = 1;
  }
  await shot(page, "plan-mobile-dark-scrolled.png");

  // Scroll up: chrome returns
  await page.evaluate(async () => {
    const step = 40;
    for (let i = 0; i < 10; i++) {
      window.scrollBy(0, -step);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  });
  await page.waitForTimeout(450);
  const chromeUp = await page.evaluate(() => {
    const header = document.querySelector(".header");
    const top = document.querySelector(".header-top");
    const topBox = top?.getBoundingClientRect();
    return {
      headerTopHidden: header?.classList.contains("is-chrome-hidden"),
      topHeight: topBox ? Math.round(topBox.height) : null,
      scrollY: window.scrollY,
    };
  });
  console.log("SCROLL_UP_CHROME", JSON.stringify(chromeUp));
  if (chromeUp.headerTopHidden || (chromeUp.topHeight ?? 0) < 20) {
    console.error("FAIL: top chrome should reappear after scroll up", chromeUp);
    process.exitCode = 1;
  }

  await page.locator('.bottom-nav [data-nav="tab"]').click({ force: true });
  await page.waitForSelector("#tabSummary .tab-net, #view-tab:not(.hidden)", { timeout: 8000 });
  await page.waitForTimeout(800);
  await shot(page, "plan-mobile-dark-tab.png");

  // Appearance control lives in profile settings (no header toggle)
  await page.locator("#openPickerBtn").click({ force: true });
  await page.waitForSelector("#appearSeg, .appear-seg", { timeout: 8000 });
  await page.waitForTimeout(500);
  await shot(page, "plan-mobile-dark-appearance.png");

  if (errors.length) {
    console.error("DARK_CONSOLE_ERRORS", errors);
    process.exitCode = 1;
  } else {
    console.log("dark mode: zero console errors");
  }
  await ctx.close();
}

await browser.close();
console.log("done");
