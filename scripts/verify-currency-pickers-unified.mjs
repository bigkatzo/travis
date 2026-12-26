/**
 * Cross-entry-point check: header sheet, Settings edit, Add Expense
 * all share full CURRENCY_CATALOG + chip-only search UI.
 */
import { chromium } from "playwright";

const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan";
const errors = [];

function fail(msg) {
  errors.push(msg);
  console.error("FAIL:", msg);
}
function ok(msg) {
  console.log("OK:", msg);
}

async function boot(page, opts = ["USD", "PEN", "NZD"]) {
  await page.goto(`${base}?profile=Arik&tab=explore&v=${Date.now()}`, {
    waitUntil: "domcontentloaded",
  });
  await page.evaluate((opts) => {
    document.getElementById("splash")?.remove();
    localStorage.setItem("travis_profile", "Arik");
    localStorage.setItem("travis_theme", "light");
    localStorage.setItem("travis_curr_opts_Arik", JSON.stringify(opts));
    localStorage.setItem("travis_curr_Arik", opts[0]);
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  }, opts);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForSelector("#currSwitch .curr-btn", { timeout: 15000 });
}

function inspect(rootSel) {
  return (sel) => {
    const root = document.querySelector(sel);
    if (!root) return { missing: true };
    const search = root.querySelector("input[type='search']");
    const rows = root.querySelectorAll(".curr-edit-row, .curr-edit-list").length;
    const chips = [...root.querySelectorAll(".curr-chip")].map(
      (b) => b.dataset.toggleCurr || b.dataset.expCurr || b.dataset.replaceCurr
    );
    const on = [...root.querySelectorAll(".curr-chip.on")].map(
      (b) => b.dataset.toggleCurr || b.dataset.expCurr || b.dataset.replaceCurr
    );
    return {
      missing: false,
      hasSearch: !!search,
      rows,
      chipCount: chips.length,
      hasPen: chips.includes("PEN"),
      hasNzd: chips.includes("NZD"),
      hasZar: chips.includes("ZAR"),
      hasClp: chips.includes("CLP"),
      on,
      chips,
    };
  };
}

function assertFullCatalog(label, info, { expectOn } = {}) {
  if (info.missing) return fail(`${label}: missing`);
  if (!info.hasSearch) fail(`${label}: missing search`);
  else ok(`${label}: has search`);
  if (info.rows) fail(`${label}: still has row list (${info.rows})`);
  else ok(`${label}: chip-only`);
  if (info.chipCount < 20) fail(`${label}: catalog too small (${info.chipCount})`);
  else ok(`${label}: catalog size ${info.chipCount}`);
  for (const code of ["PEN", "NZD", "ZAR", "CLP"]) {
    const key = `has${code[0]}${code.slice(1).toLowerCase()}`;
    // hasPen / hasNzd / ...
  }
  if (!info.hasPen || !info.hasNzd || !info.hasZar || !info.hasClp) {
    fail(`${label}: missing PEN/NZD/ZAR/CLP`);
  } else ok(`${label}: PEN/NZD/ZAR/CLP present`);
  if (expectOn) {
    const sync = expectOn.every((c) => info.on.includes(c)) && info.on.length === expectOn.length;
    if (!sync) fail(`${label}: green sync want=${expectOn} got=${info.on}`);
    else ok(`${label}: green sync ${info.on.join(",")}`);
  }
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
});

await boot(page, ["USD", "PEN", "NZD"]);

// 1) Header long-hold sheet
await page.evaluate(() => window.openCurrencyPicker());
await page.waitForSelector("#currPickerSearch");
assertFullCatalog("header", await page.evaluate(inspect(), "#currReplaceSheet"), {
  expectOn: ["USD", "PEN", "NZD"],
});
await page.fill("#currPickerSearch", "Peruvian");
await page.waitForTimeout(80);
{
  const chips = await page.evaluate(() =>
    [...document.querySelectorAll("#currReplaceSheet .curr-chip")].map((b) => b.dataset.toggleCurr)
  );
  if (!chips.includes("PEN")) fail(`header search Peruvian missing PEN: ${chips}`);
  else ok(`header search Peruvian → ${chips.join(",")}`);
}
await page.evaluate(() => window.closeCurrencyPicker());
await page.waitForTimeout(200);

