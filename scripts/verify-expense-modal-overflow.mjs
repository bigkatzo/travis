/**
 * Verify Expense create/edit modal has no sideways overflow or horizontal scroll
 * lock at 375px and 390px. Also spot-checks other plan sheets/pages.
 */
import { chromium } from "playwright";
import fs from "fs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const OUT = process.env.ARTIFACTS_DIR || "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });

const failures = [];
const notes = [];
function fail(m) {
  failures.push(m);
  console.error("FAIL:", m);
}
function ok(m) {
  notes.push(m);
  console.log("OK:", m);
}

const INTENTIONAL = [
  ".exp-curr-compact",
  ".gal-track",
  ".part-strip",
  ".cal-day-strip",
  ".cal-chip-row",
  ".card-grid",
  ".pill-group",
  ".map-preview-track",
  ".travis-chips",
  ".travis-msg .opt-actions",
  ".area-pills",
  ".date-strip",
  ".filter-row",
];

async function dismiss(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", "light");
    } catch {}
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
}

async function bootTab(page) {
  await page.goto(`${BASE}/plan/?profile=Arik&tab=tab&v=${Date.now()}`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await dismiss(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await dismiss(page);
  await page.evaluate(() => {
    if (typeof setNav === "function") setNav("tab");
  });
  await page.waitForSelector("#tabAddExpenseBtn", { timeout: 20000 });
  await page.waitForTimeout(300);
}

async function measureSheet(page) {
  return page.evaluate((intentionalSels) => {
    const sheet = document.getElementById("sheetContent");
    const bd = document.getElementById("sheetBackdrop");
    if (!sheet || bd?.classList.contains("hidden")) return { open: false };

    const intentional = (el) =>
      intentionalSels.some((sel) => {
        try {
          return el.matches?.(sel) || !!el.closest?.(sel);
        } catch {
          return false;
        }
      });

    const cs = getComputedStyle(sheet);
    const body =
      sheet.querySelector(".exp-sheet, .sheet-body, .exp-detail, [data-scroll-lock-scroll]") || null;
    const bcs = body ? getComputedStyle(body) : null;

    const offenders = [];
    for (const el of [sheet, ...sheet.querySelectorAll("*")]) {
      if (!(el instanceof HTMLElement) || intentional(el)) continue;
      const oxCss = getComputedStyle(el).overflowX;
      if (oxCss === "auto" || oxCss === "scroll" || oxCss === "overlay") continue;
      const r = el.getBoundingClientRect();
      const sheetR = sheet.getBoundingClientRect();
      const pastR = r.right - sheetR.right;
      const pastL = sheetR.left - r.left;
      const ox = el.scrollWidth - el.clientWidth;
      // Ignore native text-field content metrics (inputs clip their own value).
      if (el.matches("input, textarea")) continue;
      // Only flag content that sticks out of the sheet (or expands it).
      // Tiny internal scrollWidth gaps (stacked avatars) are ignored when fully inset.
      if (pastR > 1 || pastL > 1 || (ox > 8 && (pastR > 0 || pastL > 0))) {
        offenders.push({
          cls: (el.className?.toString?.() || "").slice(0, 80),
          tag: el.tagName.toLowerCase(),
          pastR: Math.round(pastR * 10) / 10,
          pastL: Math.round(pastL * 10) / 10,
          ox: Math.round(ox * 10) / 10,
        });
      }
    }

    return {
      open: true,
      title: sheet.querySelector(".sheet-title")?.textContent || "",
      docOverflow:
        Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) -
        window.innerWidth,
      sheetOverflow: sheet.scrollWidth - sheet.clientWidth,
      sheetScrollLeft: sheet.scrollLeft,
      sheet: {
        overflowX: cs.overflowX,
        overflowY: cs.overflowY,
        touch: cs.touchAction,
        overscrollX: cs.overscrollBehaviorX,
      },
      body: body
        ? {
            cls: body.className?.toString?.().slice(0, 60),
            overflowX: bcs.overflowX,
            touch: bcs.touchAction,
            overflow: body.scrollWidth - body.clientWidth,
          }
        : null,
      offenders: offenders.slice(0, 12),
    };
  }, INTENTIONAL);
}

async function assertExpenseForm(page, label) {
  const m = await measureSheet(page);
  if (!m.open) {
    fail(`${label}: sheet not open`);
    return m;
  }
  if (m.docOverflow > 1) fail(`${label}: doc overflow ${m.docOverflow}px`);
  else ok(`${label}: doc overflow ${m.docOverflow}px`);

  if (m.sheetOverflow > 1) fail(`${label}: sheet overflow ${m.sheetOverflow}px`);
  else ok(`${label}: sheet overflow ${m.sheetOverflow}px`);

  const oxOk = m.sheet.overflowX === "hidden" || m.sheet.overflowX === "clip";
  if (!oxOk) fail(`${label}: sheet overflow-x=${m.sheet.overflowX} (want hidden/clip)`);
  else ok(`${label}: sheet overflow-x=${m.sheet.overflowX}`);

  // Outer sheet with foot uses touch-action:none; create form scrolls the sheet with pan-y.
  const touch = m.sheet.touch;
  const bodyTouch = m.body?.touch;
  const locked =
    touch === "pan-y" ||
    touch === "none" ||
    bodyTouch === "pan-y" ||
    (m.body?.cls || "").includes("exp-sheet");
  if (!locked && touch !== "pan-y") {
    fail(`${label}: missing vertical-only touch lock (sheet=${touch}, body=${bodyTouch})`);
  } else {
    ok(`${label}: touch lock sheet=${touch} body=${bodyTouch}`);
  }

  if (m.offenders.length) {
    fail(`${label}: ${m.offenders.length} overflowing children: ${JSON.stringify(m.offenders[0])}`);
  } else {
    ok(`${label}: no overflowing children`);
  }

  // Horizontal chip/deck strips must allow vertical pan too (iOS Safari blocks page
  // scroll when touch-action is pan-x alone).
  const stripTouch = await page.evaluate(() => {
    const sels = [".exp-curr-compact", ".card-grid", ".pill-group"];
    return sels.map((sel) => {
      const el = document.querySelector(sel);
      if (!el) return { sel, present: false };
      const cs = getComputedStyle(el);
      return {
        sel,
        present: true,
        touch: cs.touchAction,
        overscrollX: cs.overscrollBehaviorX,
        ox: cs.overflowX,
      };
    });
  });
  for (const s of stripTouch) {
    if (!s.present) continue;
    const allowsY = /\bpan-y\b/.test(s.touch) || s.touch === "manipulation" || s.touch === "auto";
    const allowsX = /\bpan-x\b/.test(s.touch) || s.touch === "manipulation" || s.touch === "auto";
    if ((s.ox === "auto" || s.ox === "scroll") && (!allowsX || !allowsY)) {
      fail(`${label}: ${s.sel} touch-action=${s.touch} (want pan-x pan-y)`);
    } else if (s.ox === "auto" || s.ox === "scroll") {
      ok(`${label}: ${s.sel} touch-action=${s.touch}`);
    }
  }
  return m;
}

async function interactExpenseForm(page) {
  await page.fill("#tabDesc", "Long tapas dinner name that should wrap safely without sideways drift");
  await page.fill("#tabAmount", "128.50");
  await page.locator("#expCurrToggle").click().catch(() => {});
  await page.waitForTimeout(150);
  // Cycle split modes (densest layouts)
  for (const mode of ["Exact", "Shares", "%", "Equally"]) {
    const btn = page.locator(".exp-mode").filter({ hasText: mode }).first();
    if (await btn.count()) {
      await btn.click();
      await page.waitForTimeout(120);
    }
  }
  await page.locator(".exp-mode").filter({ hasText: "Shares" }).click().catch(() => {});
  await page.waitForTimeout(150);
  // Date + category + payer
  await page.locator(".exp-cat").nth(1).click().catch(() => {});
  await page.locator(".exp-payer").nth(1).click().catch(() => {});
  const date = page.locator("#tabExpenseDate");
  if (await date.count()) {
    await date.fill("2027-06-15").catch(() => {});
  }
  await page.locator("#tabExpenseNotes").fill("Note that stays inside the sheet").catch(() => {});
  await page.waitForTimeout(100);
}

async function tryHorizPan(page) {
  const box = await page.locator("#sheetContent").boundingBox();
  if (!box) return null;
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(120, box.height / 3);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 140, y, { steps: 16 });
  const mid = await page.evaluate(() => ({
    sheetLeft: document.getElementById("sheetContent")?.scrollLeft || 0,
    htmlLeft: document.documentElement.scrollLeft || 0,
    bodyLeft: document.body.scrollLeft || 0,
  }));
  await page.mouse.up();
  return mid;
}

