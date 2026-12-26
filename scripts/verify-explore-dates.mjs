/**
 * Cross-tab Explore date window: Flights / Stays / Activities share one filter.
 * Covers All dates, a preset chip, and a custom More range on mobile + desktop.
 */
import { chromium } from "playwright";

const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";
const failures = [];

function fail(msg) {
  failures.push(msg);
  console.error("FAIL:", msg);
}

async function boot(page, { theme = "dark", explore = "flights", w, h } = {}) {
  await page.addInitScript(() => {
    try {
      localStorage.removeItem("travis_ui_state");
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", "dark");
    } catch {}
  });
  // No ?tab=: confirm Summary on load, then open Explore for date strip tests.
  const qs = new URLSearchParams({ profile: "Arik", explore });
  await page.goto(`${base}?${qs}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForSelector("#view-home:not(.hidden), #homeSummary", { timeout: 15000 });
  const onHome = await page.evaluate(() => !document.getElementById("view-home")?.classList.contains("hidden"));
  if (!onHome) fail("boot: expected Summary (Overview) on load");
  await page.evaluate(() => {
    document.querySelector('.bottom-nav [data-nav="explore"], .desk-rail [data-nav="explore"], .desktop-nav [data-nav="explore"]')?.click();
  });
  await page.waitForSelector("#exploreTabs .explore-tab.active", { timeout: 15000 });
  await page.waitForSelector("#dateStrip .date-chip, #datesMoreBtn", { timeout: 10000 });
}

async function ensureDatesOpen(page) {
  const pressed = await page.locator("#datesToggleBtn").getAttribute("aria-pressed");
  if (pressed !== "true") {
    await page.locator("#datesToggleBtn").click({ force: true });
    await page.waitForTimeout(200);
  }
}

async function activeChip(page) {
  return page.evaluate(() => {
    const active = document.querySelector("#dateStrip .date-chip.active");
    const more = document.getElementById("datesMoreBtn");
    return {
      key: active?.dataset.dates || null,
      label: active?.textContent?.trim() || null,
      moreInStrip: !!(more && document.getElementById("dateStrip")?.contains(more)),
      hasFilterDot: document.getElementById("datesToggleBtn")?.classList.contains("has-date-filter") || false,
    };
  });
}

async function switchTab(page, tab) {
  await page.locator(`#exploreTabs .explore-tab[data-explore="${tab}"]`).click({ force: true });
  await page.waitForTimeout(250);
}

async function pickPreset(page, key) {
  await page.locator(`#dateStrip .date-chip[data-dates="${key}"]`).first().click({ force: true });
  await page.waitForTimeout(300);
}

async function clickSel(page, sel) {
  await page.waitForSelector(sel, { timeout: 8000, state: "attached" });
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw new Error("missing " + s);
    el.scrollIntoView({ block: "center", inline: "nearest" });
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  }, sel);
}

async function pickCustom(page, arrive, depart) {
  await clickSel(page, "#datesMoreBtn");
  await page.waitForSelector("[data-xcal-apply]", { timeout: 8000 });
  await page.waitForTimeout(200);
  await clickSel(page, `[data-xcal-day="${arrive}"]`);
  await page.waitForTimeout(100);
  if (depart.slice(5, 7) !== arrive.slice(5, 7)) {
    await clickSel(page, "[data-xcal-next]");
    await page.waitForTimeout(120);
  }
  await clickSel(page, `[data-xcal-day="${depart}"]`);
  await page.waitForTimeout(100);
  await clickSel(page, "[data-xcal-apply]");
  await page.waitForTimeout(400);
}

async function measure(page) {
  return page.evaluate(() => {
    const moneyText = (el) => (el?.textContent || "").replace(/\s+/g, " ").trim();
    const consoleNaN = [...document.querySelectorAll(".price-big, .amt, .split-box .val")]
      .map(el => moneyText(el))
      .filter(t => /NaN|Infinity|undefined/i.test(t));
    const stayDates = [...document.querySelectorAll("[data-stay-dates]")].map(el => el.textContent.trim());
    const actDated = [...document.querySelectorAll("#exploreActList [data-act-date]")].map(el => el.dataset.actDate);
    const actAnytime = document.querySelectorAll("#exploreActList .pick-date-chip.anytime").length;
    const flexNote = document.querySelector(".dates-flex-note")?.textContent?.replace(/\s+/g, " ").trim() || null;
    const fltCount = document.getElementById("fltCount")?.textContent || null;
    const stayCount = document.getElementById("stayCount")?.textContent || null;
    const actMeta = document.getElementById("exploreActMeta")?.textContent || null;
    const nightsLine = document.querySelector(".price-group")?.textContent?.trim() || null;
    return {
      chip: document.querySelector("#dateStrip .date-chip.active")?.dataset.dates || null,
      chipLabel: document.querySelector("#dateStrip .date-chip.active")?.textContent?.trim() || null,
      filterDot: document.getElementById("datesToggleBtn")?.classList.contains("has-date-filter") || false,
      moreInStrip: !!(document.getElementById("datesMoreBtn") && document.getElementById("dateStrip")?.contains(document.getElementById("datesMoreBtn"))),
      consoleNaN,
      stayDates,
      actDated,
      actAnytime,
      flexNote,
      fltCount,
      stayCount,
      actMeta,
      nightsLine,
      exploreTab: document.querySelector("#exploreTabs .explore-tab.active")?.dataset.explore || null,
    };
  });
}

