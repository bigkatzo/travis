/**
 * Playwright verification for /plan header currency selector.
 * Mobile 390×844 + desktop 1440×900:
 *  - short-tap switches active currency
 *  - long-hold opens currency picker (1–3 toggles)
 *  - toggle down to 1 / up to 3
 *  - no layout jump / overflow
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/index.html";

function almostEqual(a, b, tol = 0.75) {
  return a != null && b != null && Math.abs(a - b) <= tol;
}

async function boot(page, { profile = "Arik", opts = ["USD", "EUR", "ILS"], active = "USD" } = {}) {
  const qs = new URLSearchParams({ profile, tab: "explore", explore: "flights" });
  await page.goto(`${base}?${qs.toString()}&v=${Date.now()}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(({ profile, opts, active }) => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    try {
      localStorage.removeItem("travis_ui_state");
      localStorage.setItem("travis_profile", profile);
      localStorage.setItem("travis_theme", "light");
      localStorage.setItem("travis_curr_opts_" + profile, JSON.stringify(opts));
      localStorage.setItem("travis_curr_" + profile, active);
    } catch {}
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  }, { profile, opts, active });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForSelector("#currSwitch .curr-btn", { timeout: 15000 });
  await page.waitForTimeout(400);
}

async function measureSwitcher(page) {
  return page.evaluate(() => {
    const sw = document.getElementById("currSwitch");
    const avatar = document.getElementById("openPickerBtn");
    const thumb = document.getElementById("currThumb");
    const active = sw?.querySelector(".curr-btn.active");
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, left: r.left };
    };
    const btns = [...(sw?.querySelectorAll(".curr-btn") || [])].map((b) => ({
      curr: b.dataset.curr,
      active: b.classList.contains("active"),
      ...box(b),
    }));
    return {
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      switch: box(sw),
      avatar: box(avatar),
      thumb: box(thumb),
      active: active ? { curr: active.dataset.curr, ...box(active) } : null,
      btns,
      count: Number(sw?.dataset.count || btns.length),
      ready: sw?.classList.contains("is-ready"),
      samplePrice: document.querySelector(".amt[data-usd]")?.textContent || null,
      opts: btns.map((b) => b.curr),
    };
  });
}

async function longPressCurrency(page) {
  const btn = page.locator("#currSwitch .curr-btn").first();
  const box = await btn.boundingBox();
  if (!box) throw new Error("currency button missing");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(480);
  await page.mouse.up();
  await page.waitForTimeout(200);
}

async function runViewport(browser, { width, height, label, screenshotPicker }) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: width < 500,
    hasTouch: width < 500,
    deviceScaleFactor: width < 500 ? 2 : 1,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await boot(page);
  const before = await measureSwitcher(page);
  if (!before.ready) errors.push(`${label}: switcher not ready`);
  if (before.overflow) errors.push(`${label}: horizontal overflow on load`);
  if (before.count !== 3) errors.push(`${label}: expected 3 header currencies, got ${before.count}`);

  // (d) Short-tap switching — no width jitter
  const widths = [];
  const avatarXs = [];
  const prices = [];
  for (const code of before.opts) {
    await page.locator(`#currSwitch .curr-btn[data-curr="${code}"]`).click();
    await page.waitForTimeout(500);
    const m = await measureSwitcher(page);
    widths.push(m.switch?.w);
    avatarXs.push(m.avatar?.x);
    prices.push(m.samplePrice);
    if (m.active?.curr !== code) errors.push(`${label}: short-tap active expected ${code}, got ${m.active?.curr}`);
    if (m.overflow) errors.push(`${label}: overflow after short-tap ${code}`);
    if (m.thumb && m.active) {
      if (!almostEqual(m.thumb.x, m.active.x, 2.5) || !almostEqual(m.thumb.w, m.active.w, 2.5)) {
        errors.push(`${label}: thumb misaligned after short-tap ${code}`);
      }
    }
  }
  for (let i = 1; i < widths.length; i++) {
    if (!almostEqual(widths[0], widths[i], 1)) errors.push(`${label}: width jitter ${widths[0]}→${widths[i]}`);
    if (!almostEqual(avatarXs[0], avatarXs[i], 1)) errors.push(`${label}: avatar shift ${avatarXs[0]}→${avatarXs[i]}`);
  }
  if (new Set(prices.filter(Boolean)).size < 2) {
    errors.push(`${label}: prices did not update across short-taps`);
  }

  // (a) Long-hold opens selection picker
  await longPressCurrency(page);
  const pickerOpen = await page.evaluate(() => {
    const bd = document.getElementById("currReplaceBackdrop");
    return !!(bd && !bd.classList.contains("hidden") && document.querySelector("#currReplaceSheet .curr-chip, #currReplaceSheet [data-toggle-curr]"));
  });
  if (!pickerOpen) errors.push(`${label}: long-hold did not open currency picker`);

  if (screenshotPicker) {
    await page.screenshot({ path: `${OUT}/currency-longpress-mobile.png`, fullPage: false });
  }

  // (b) Toggle down to 1 currency
  // Uncheck two selected chips/rows that are on
  for (let n = 0; n < 2; n++) {
    const onChip = page.locator("#currReplaceSheet .curr-chip.on, #currReplaceSheet .curr-edit-row.on").first();
    if (await onChip.count()) {
      await onChip.click();
      await page.waitForTimeout(350);
    }
  }
  let afterDown = await measureSwitcher(page);
  // Header updates while picker open
  afterDown = await page.evaluate(() => ({
    count: document.querySelectorAll("#currSwitch .curr-btn").length,
    opts: [...document.querySelectorAll("#currSwitch .curr-btn")].map((b) => b.dataset.curr),
  }));
  if (afterDown.count !== 1) {
    errors.push(`${label}: toggle-down expected 1 currency, got ${afterDown.count} (${afterDown.opts})`);
  }

  // Soft min: unchecking the last should keep 1
  const lastOn = page.locator("#currReplaceSheet .curr-chip.on, #currReplaceSheet .curr-edit-row.on").first();
  if (await lastOn.count()) {
    await lastOn.click();
    await page.waitForTimeout(300);
  }
  const stillOne = await page.evaluate(() => document.querySelectorAll("#currSwitch .curr-btn").length);
  if (stillOne !== 1) errors.push(`${label}: soft min failed, count=${stillOne}`);

  // (c) Toggle up to 3 currencies
  const offChips = page.locator("#currReplaceSheet .curr-chip:not(.on)");
  const offCount = await offChips.count();
  for (let i = 0; i < Math.min(2, offCount); i++) {
    await offChips.nth(i).click();
    await page.waitForTimeout(300);
  }
  const afterUp = await page.evaluate(() => document.querySelectorAll("#currSwitch .curr-btn").length);
  if (afterUp !== 3) errors.push(`${label}: toggle-up expected 3 currencies, got ${afterUp}`);

  // Max-3 lenient swap: adding a 4th should keep count at 3
  const anotherOff = page.locator("#currReplaceSheet .curr-chip:not(.on)").first();
  if (await anotherOff.count()) {
    const beforeOpts = await page.evaluate(() =>
      [...document.querySelectorAll("#currSwitch .curr-btn")].map((b) => b.dataset.curr)
    );
    await anotherOff.click();
    await page.waitForTimeout(350);
    const afterSwap = await page.evaluate(() => ({
      count: document.querySelectorAll("#currSwitch .curr-btn").length,
      opts: [...document.querySelectorAll("#currSwitch .curr-btn")].map((b) => b.dataset.curr),
    }));
    if (afterSwap.count !== 3) errors.push(`${label}: max-3 swap failed count=${afterSwap.count}`);
    if (JSON.stringify(beforeOpts) === JSON.stringify(afterSwap.opts)) {
      errors.push(`${label}: max-3 swap did not change options`);
    }
  }

  // Toast should not clip if one appears
  const toastBox = await page.evaluate(() => {
    const t = document.getElementById("toast");
    if (!t?.classList.contains("show")) return null;
    const r = t.getBoundingClientRect();
    return { left: r.left, right: r.right, vw: window.innerWidth };
  });
  if (toastBox && (toastBox.left < -1 || toastBox.right > toastBox.vw + 1)) {
    errors.push(`${label}: toast clips viewport`);
  }

  // Close picker via ESC
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  const closed = await page.evaluate(() =>
    document.getElementById("currReplaceBackdrop")?.classList.contains("hidden")
  );
  if (!closed) errors.push(`${label}: ESC did not close currency picker`);

  // Single-pill header is still long-holdable
  await page.evaluate(() => {
    try {
      localStorage.setItem("travis_curr_opts_Arik", JSON.stringify(["EUR"]));
      localStorage.setItem("travis_curr_Arik", "EUR");
    } catch {}
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForSelector('#currSwitch[data-count="1"] .curr-btn');
  await longPressCurrency(page);
  const singlePicker = await page.evaluate(() => {
    const bd = document.getElementById("currReplaceBackdrop");
    return !!(bd && !bd.classList.contains("hidden"));
  });
  if (!singlePicker) errors.push(`${label}: long-hold on single pill did not open picker`);

  await page.close();
  return { label, errors, widths, prices };
}

const browser = await chromium.launch({ headless: true });
const results = [];
results.push(await runViewport(browser, { width: 390, height: 844, label: "mobile", screenshotPicker: true }));
results.push(await runViewport(browser, { width: 1440, height: 900, label: "desktop", screenshotPicker: false }));
await browser.close();

const allErrors = results.flatMap((r) => r.errors);
for (const r of results) {
  console.log(`\n=== ${r.label} ===`);
  console.log("widths", r.widths);
  console.log("prices", r.prices);
  if (r.errors.length) console.log("ERRORS:\n - " + r.errors.join("\n - "));
  else console.log("ok");
}
if (allErrors.length) {
  console.error(`\nFAILED: ${allErrors.length} issue(s)`);
  process.exit(1);
}
console.log("\nAll currency selector checks passed.");