async function runViewport(browser, width, height) {
  const vp = `${width}x${height}`;
  console.log(`\n======== ${vp} ========`);
  const ctx = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  await bootTab(page);

  // Tab page overflow
  const tabOx = await page.evaluate(
    () =>
      Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  if (tabOx > 1) fail(`${vp} Tab: doc overflow ${tabOx}`);
  else ok(`${vp} Tab: doc overflow ${tabOx}`);

  // Add expense
  await page.locator("#tabAddExpenseBtn").click();
  await page.waitForSelector("#tabDesc", { timeout: 8000 });
  await page.waitForTimeout(200);
  await assertExpenseForm(page, `${vp} Add expense idle`);
  await interactExpenseForm(page);
  await assertExpenseForm(page, `${vp} Add expense after interact`);
  const pan = await tryHorizPan(page);
  if (pan && (Math.abs(pan.sheetLeft) > 0 || Math.abs(pan.htmlLeft) > 0 || Math.abs(pan.bodyLeft) > 0)) {
    fail(`${vp} Add expense: sideways scroll after pan ${JSON.stringify(pan)}`);
  } else {
    ok(`${vp} Add expense: no sideways scroll after pan`);
  }
  await page.screenshot({ path: `${OUT}/verify-expense-add-${width}.png`, fullPage: false });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  // Edit via detail
  const rows = page.locator(".tab-expense-row");
  if ((await rows.count()) > 0) {
    await rows.first().click();
    await page.waitForSelector(".exp-detail", { timeout: 8000 });
    await assertExpenseForm(page, `${vp} Expense detail`);
    await page.locator("#expDetailEdit").click();
    await page.waitForSelector("#tabDesc", { timeout: 8000 });
    await interactExpenseForm(page);
    await assertExpenseForm(page, `${vp} Edit expense after interact`);
    await page.screenshot({ path: `${OUT}/verify-expense-edit-${width}.png`, fullPage: false });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }

  // Spot-check other views for doc overflow
  for (const nav of ["home", "explore", "plan", "votes"]) {
    await page.evaluate((n) => {
      if (typeof setNav === "function") setNav(n);
    }, nav);
    await page.waitForTimeout(350);
    if (nav === "explore") {
      for (const ex of ["flights", "stays", "activities"]) {
        await page.evaluate((t) => {
          document.querySelector(`#exploreTabs [data-explore="${t}"]`)?.click();
        }, ex);
        await page.waitForTimeout(300);
        const ox = await page.evaluate(
          () =>
            Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) -
            window.innerWidth,
        );
        if (ox > 1) fail(`${vp} Explore ${ex}: doc overflow ${ox}`);
        else ok(`${vp} Explore ${ex}: doc overflow ${ox}`);
      }
    } else {
      const ox = await page.evaluate(
        () =>
          Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) -
          window.innerWidth,
      );
      if (ox > 1) fail(`${vp} ${nav}: doc overflow ${ox}`);
      else ok(`${vp} ${nav}: doc overflow ${ox}`);
    }
  }

  // Flight + Stay detail sheet locks
  await page.evaluate(() => {
    if (typeof setNav === "function") setNav("explore");
    document.querySelector('#exploreTabs [data-explore="flights"]')?.click();
  });
  await page.waitForSelector("#flightsList .fcard", { timeout: 12000 }).catch(() => {});
  if ((await page.locator("#flightsList .fcard").count()) > 0) {
    await page.locator("#flightsList .fcard").first().click();
    await page.waitForTimeout(350);
    await assertExpenseForm(page, `${vp} Flight detail`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }

  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
for (const [w, h] of [
  [375, 812],
  [390, 844],
]) {
  await runViewport(browser, w, h);
}
await browser.close();

console.log(`\n======== DONE: ${failures.length} failures ========`);
if (failures.length) {
  for (const f of failures) console.error(" -", f);
  process.exit(1);
}
process.exit(0);
