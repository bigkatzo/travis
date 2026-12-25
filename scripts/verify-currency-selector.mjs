/**
 * Playwright verification for /plan header currency selector.
 * Mobile 390×844 + desktop 1440×900: pill stability, price sync, edit panel, replace sheet.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/index.html";

function almostEqual(a, b, tol = 0.75) {
  return a != null && b != null && Math.abs(a - b) <= tol;
}

async function boot(page, { profile = "Arik" } = {}) {
  const qs = new URLSearchParams({ profile, tab: "explore", explore: "flights" });
  await page.goto(`${base}?${qs.toString()}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(({ profile }) => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    try {
      localStorage.removeItem("travis_ui_state");
      localStorage.setItem("travis_profile", profile);
      localStorage.setItem("travis_theme", "light");
      // Stable 3-currency set for layout tests
      localStorage.setItem("travis_curr_opts_" + profile, JSON.stringify(["USD", "EUR", "ILS"]));
      localStorage.setItem("travis_curr_" + profile, "USD");
    } catch {}
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  }, { profile });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForSelector("#currSwitch .curr-btn", { timeout: 15000 });
  await page.waitForTimeout(500);
}

async function measureSwitcher(page) {
  return page.evaluate(() => {
    const sw = document.getElementById("currSwitch");
    const cluster = document.getElementById("headerActionsCluster");
    const avatar = document.getElementById("openPickerBtn");
    const bell = document.getElementById("notiBellBtn");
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
      cluster: box(cluster),
      avatar: box(avatar),
      bell: box(bell),
      thumb: box(thumb),
      active: active ? { curr: active.dataset.curr, ...box(active) } : null,
      btns,
      count: sw?.dataset.count,
      ready: sw?.classList.contains("is-ready"),
      samplePrice: document.querySelector(".amt[data-usd]")?.textContent || null,
    };
  });
}

async function tapCurrency(page, code) {
  await page.locator(`#currSwitch .curr-btn[data-curr="${code}"]`).click();
  await page.waitForTimeout(550);
}

async function openSettingsCurrencyEdit(page) {
  // With a selected profile, the avatar opens Settings (not the picker).
  await page.evaluate(() => {
    document.getElementById("pickerOverlay")?.classList.add("hidden");
    document.getElementById("splash")?.classList.add("hidden");
  });
  const hasProfile = await page.evaluate(() => !!localStorage.getItem("travis_profile"));
  if (!hasProfile) {
    await page.evaluate(() => localStorage.setItem("travis_profile", "Arik"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.evaluate(() => {
      document.getElementById("splash")?.remove();
      document.getElementById("pickerOverlay")?.classList.add("hidden");
    });
    await page.waitForSelector("#currSwitch .curr-btn");
  }
  await page.locator("#openPickerBtn").click();
  await page.waitForSelector("#setCurrEditBtn", { timeout: 10000 });
  await page.locator("#setCurrEditBtn").click();
  await page.waitForSelector("#currEditPanel", { timeout: 5000 });
}

async function runViewport(browser, { width, height, label, screenshotEdit }) {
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
  if (before.overflow) errors.push(`${label}: horizontal overflow on load (${before.scrollW}>${before.innerW})`);
  if (!before.active) errors.push(`${label}: no active currency pill`);

  const widths = [];
  const avatarXs = [];
  const prices = [];
  const codes = before.btns.map((b) => b.curr);

  for (const code of codes) {
    await tapCurrency(page, code);
    const m = await measureSwitcher(page);
    widths.push(m.switch?.w);
    avatarXs.push(m.avatar?.x);
    prices.push(m.samplePrice);
    if (m.overflow) errors.push(`${label}: overflow after ${code}`);
    if (m.active?.curr !== code) errors.push(`${label}: active pill expected ${code}, got ${m.active?.curr}`);
    // Thumb should cover active button (within 2px)
    if (m.thumb && m.active) {
      if (!almostEqual(m.thumb.x, m.active.x, 2.5) || !almostEqual(m.thumb.w, m.active.w, 2.5)) {
        errors.push(
          `${label}: thumb misaligned for ${code} thumb=${JSON.stringify(m.thumb)} active=${JSON.stringify({ x: m.active.x, w: m.active.w })}`
        );
      }
    }
    // No overlap with avatar
    if (m.switch && m.avatar && m.switch.right > m.avatar.left - 1) {
      errors.push(`${label}: currency overlaps avatar after ${code}`);
    }
  }

  // Layout stability: switcher width + avatar x stay put while cycling same options
  for (let i = 1; i < widths.length; i++) {
    if (!almostEqual(widths[0], widths[i], 1)) {
      errors.push(`${label}: switcher width jitter ${widths[0]} → ${widths[i]}`);
    }
    if (!almostEqual(avatarXs[0], avatarXs[i], 1)) {
      errors.push(`${label}: avatar shift ${avatarXs[0]} → ${avatarXs[i]}`);
    }
  }

  // Prices should change when FX rates differ (USD vs EUR typically)
  const uniquePrices = new Set(prices.filter(Boolean));
  if (codes.length > 1 && uniquePrices.size < 2) {
    errors.push(`${label}: prices did not update across currencies (${[...uniquePrices].join(",")})`);
  }

  // Persist check
  const stored = await page.evaluate(() => localStorage.getItem("travis_curr_Arik"));
  if (stored !== codes[codes.length - 1]) {
    errors.push(`${label}: localStorage active currency mismatch (${stored})`);
  }

  // Edit options panel
  await openSettingsCurrencyEdit(page);
  const editBox = await page.evaluate(() => {
    const panel = document.getElementById("currEditPanel");
    const sheet = document.getElementById("sheetContent");
    if (!panel) return null;
    const r = panel.getBoundingClientRect();
    return {
      left: r.left,
      right: r.right,
      width: r.width,
      vw: window.innerWidth,
      clipsRight: r.right > window.innerWidth + 1,
      clipsLeft: r.left < -1,
      sheetW: sheet?.getBoundingClientRect().width,
    };
  });
  if (!editBox) errors.push(`${label}: edit panel missing`);
  else {
    if (editBox.clipsRight) errors.push(`${label}: edit panel clips right edge`);
    if (editBox.clipsLeft) errors.push(`${label}: edit panel clips left edge`);
  }

  // Max-3: try adding a 4th if only 3 selected — should toast / stay at 3
  const beforeOpts = await page.evaluate(() =>
    [...document.querySelectorAll("#currEditPanel .curr-edit-row.on")].map((r) => r.dataset.toggleCurr)
  );
  if (beforeOpts.length >= 3) {
    const off = page.locator('#currEditPanel .curr-edit-row:not(.on)').first();
    if (await off.count()) {
      await off.click();
      await page.waitForTimeout(350);
      const afterCount = await page.evaluate(
        () => document.querySelectorAll("#currEditPanel .curr-edit-row.on").length
      );
      if (afterCount > 3) errors.push(`${label}: max-3 cap failed (${afterCount})`);
      // Max-3 toast must stay fully on-screen (centered, wrapping).
      const toastBox = await page.evaluate(() => {
        const t = document.getElementById("toast");
        if (!t || !t.classList.contains("show")) return { missing: true };
        const r = t.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          width: r.width,
          vw: window.innerWidth,
          clipsLeft: r.left < -1,
          clipsRight: r.right > window.innerWidth + 1,
          text: t.textContent || "",
        };
      });
      if (toastBox.missing) errors.push(`${label}: max-3 toast not shown`);
      else {
        if (toastBox.clipsRight) errors.push(`${label}: toast clips right (${toastBox.right}>${toastBox.vw})`);
        if (toastBox.clipsLeft) errors.push(`${label}: toast clips left (${toastBox.left})`);
        if (toastBox.width > toastBox.vw - 24) {
          errors.push(`${label}: toast wider than viewport padding (${toastBox.width} vs ${toastBox.vw})`);
        }
      }
    }
  } else {
    // Add until 3
    while (
      (await page.evaluate(() => document.querySelectorAll("#currEditPanel .curr-edit-row.on").length)) < 3
    ) {
      const off = page.locator('#currEditPanel .curr-edit-row:not(.on)').first();
      if (!(await off.count())) break;
      await off.click();
      await page.waitForTimeout(250);
    }
  }

  if (screenshotEdit) {
    await page.screenshot({
      path: `${OUT}/currency-selector-mobile.png`,
      fullPage: false,
    });
  }

  // Done closes edit
  await page.locator("#setCurrEditBtn").click();
  await page.waitForTimeout(200);
  const stillOpen = await page.locator("#currEditPanel").count();
  if (stillOpen) errors.push(`${label}: Done did not close edit panel`);

  // ESC closes settings
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  // Long-press replace sheet (desktop / synthetic)
  await page.evaluate(() => {
    const btn = document.querySelector("#currSwitch .curr-btn");
    if (!btn) return;
    btn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10, pointerId: 1, button: 0 }));
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const btn = document.querySelector("#currSwitch .curr-btn");
    btn?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 10, clientY: 10, pointerId: 1, button: 0 }));
  });
  await page.waitForTimeout(200);
  const replaceOpen = await page.evaluate(() => {
    const bd = document.getElementById("currReplaceBackdrop");
    return bd && !bd.classList.contains("hidden");
  });
  if (!replaceOpen) {
    // contextmenu fallback
    await page.locator("#currSwitch .curr-btn").first().click({ button: "right" });
    await page.waitForTimeout(200);
  }
  const replaceVisible = await page.evaluate(() => {
    const bd = document.getElementById("currReplaceBackdrop");
    if (!bd || bd.classList.contains("hidden")) return null;
    const sheet = document.getElementById("currReplaceSheet");
    const r = sheet.getBoundingClientRect();
    return { left: r.left, right: r.right, vw: window.innerWidth, clips: r.right > window.innerWidth + 2 };
  });
  if (!replaceVisible) errors.push(`${label}: replace sheet did not open`);
  else if (replaceVisible.clips) errors.push(`${label}: replace sheet clips viewport`);

  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  const replaceClosed = await page.evaluate(() =>
    document.getElementById("currReplaceBackdrop")?.classList.contains("hidden")
  );
  if (!replaceClosed) errors.push(`${label}: ESC did not close replace sheet`);

  await page.close();
  return { label, errors, widths, prices, before };
}

const browser = await chromium.launch({ headless: true });
const results = [];
results.push(
  await runViewport(browser, { width: 390, height: 844, label: "mobile", screenshotEdit: true })
);
results.push(
  await runViewport(browser, { width: 1440, height: 900, label: "desktop", screenshotEdit: false })
);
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