// 2) Settings → Edit options
await page.locator("#openPickerBtn").click();
await page.waitForSelector("#setCurrEditBtn", { timeout: 8000 });
await page.locator("#setCurrEditBtn").click();
await page.waitForSelector("#currEditPanel #currEditSearch", { timeout: 5000 });
assertFullCatalog("settings", await page.evaluate(inspect(), "#currEditPanel"), {
  expectOn: ["USD", "PEN", "NZD"],
});
await page.fill("#currEditSearch", "sol");
await page.waitForTimeout(80);
{
  const chips = await page.evaluate(() =>
    [...document.querySelectorAll("#currEditPanel .curr-chip")].map((b) => b.dataset.toggleCurr)
  );
  if (!chips.includes("PEN")) fail(`settings search sol missing PEN: ${chips}`);
  else ok(`settings search sol → ${chips.join(",")}`);
}
await page.keyboard.press("Escape");
await page.waitForTimeout(300);

// 3) Add Expense
await page.goto(`${base}?profile=Arik&tab=tab&v=${Date.now()}`, { waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  document.getElementById("splash")?.remove();
  localStorage.setItem("travis_curr_opts_Arik", JSON.stringify(["USD", "PEN", "NZD"]));
  localStorage.setItem("travis_curr_Arik", "USD");
  document.getElementById("pickerOverlay")?.classList.add("hidden");
});
await page.reload({ waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  document.getElementById("splash")?.remove();
  document.getElementById("pickerOverlay")?.classList.add("hidden");
});
await page.waitForTimeout(600);

// Click Tab nav then find add expense control
await page.evaluate(() => {
  const nav = [...document.querySelectorAll("button, [role='tab'], a")].find((el) =>
    /^\s*Tab\s*$/i.test((el.textContent || "").trim())
  );
  nav?.click();
});
await page.waitForTimeout(500);

const clicked = await page.evaluate(() => {
  const btns = [...document.querySelectorAll("button")];
  const add = btns.find((b) => /add.*expense|expense/i.test((b.textContent || "").trim()));
  if (add) {
    add.click();
    return (add.textContent || "").trim();
  }
  // Fallback: look for + FAB on Tab
  const fab = document.querySelector("#tabAddBtn, .tab-fab, [data-action='add-expense']");
  if (fab) {
    fab.click();
    return fab.id || fab.className;
  }
  return null;
});
console.log("expense open via", clicked);
await page.waitForTimeout(600);

let exp = await page.evaluate(inspect(), ".exp-curr-picker");
if (exp.missing) {
  // One more try: click visible "Add" in tab view
  await page.getByRole("button", { name: /add/i }).first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  exp = await page.evaluate(inspect(), ".exp-curr-picker");
}
assertFullCatalog("expense", exp);
if (!exp.missing && !exp.on.includes("USD") && !exp.on.includes("PEN") && !exp.on.includes("NZD")) {
  // single-select: exactly one active (display currency)
  if (exp.on.length !== 1) fail(`expense: expected 1 active chip, got ${exp.on}`);
  else ok(`expense: active ${exp.on[0]}`);
}
if (!exp.missing) {
  await page.fill("#expCurrSearch", "PEN");
  await page.waitForTimeout(80);
  const chips = await page.evaluate(() =>
    [...document.querySelectorAll(".exp-curr-picker .curr-chip")].map((b) => b.dataset.expCurr)
  );
  if (!chips.includes("PEN")) fail(`expense search PEN missing: ${chips}`);
  else ok(`expense search PEN → ${chips.join(",")}`);
}

await browser.close();

if (errors.length) {
  console.error("\n" + errors.length + " failure(s)");
  process.exit(1);
}
console.log("\nAll unified currency picker checks passed.");
