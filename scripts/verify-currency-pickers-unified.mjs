/**
 * Cross-entry-point check:
 * - Header long-hold sheet + Settings edit: full CURRENCY_CATALOG chip + search UI
 * - Add Expense: compact 1–3 header chips + More ⌄ disclosure tray (rest of catalog)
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
  if (!info.hasPen || !info.hasNzd || !info.hasZar || !info.hasClp) {
    fail(`${label}: missing PEN/NZD/ZAR/CLP`);
  } else ok(`${label}: PEN/NZD/ZAR/CLP present`);
  if (expectOn) {
    const sync = expectOn.every((c) => info.on.includes(c)) && info.on.length === expectOn.length;
    if (!sync) fail(`${label}: green sync want=${expectOn} got=${info.on}`);
    else ok(`${label}: green sync ${info.on.join(",")}`);
  }
}

function inspectExpenseCurrency() {
  const wrap = document.querySelector(".exp-curr-wrap");
  const root = document.querySelector(".exp-curr-compact");
  if (!root || !wrap) return { missing: true };
  const search = wrap.querySelector("input[type='search']");
  const nativeSelect = wrap.querySelector("select");
  const chips = [...root.querySelectorAll(".curr-chip, .exp-curr-chip")].map(
    (b) => b.dataset.expCurr
  );
  const on = [...root.querySelectorAll(".curr-chip.on, .exp-curr-chip.on")].map(
    (b) => b.dataset.expCurr
  );
  const toggle = wrap.querySelector("#expCurrToggle, .exp-curr-toggle");
  const tray = wrap.querySelector("#expCurrTray, .exp-curr-tray");
  const trayChips = tray
    ? [...tray.querySelectorAll(".curr-chip, .exp-curr-chip")].map((b) => b.dataset.expCurr)
    : [];
  const toggleText = (toggle?.textContent || "").replace(/\s+/g, " ").trim();
  return {
    missing: false,
    hasSearch: !!search,
    hasNativeSelect: !!nativeSelect,
    chipCount: chips.length,
    chips,
    on,
    hasToggle: !!toggle,
    toggleText,
    expanded: wrap.classList.contains("is-open"),
    toggleExpanded: toggle?.getAttribute("aria-expanded") === "true",
    trayCount: trayChips.length,
    trayHasZar: trayChips.includes("ZAR"),
    trayHasClp: trayChips.includes("CLP"),
    trayHasPen: trayChips.includes("PEN"),
    paidByVisible: !!document.querySelector(".exp-payer-row, [data-payer]"),
  };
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

// 3) Add Expense — compact chips + More ⌄ disclosure (NOT full catalog chip grid / native select)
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
  const fab = document.querySelector("#tabAddBtn, .tab-fab, [data-action='add-expense']");
  if (fab) {
    fab.click();
    return fab.id || fab.className;
  }
  return null;
});
console.log("expense open via", clicked);
await page.waitForTimeout(600);

let exp = await page.evaluate(inspectExpenseCurrency);
if (exp.missing) {
  await page.getByRole("button", { name: /add/i }).first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  exp = await page.evaluate(inspectExpenseCurrency);
}

if (exp.missing) fail("expense: missing compact currency row");
else {
  if (exp.hasSearch) fail("expense: should not show search box");
  else ok("expense: no search box");
  if (exp.hasNativeSelect) fail("expense: native <select> should be gone");
  else ok("expense: no native select");
  if (exp.chipCount < 1 || exp.chipCount > 3) fail(`expense: expected 1–3 chips, got ${exp.chipCount}`);
  else ok(`expense: ${exp.chipCount} header chips (${exp.chips.join(",")})`);
  if (!exp.chips.includes("USD") || !exp.chips.includes("PEN") || !exp.chips.includes("NZD")) {
    fail(`expense: chips should match header opts, got ${exp.chips}`);
  } else ok("expense: chips match header opts");
  if (!exp.hasToggle) fail("expense: missing More ⌄ disclosure toggle");
  else ok("expense: has More ⌄ disclosure toggle");
  if (!/More/i.test(exp.toggleText || "") || !/⌄|v/i.test(exp.toggleText || "")) {
    fail(`expense: toggle should read More ⌄, got "${exp.toggleText}"`);
  } else ok(`expense: toggle label "${exp.toggleText}"`);
  if (exp.expanded || exp.toggleExpanded) fail("expense: disclosure should start collapsed");
  else ok("expense: disclosure starts collapsed");
  if (exp.trayCount < 20) fail(`expense: tray catalog too small (${exp.trayCount})`);
  else ok(`expense: tray catalog size ${exp.trayCount}`);
  if (!exp.trayHasZar || !exp.trayHasClp) fail("expense: tray missing ZAR/CLP");
  else ok("expense: tray has ZAR/CLP");
  if (exp.trayHasPen) fail("expense: tray should omit header currencies (PEN)");
  else ok("expense: tray omits header currencies");
  if (exp.on.length !== 1 || exp.on[0] !== "USD") fail(`expense: expected USD chip active, got ${exp.on}`);
  else ok("expense: USD chip active");
  if (!exp.paidByVisible) fail("expense: Paid by not visible");
  else ok("expense: Paid by visible");
}

if (!exp.missing && exp.hasToggle) {
  await page.locator("#expCurrToggle").click();
  await page.waitForTimeout(120);
  const opened = await page.evaluate(() => {
    const wrap = document.querySelector(".exp-curr-wrap");
    const toggle = document.querySelector("#expCurrToggle");
    return {
      expanded: wrap?.classList.contains("is-open"),
      aria: toggle?.getAttribute("aria-expanded"),
    };
  });
  if (!opened.expanded || opened.aria !== "true") {
    fail(`expense: disclosure did not open (expanded=${opened.expanded} aria=${opened.aria})`);
  } else ok("expense: disclosure opens on More ⌄ tap");

  await page.locator('.exp-curr-tray [data-exp-curr="ZAR"]').click();
  await page.waitForTimeout(150);
  const after = await page.evaluate(() => {
    const wrap = document.querySelector(".exp-curr-wrap");
    const root = document.querySelector(".exp-curr-compact");
    const chips = [...root.querySelectorAll(".curr-chip, .exp-curr-chip")].map(
      (b) => b.dataset.expCurr
    );
    const on = [...root.querySelectorAll(".curr-chip.on, .exp-curr-chip.on")].map(
      (b) => b.dataset.expCurr
    );
    const tray = wrap.querySelector(".exp-curr-tray");
    const trayHasZar = !!tray?.querySelector('[data-exp-curr="ZAR"]');
    return {
      chips,
      on,
      expanded: wrap.classList.contains("is-open"),
      trayHasZar,
    };
  });
  if (after.expanded) fail("expense: tray should collapse after picking ZAR");
  else ok("expense: tray collapses after pick");
  if (!after.chips.includes("ZAR")) fail(`expense: ZAR should stay in top row when collapsed, got ${after.chips}`);
  else ok("expense: ZAR kept visible in top row");
  if (after.on.length !== 1 || after.on[0] !== "ZAR") fail(`expense: expected ZAR active, got ${after.on}`);
  else ok("expense: ZAR chip active");
  if (after.trayHasZar) fail("expense: ZAR should leave tray while pinned in top row");
  else ok("expense: ZAR omitted from tray while selected");
}

await browser.close();

if (errors.length) {
  console.error("\n" + errors.length + " failure(s)");
  process.exit(1);
}
console.log("\nAll unified currency picker checks passed.");
