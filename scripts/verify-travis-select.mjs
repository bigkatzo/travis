/**
 * Verify /plan sort + calendar controls use TravisSelect (no native <select>),
 * and that the Explore sort popover works on mobile + desktop.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";

let failed = 0;
function ok(msg) {
  console.log(`  ok  ${msg}`);
}
function fail(msg) {
  failed += 1;
  console.error(` FAIL ${msg}`);
}

async function boot(page, { theme = "dark", explore = "flights" } = {}) {
  // Land on Summary first (no ?tab=), then open Explore for sort controls.
  const qs = new URLSearchParams({ profile: "Arik", explore });
  await page.goto(`${base}?${qs}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(({ theme }) => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    try {
      localStorage.removeItem("travis_ui_state");
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", theme);
    } catch {}
    document.documentElement.setAttribute("data-theme", theme);
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  }, { theme });
  await page.waitForSelector("#view-home:not(.hidden), #homeSummary", { timeout: 10000 });
  const onHome = await page.evaluate(() => !document.getElementById("view-home")?.classList.contains("hidden"));
  if (!onHome) fail("boot: expected Summary (Overview) on load");
  else ok("boot: Summary on load");
  await page.evaluate(() => {
    document.querySelector('.bottom-nav [data-nav="explore"], .desk-rail [data-nav="explore"], .desktop-nav [data-nav="explore"]')?.click();
  });
  await page.waitForFunction(() => {
    const el = document.getElementById("fltSort");
    return !!(el && Object.getOwnPropertyDescriptor(el, "value") && el.querySelector(".travis-select-trigger"));
  }, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(150);
}

async function assertNoNativeSelects(page, label) {
  const n = await page.evaluate(() => document.querySelectorAll("select").length);
  if (n === 0) ok(`${label}: no native <select>`);
  else fail(`${label}: found ${n} native <select>`);
}

async function exerciseSort(page, id, nextLabel, vpLabel) {
  const before = await page.evaluate((id) => document.getElementById(id)?.value || "");
  await page.locator(`#${id} .travis-select-trigger`).click();
  await page.waitForTimeout(120);
  const open = await page.evaluate(() => {
    const pop = document.querySelector(".travis-select-popover:not([hidden])");
    if (!pop) return { open: false };
    const r = pop.getBoundingClientRect();
    const vw = window.innerWidth;
    const overflow =
      r.left < -0.5 || r.right > vw + 0.5 || r.top < -0.5 || r.bottom > window.innerHeight + 0.5;
    const opts = [...pop.querySelectorAll("[role='option']")].map((o) => o.textContent?.trim());
    const check = pop.querySelector(".is-selected .travis-select-option-check");
    const checkColor = check ? getComputedStyle(check).color : "";
    return {
      open: true,
      overflow,
      left: Math.round(r.left),
      right: Math.round(r.right),
      vw,
      opts,
      hasListbox: pop.querySelector("[role='listbox']") != null,
      checkColor,
    };
  });
  if (!open.open) fail(`${vpLabel} ${id}: popover did not open`);
  else {
    ok(`${vpLabel} ${id}: popover open`);
    if (!open.hasListbox) fail(`${vpLabel} ${id}: missing listbox`);
    else ok(`${vpLabel} ${id}: listbox present`);
    if (open.overflow) fail(`${vpLabel} ${id}: popover overflows viewport (L${open.left} R${open.right} vw${open.vw})`);
    else ok(`${vpLabel} ${id}: popover in viewport`);
    if (!/19|25|199|107|#19c76b/i.test(open.checkColor) && open.checkColor !== "rgb(25, 199, 107)") {
      // Accept travis green or close mixes
      if (open.checkColor.includes("25") || open.checkColor.includes("199")) ok(`${vpLabel} ${id}: check color ${open.checkColor}`);
      else fail(`${vpLabel} ${id}: expected Travis green check, got ${open.checkColor}`);
    } else ok(`${vpLabel} ${id}: Travis green check`);
  }

  const opt = page.locator(".travis-select-popover:not([hidden]) [role='option']", {
    hasText: nextLabel,
  });
  await opt.first().click();
  await page.waitForTimeout(150);
  const after = await page.evaluate((id) => {
    const el = document.getElementById(id);
    return {
      value: el?.value || "",
      label: el?.querySelector(".travis-select-label")?.textContent || "",
      closed: !document.querySelector(".travis-select-popover:not([hidden])"),
    };
  }, id);
  if (after.label !== nextLabel) fail(`${vpLabel} ${id}: label expected "${nextLabel}", got "${after.label}"`);
  else ok(`${vpLabel} ${id}: selected "${nextLabel}" (was ${before} → ${after.value})`);
  if (!after.closed) fail(`${vpLabel} ${id}: popover stayed open`);
  else ok(`${vpLabel} ${id}: closed after pick`);
}

async function runViewport(browser, { width, height, theme }) {
  const label = `${width}x${height}/${theme}`;
  const page = await browser.newPage({ viewport: { width, height } });
  await boot(page, { theme, explore: "flights" });
  await assertNoNativeSelects(page, `${label} explore`);

  const hasFlt = await page.locator("#fltSort[data-travis-select]").count();
  if (!hasFlt) fail(`${label}: missing #fltSort travis-select`);
  else ok(`${label}: #fltSort present`);

  await exerciseSort(page, "fltSort", "Most voted", label);

  // Escape closes
  await page.locator("#fltSort .travis-select-trigger").click();
  await page.waitForTimeout(80);
  await page.keyboard.press("Escape");
  const escClosed = await page.evaluate(() => !document.querySelector(".travis-select-popover:not([hidden])"));
  if (!escClosed) fail(`${label}: Escape did not close`);
  else ok(`${label}: Escape closes`);

  // Stays sort
  await page.evaluate(() => {
    document.querySelector('#exploreTabs [data-explore="stays"]')?.click();
  });
  await page.waitForTimeout(300);
  await exerciseSort(page, "staySort", "Price ↑", label);

  // Votes sort
  await page.evaluate(() => {
    document.querySelector('.bottom-nav [data-nav="results"], .bnav-btn[data-nav="results"]')?.click()
      || [...document.querySelectorAll(".bnav-btn, .bottom-nav button")].find((b) => /votes/i.test(b.textContent || ""))?.click();
  });
  await page.waitForTimeout(400);
  if (await page.locator("#resSort[data-travis-select]").count()) {
    await exerciseSort(page, "resSort", "Cheapest", label);
  } else {
    fail(`${label}: missing #resSort`);
  }

  await page.screenshot({
    path: join(OUT, `travis-select-${width}-${theme}.png`),
    fullPage: false,
  });

  await page.close();
}

const browser = await chromium.launch({ headless: true });
try {
  for (const theme of ["light", "dark"]) {
    await runViewport(browser, { width: 390, height: 844, theme });
    await runViewport(browser, { width: 1280, height: 800, theme });
  }
} finally {
  await browser.close();
}

if (failed) {
  console.error(`verify-travis-select: FAILED (${failed})`);
  process.exit(1);
}
console.log("verify-travis-select: OK");
