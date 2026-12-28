/**
 * Verify Stays Map price pins update immediately when the header currency changes.
 * Mobile 390×844: Explore → Stays → Map, tap currencies, assert .pbubble text,
 * preserve map center/zoom fingerprint, screenshot non-USD pins.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";
const failures = [];

function fail(msg) {
  failures.push(msg);
  console.error("FAIL:", msg);
}

function pinsMatchCurrency(texts, code) {
  const priced = (texts || []).filter(
    (t) => t && !t.includes("Group pick") && !/^Group rate/.test(t) && /\d/.test(t)
  );
  if (!priced.length) return false;
  return priced.every((t) => {
    if (code === "USD") return /\$\d/.test(t) && !/MX\$|R\$|C\$|A\$|HK\$|NZ\$|CLP\$|AR\$|COL\$/.test(t);
    if (code === "EUR") return /€\d/.test(t);
    if (code === "ILS") return /₪\d/.test(t);
    if (code === "MXN") return /MX\$\d/.test(t);
    if (code === "BRL") return /R\$\d/.test(t);
    return false;
  });
}

async function bootMap(page) {
  await page.addInitScript(() => {
    try {
      localStorage.removeItem("travis_ui_state");
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", "light");
      localStorage.setItem("travis_curr_opts_Arik", JSON.stringify(["USD", "EUR", "BRL"]));
      localStorage.setItem("travis_curr_Arik", "USD");
    } catch {}
  });
  const qs = new URLSearchParams({
    profile: "Arik",
    tab: "explore",
    explore: "stays",
  });
  await page.goto(`${base}?${qs}&v=${Date.now()}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForSelector("#currSwitch .curr-btn", { timeout: 20000 });
  await page.locator('#exploreTabs .explore-tab[data-explore="stays"]').click({ force: true });
  await page.waitForTimeout(500);

  // Switch to map view
  await page.locator("#staysViewFab").click({ force: true });
  await page.waitForSelector("#tripMap .pbubble", { timeout: 25000 });
  await page.waitForTimeout(700);
}

async function mapSnapshot(page) {
  return page.evaluate(() => {
    const active = document.querySelector("#currSwitch .curr-btn.active")?.dataset.curr || null;
    const pins = [...document.querySelectorAll("#tripMap .pbubble")].map((el) => ({
      text: (el.textContent || "").replace(/\s+/g, " ").trim(),
      hasAmt: !!el.querySelector(".amt[data-usd]"),
    }));
    const pricedTexts = pins
      .map((p) => p.text)
      .filter((t) => t && !t.includes("Group pick") && !/^Group rate/.test(t) && /\d/.test(t));
    const pane = document.querySelector("#tripMap .leaflet-map-pane")?.style?.transform || "";
    const markers = [...document.querySelectorAll("#tripMap .leaflet-marker-icon")].map(
      (m) => m.style.transform || ""
    );
    return {
      active,
      pinCount: pins.length,
      pricedTexts,
      hasAmtCount: pins.filter((p) => p.hasAmt).length,
      pane,
      markers: markers.slice(0, 16),
      markerCount: markers.length,
      preview: document.querySelector("#mapPreview .amt[data-usd]")?.textContent || null,
      mapHidden: document.getElementById("staysMap")?.classList.contains("hidden") || false,
    };
  });
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});
page.on("pageerror", (e) => fail("pageerror: " + String(e)));

await bootMap(page);

const before = await mapSnapshot(page);
console.log("boot", {
  active: before.active,
  pins: before.pinCount,
  hasAmt: before.hasAmtCount,
  sample: before.pricedTexts.slice(0, 6),
});
if (before.active !== "USD") fail(`expected USD on boot, got ${before.active}`);
if (before.pinCount < 1) fail("no map price pins on boot");
if (!pinsMatchCurrency(before.pricedTexts, "USD")) {
  fail("boot pins not in USD: " + JSON.stringify(before.pricedTexts.slice(0, 8)));
}
if (before.hasAmtCount < 1) fail("map pins missing .amt[data-usd] wrappers");

const viewBefore = { pane: before.pane, markers: before.markers, markerCount: before.markerCount };
const codes = ["EUR", "BRL", "USD", "EUR"];

for (const code of codes) {
  const btn = page.locator(`#currSwitch .curr-btn[data-curr="${code}"]`);
  if (!(await btn.count())) {
    fail(`missing header currency button ${code}`);
    continue;
  }
  await btn.click();
  await page.waitForTimeout(550);

  const snap = await mapSnapshot(page);
  console.log("after", code, {
    active: snap.active,
    sample: snap.pricedTexts.slice(0, 6),
    hasAmt: snap.hasAmtCount,
  });

  if (snap.active !== code) fail(`header active expected ${code}, got ${snap.active}`);
  if (snap.mapHidden) fail(`left map view after currency ${code}`);
  if (!pinsMatchCurrency(snap.pricedTexts, code)) {
    fail(`pins did not update to ${code}: ${JSON.stringify(snap.pricedTexts.slice(0, 10))}`);
  } else {
    console.log("ok pins match", code);
  }
}

const after = await mapSnapshot(page);
const overlap = viewBefore.markers.filter((t) => after.markers.includes(t)).length;
if (viewBefore.pane === after.pane) {
  console.log("map pane transform unchanged");
} else if (overlap >= Math.min(2, viewBefore.markers.length)) {
  console.log("map bounds/zoom preserved (marker transform overlap)", overlap);
} else {
  fail(
    `map view shifted after currency taps: overlap=${overlap} beforePane=${viewBefore.pane} afterPane=${after.pane}`
  );
}

// Screenshot with BRL (non-USD)
await page.locator('#currSwitch .curr-btn[data-curr="BRL"]').click();
await page.waitForTimeout(600);
const final = await mapSnapshot(page);
if (!pinsMatchCurrency(final.pricedTexts, "BRL")) {
  fail(`screenshot currency pins not BRL: ${JSON.stringify(final.pricedTexts.slice(0, 8))}`);
}
const shotPath = `${OUT}/map-currency-fix.png`;
await page.screenshot({ path: shotPath, fullPage: false });
console.log("saved", shotPath, "sample", final.pricedTexts.slice(0, 6));

await browser.close();

if (failures.length) {
  console.error(`\nFAILED: ${failures.length} issue(s)\n - ${failures.join("\n - ")}`);
  process.exit(1);
}
console.log("\nMap currency pin checks passed.");
