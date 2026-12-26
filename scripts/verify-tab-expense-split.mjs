/**
 * Playwright QA for Tab Add Expense split math (mobile 390×844).
 * - ILS 100 / Shares 1x×5 → ₪20.00 each
 * - USD 100 / 3 people → $33.34, $33.33, $33.33
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.PLAN_URL || process.env.BASE_URL || "http://127.0.0.1:3000";

async function boot(page) {
  await page.goto(`${BASE}/plan/?profile=Arik&tab=tab&v=${Date.now()}`, {
    waitUntil: "domcontentloaded",
  });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", "light");
      localStorage.setItem("travis_curr_opts_Arik", JSON.stringify(["USD", "EUR", "ILS"]));
      localStorage.setItem("travis_curr_Arik", "ILS");
      localStorage.removeItem("travis_ui_state");
    } catch {}
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
    try {
      if (typeof setNav === "function") setNav("tab");
      else document.querySelector('[data-nav="tab"]')?.click();
    } catch {}
  });
  await page.waitForSelector("#tabAddExpenseBtn", { timeout: 20000 });
  await page.waitForTimeout(400);
}

async function openAddExpense(page) {
  await page.locator("#tabAddExpenseBtn").click();
  await page.waitForSelector(".tab-expense-sheet .exp-amount, #tabAmount", { timeout: 10000 });
}

async function selectCurrency(page, code) {
  const topChip = page.locator(`.exp-curr-compact .exp-curr-chip[data-exp-curr="${code}"], .exp-curr-compact .exp-curr-pill[data-exp-curr="${code}"]`);
  if (await topChip.count()) {
    await topChip.first().click();
  } else {
    const toggle = page.locator("#expCurrToggle, .exp-curr-toggle");
    if (await toggle.count()) {
      const expanded = await toggle.first().getAttribute("aria-expanded");
      if (expanded !== "true") await toggle.first().click();
    }
    await page.locator(`.exp-curr-tray [data-exp-curr="${code}"], [data-exp-curr="${code}"]`).first().click();
  }
  await page.waitForTimeout(150);
}

async function setAmount(page, value) {
  const input = page.locator("#tabAmount");
  await input.fill("");
  await input.type(String(value), { delay: 20 });
  await page.waitForTimeout(200);
}

async function selectMode(page, mode) {
  await page.locator(`.exp-mode[data-mode="${mode}"]`).click();
  await page.waitForTimeout(150);
}

async function setAllSharesTo1x(page) {
  // Couples default to 2x — decrement until every stepper reads 1x.
  for (let pass = 0; pass < 6; pass++) {
    const decs = page.locator("[data-share-dec]");
    const n = await decs.count();
    let changed = false;
    for (let i = 0; i < n; i++) {
      const btn = decs.nth(i);
      const label = await btn.locator("xpath=../span[contains(@class,'exp-step-val') | preceding-sibling::span[contains(@class,'exp-step-val')] | following-sibling::span[contains(@class,'exp-step-val')]").first().textContent().catch(() => null);
      const row = btn.locator("xpath=ancestor::*[contains(@class,'exp-person')][1]");
      const val = await row.locator(".exp-step-val").textContent();
      if (val && !/^1x$/.test(val.trim())) {
        await btn.click();
        changed = true;
        await page.waitForTimeout(80);
      }
    }
    if (!changed) break;
  }
}

async function readShareLabels(page) {
  return page.evaluate(() => {
    return [...document.querySelectorAll(".exp-person.on")].map(row => {
      const name = row.querySelector(".exp-person-name")?.textContent?.trim() || "";
      const share = row.querySelector(".exp-share")?.textContent?.trim() || "";
      const step = row.querySelector(".exp-step-val")?.textContent?.trim() || "";
      return { name, share, step };
    });
  });
}

async function uncheckPeople(page, names) {
  for (const name of names) {
    const row = page.locator(".exp-person.on", { hasText: name }).first();
    if (await row.count()) {
      await row.click();
      await page.waitForTimeout(100);
    }
  }
}

const errors = [];

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await boot(page);
  await openAddExpense(page);

  // --- ILS 100 / Shares 1x × 5 ---
  await selectCurrency(page, "ILS");
  await setAmount(page, "100");
  await selectMode(page, "shares");
  await setAllSharesTo1x(page);
  await page.waitForTimeout(300);
  let rows = await readShareLabels(page);
  console.log("ILS shares rows:", JSON.stringify(rows, null, 2));
  if (rows.length !== 5) errors.push(`expected 5 rows, got ${rows.length}`);
  for (const r of rows) {
    if (!/^1x$/.test(r.step)) errors.push(`${r.name} share weight ${r.step}, expected 1x`);
    if (!r.share.includes("20.00")) {
      errors.push(`${r.name} got "${r.share}", expected ₪20.00`);
    }
  }
  const shot1 = `${OUT}/shares-100-ils-exact.png`;
  await page.locator(".tab-expense-sheet, #sheetContent").first().screenshot({ path: shot1 }).catch(async () => {
    await page.screenshot({ path: shot1, fullPage: false });
  });
  console.log("wrote", shot1);

  // --- USD 100 / 3 people ---
  await selectCurrency(page, "USD");
  await setAmount(page, "100");
  await selectMode(page, "shares");
  await setAllSharesTo1x(page);
  // Uncheck two people so 3 remain
  await uncheckPeople(page, ["Eitan & Gabi", "Noy & Sebas"]);
  await page.waitForTimeout(300);
  rows = await readShareLabels(page);
  console.log("USD 3-way rows:", JSON.stringify(rows, null, 2));
  if (rows.length !== 3) errors.push(`expected 3 USD rows, got ${rows.length}`);
  const amounts = rows.map(r => r.share.replace(/[^\d.]/g, ""));
  const sorted = [...amounts].sort();
  const expect = ["33.33", "33.33", "33.34"].sort();
  if (JSON.stringify(sorted) !== JSON.stringify(expect)) {
    errors.push(`USD 3-way got ${JSON.stringify(amounts)}, expected 33.34/33.33/33.33`);
  }
  const sum = amounts.reduce((s, a) => s + Number(a), 0);
  if (Math.abs(sum - 100) > 0.001) errors.push(`USD 3-way sum ${sum}, expected 100`);
  const shot2 = `${OUT}/shares-100-usd-three.png`;
  await page.screenshot({ path: shot2, fullPage: false });
  console.log("wrote", shot2);

  await browser.close();

  if (errors.length) {
    console.error("\nFAILURES:");
    for (const e of errors) console.error(" -", e);
    process.exit(1);
  }
  console.log("\nPlaywright Tab split QA passed.");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
