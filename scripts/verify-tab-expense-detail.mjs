/**
 * Playwright QA for Tab expense detail modal + edit + safe delete.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.PLAN_URL || process.env.BASE_URL || "http://127.0.0.1:3000";

const errors = [];
const logs = [];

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
      localStorage.setItem("travis_curr_Arik", "USD");
      localStorage.removeItem("travis_ui_state");
      // Fresh demo expenses
      for (const k of Object.keys(localStorage)) {
        if (k.includes("tab_expenses")) localStorage.removeItem(k);
      }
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
  await page.waitForSelector("#tabExpenseList .tab-expense-row, #tabAddExpenseBtn", { timeout: 20000 });
  await page.waitForTimeout(400);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on("pageerror", err => errors.push("pageerror: " + err.message));
  page.on("console", msg => {
    if (msg.type() === "error") errors.push("console.error: " + msg.text());
  });

  await boot(page);

  const rowCount = await page.locator(".tab-expense-row").count();
  logs.push(`expense rows: ${rowCount}`);
  if (rowCount < 1) errors.push("expected at least one expense row");

  // Open detail
  await page.locator(".tab-expense-row").first().click();
  await page.waitForSelector(".exp-detail", { timeout: 8000 });
  const detailTitle = await page.locator(".tab-expense-sheet .sheet-title").textContent();
  logs.push(`detail title: ${detailTitle}`);
  if (!await page.locator("#expDetailEdit").count()) errors.push("missing Edit button");
  if (!await page.locator("#expDetailDelete").count()) errors.push("missing Delete button");
  if (!await page.locator(".exp-detail-people .exp-detail-person").count()) {
    errors.push("missing per-person breakdown");
  }

  await page.screenshot({ path: `${OUT}/expense-detail-mobile-light.png`, fullPage: false });

  // Edit flow
  await page.locator("#expDetailEdit").click();
  await page.waitForSelector("#tabDesc", { timeout: 8000 });
  const title = await page.locator(".tab-expense-sheet .sheet-title").textContent();
  if (!/Edit expense/i.test(title || "")) errors.push(`expected Edit expense title, got "${title}"`);
  const desc = await page.locator("#tabDesc").inputValue();
  if (!desc.trim()) errors.push("edit form description empty");
  const amt = await page.locator("#tabAmount").inputValue();
  if (!amt.trim()) errors.push("edit form amount empty");
  // Ensure currency pills (no native select)
  if (await page.locator("select").count()) errors.push("native select found in expense form");
  if (!(await page.locator(".exp-curr-chip, .exp-curr-toggle").count())) {
    errors.push("missing currency pills / More disclosure");
  }

  const newName = "Edited welcome dinner";
  await page.locator("#tabDesc").fill(newName);
  await page.locator("#tabExpenseNotes").fill("Updated note for QA");
  await page.locator("#tabAddBtn").click();
  await page.waitForTimeout(500);

  const listText = await page.locator("#tabExpenseList").textContent();
  if (!listText.includes(newName)) errors.push("list did not update after edit");

  // Re-open detail and verify notes + safe delete
  await page.locator(".tab-expense-row", { hasText: newName }).first().click();
  await page.waitForSelector(".exp-detail", { timeout: 8000 });
  const notes = await page.locator(".exp-detail-notes").textContent().catch(() => "");
  if (!/Updated note for QA/.test(notes || "")) errors.push("notes missing on detail after edit");

  // First delete tap should arm, not delete
  const beforeCount = await page.evaluate(() => document.querySelectorAll(".tab-expense-row").length);
  await page.locator("#expDetailDelete").click();
  await page.waitForTimeout(200);
  const armed = await page.locator("#expDetailDelete.is-confirm").count();
  if (!armed) errors.push("delete did not enter confirm state");
  // Sheet should still be open
  if (!(await page.locator(".exp-detail").count())) errors.push("detail closed on first delete tap");

  await page.locator("#expDetailDelete").click();
  await page.waitForTimeout(500);
  const afterCount = await page.locator(".tab-expense-row").count();
  if (afterCount !== beforeCount - 1 && afterCount !== Math.max(0, beforeCount - 1)) {
    // beforeCount was measured while sheet open; rows still in DOM under list
    const stillThere = await page.locator(".tab-expense-row", { hasText: newName }).count();
    if (stillThere) errors.push("expense still listed after confirmed delete");
  } else {
    logs.push(`delete ok: ${beforeCount} -> ${afterCount}`);
  }
  const stillThere = await page.locator(".tab-expense-row", { hasText: newName }).count();
  if (stillThere) errors.push("expense still listed after confirmed delete");

  // Dark mode desktop detail
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    try { localStorage.setItem("travis_theme", "dark"); } catch {}
    document.documentElement.setAttribute("data-theme", "dark");
  });
  await page.locator(".tab-expense-row").first().click();
  await page.waitForSelector(".exp-detail", { timeout: 8000 });
  await page.screenshot({ path: `${OUT}/expense-detail-desktop-dark.png`, fullPage: false });

  await browser.close();

  console.log(logs.join("\n"));
  if (errors.length) {
    console.error("\nFAILURES:");
    for (const e of errors) console.error(" -", e);
    process.exit(1);
  }
  console.log("\nExpense detail QA passed.");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
