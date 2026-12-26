/**
 * Capture chip-only currency picker screenshot for /plan long-hold popover.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});

await page.goto(`${base}?profile=Arik&tab=explore&explore=flights&v=${Date.now()}`, {
  waitUntil: "domcontentloaded",
});
await page.evaluate(() => {
  document.getElementById("splash")?.classList.add("hidden");
  document.getElementById("splash")?.remove();
  try {
    localStorage.setItem("travis_profile", "Arik");
    localStorage.setItem("travis_theme", "light");
    localStorage.setItem("travis_curr_opts_Arik", JSON.stringify(["USD", "EUR", "ILS"]));
    localStorage.setItem("travis_curr_Arik", "USD");
  } catch {}
  document.getElementById("pickerOverlay")?.classList.add("hidden");
});
await page.reload({ waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  document.getElementById("splash")?.classList.add("hidden");
  document.getElementById("splash")?.remove();
  document.getElementById("pickerOverlay")?.classList.add("hidden");
});
await page.waitForSelector("#currSwitch .curr-btn", { timeout: 15000 });
await page.waitForTimeout(400);

await page.evaluate(() => window.openCurrencyPicker?.());
await page.waitForSelector("#currReplaceBackdrop:not(.hidden) #currPickerSearch", { timeout: 8000 });
await page.waitForTimeout(250);

const check = await page.evaluate(() => {
  const sheet = document.getElementById("currReplaceSheet");
  const search = sheet?.querySelector("#currPickerSearch");
  const listRows = sheet?.querySelectorAll(".curr-edit-row, .curr-edit-list")?.length || 0;
  const hint = (sheet?.querySelector(".curr-picker-hint")?.textContent || "").trim();
  const on = [...(sheet?.querySelectorAll(".curr-chip.on") || [])].map((b) => b.dataset.toggleCurr);
  const opts = window.__travisPlanState?.currencyOptions || [];
  return {
    hasSearch: !!search,
    listRows,
    hint,
    on,
    opts,
    sync: on.length === opts.length && opts.every((c) => on.includes(c)),
  };
});
console.log(JSON.stringify(check, null, 2));
if (!check.hasSearch) throw new Error("missing search");
if (check.listRows) throw new Error("row list still present");
if (!check.sync) throw new Error(`chip/header sync failed on=${check.on} opts=${check.opts}`);
if (!/3\/3 in header/.test(check.hint)) throw new Error(`bad hint: ${check.hint}`);

await page.screenshot({
  path: `${OUT}/currency-picker-chips.png`,
  fullPage: false,
});
console.log(`wrote ${OUT}/currency-picker-chips.png`);

await browser.close();