async function runViewport(browser, { width, height, name }) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: width <= 430 ? 2 : 1,
    isMobile: width <= 430,
    hasTouch: width <= 430,
  });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on("pageerror", e => pageErrors.push(String(e)));
  page.on("console", msg => {
    if (msg.type() === "error") pageErrors.push(msg.text());
  });

  await boot(page, { explore: "flights", w: width, h: height });
  await ensureDatesOpen(page);

  // --- All dates baseline ---
  await pickPreset(page, "all");
  let m = await measure(page);
  if (m.chip !== "all") fail(`${name}: All dates chip not active`);
  if (m.filterDot) fail(`${name}: filter dot should be off for All dates`);
  if (!m.moreInStrip) fail(`${name}: More pill must sit in scrollable strip`);

  await switchTab(page, "stays");
  m = await measure(page);
  if (m.chip !== "all" || m.exploreTab !== "stays") fail(`${name}: All dates desynced on Stays (${m.chip}/${m.exploreTab})`);
  if (m.stayDates.length) fail(`${name}: stay date lines should hide on All dates`);
  if (m.consoleNaN.length) fail(`${name}: NaN on Stays/All: ${m.consoleNaN.join(" | ")}`);

  await switchTab(page, "activities");
  m = await measure(page);
  if (m.chip !== "all" || m.exploreTab !== "activities") fail(`${name}: All dates desynced on Activities`);
  // Dated picks still listed; anytime chips only appear when a filter is active
  if (m.actAnytime) fail(`${name}: Anytime labels should not show under All dates`);

  // --- Preset chip (4 nights 27–31 May) ---
  await ensureDatesOpen(page);
  await pickPreset(page, "4n");
  m = await measure(page);
  if (m.chip !== "4n") fail(`${name}: preset 4n not active`);
  if (!m.filterDot) fail(`${name}: filter dot should be on for preset`);

  await switchTab(page, "flights");
  m = await measure(page);
  if (m.chip !== "4n") fail(`${name}: preset lost after Flights tab`);
  const fltBefore = m.fltCount;

  await switchTab(page, "stays");
  m = await measure(page);
  if (m.chip !== "4n") fail(`${name}: preset lost on Stays`);
  if (!m.stayDates.some(t => /27/.test(t) && /4\s*night/i.test(t))) {
    fail(`${name}: Stays should show 27→… · 4 nights (got ${JSON.stringify(m.stayDates.slice(0, 2))})`);
  }
  if (!/4\s*night/i.test(m.nightsLine || "")) fail(`${name}: stay price line nights wrong: ${m.nightsLine}`);
  if (m.consoleNaN.length) fail(`${name}: NaN on Stays/preset: ${m.consoleNaN.join(" | ")}`);

  await switchTab(page, "activities");
  m = await measure(page);
  if (m.chip !== "4n") fail(`${name}: preset lost on Activities`);
  // 27–31 includes Toledo/Previa/Shabbat/Wedding
  for (const d of ["2027-05-27", "2027-05-28", "2027-05-30"]) {
    if (!m.actDated.includes(d)) fail(`${name}: expected dated activity ${d} in window`);
  }
  if (!m.actAnytime) fail(`${name}: flexible activities should stay labeled Anytime`);

  // --- Custom More range that excludes wedding week anchors (24–26 May) ---
  await switchTab(page, "flights");
  await ensureDatesOpen(page);
  await pickCustom(page, "2027-05-24", "2027-05-26");
  m = await measure(page);
  if (m.chip !== "custom") fail(`${name}: custom chip not active after More apply`);
  if (!m.filterDot) fail(`${name}: filter dot should be on for custom`);

  await switchTab(page, "stays");
  m = await measure(page);
  if (m.chip !== "custom") fail(`${name}: custom desynced on Stays`);
  if (!m.stayDates.some(t => /24/.test(t) && /26/.test(t) && /2\s*night/i.test(t))) {
    fail(`${name}: Stays custom window wrong: ${JSON.stringify(m.stayDates.slice(0, 2))}`);
  }
  if (m.consoleNaN.length) fail(`${name}: NaN on Stays/custom: ${m.consoleNaN.join(" | ")}`);

  await switchTab(page, "activities");
  m = await measure(page);
  if (m.chip !== "custom") fail(`${name}: custom desynced on Activities`);
  for (const d of ["2027-05-27", "2027-05-28", "2027-05-30"]) {
    if (m.actDated.includes(d)) fail(`${name}: dated ${d} should be outside 24–26 window`);
  }
  if (!m.actAnytime) fail(`${name}: flexible activities must remain under custom range`);
  if (!m.flexNote || !/outside|Show all dates/i.test(m.flexNote)) {
    fail(`${name}: Activities should show outside-dates context note`);
  }

  // Reset via Show all dates
  await clickSel(page, "[data-reset-explore-dates]");
  await page.waitForTimeout(300);
  m = await measure(page);
  if (m.chip !== "all") fail(`${name}: Show all dates did not reset chip`);
  if (m.filterDot) fail(`${name}: filter dot still on after reset`);

  await switchTab(page, "flights");
  m = await measure(page);
  if (m.chip !== "all") fail(`${name}: reset desynced on Flights`);
  await switchTab(page, "stays");
  m = await measure(page);
  if (m.chip !== "all" || m.stayDates.length) fail(`${name}: reset did not restore default Stays`);
  if (m.consoleNaN.length) fail(`${name}: NaN after reset: ${m.consoleNaN.join(" | ")}`);

  if (pageErrors.length) fail(`${name}: console/page errors: ${pageErrors.slice(0, 5).join(" || ")}`);
  console.log(`PASS_${name}`, { fltBefore, nights: m.nightsLine });
  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
try {
  await runViewport(browser, { width: 390, height: 844, name: "mobile390" });
  await runViewport(browser, { width: 1280, height: 800, name: "desktop1280" });
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`verify-explore-dates: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log("verify-explore-dates: OK");
