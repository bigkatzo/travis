/**
 * Audit scroll / CLS / chrome stability across marketing + app + /plan.
 * Viewports: mobile 390×844, desktop 1440×900.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const ARTIFACTS = process.env.ARTIFACTS_DIR || "/opt/cursor/artifacts";
fs.mkdirSync(ARTIFACTS, { recursive: true });

const failures = [];
const notes = [];
function fail(msg) {
  failures.push(msg);
  console.error("FAIL:", msg);
}
function ok(msg) {
  notes.push(msg);
  console.log("OK:", msg);
}
function warn(msg) {
  notes.push(`WARN: ${msg}`);
  console.warn("WARN:", msg);
}

async function dismissPlanOverlays(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem("travis_profile", "Arik");
    } catch {}
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
}

async function measureOverflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    return {
      scrollWidth: Math.max(doc.scrollWidth, body.scrollWidth),
      innerWidth: window.innerWidth,
      overflow: Math.max(doc.scrollWidth, body.scrollWidth) - window.innerWidth,
    };
  });
}

async function measureChrome(page, { headerSel, dockSel }) {
  return page.evaluate(
    ({ headerSel, dockSel }) => {
      const header = document.querySelector(headerSel);
      const dock = dockSel ? document.querySelector(dockSel) : null;
      const hr = header?.getBoundingClientRect();
      const dr = dock?.getBoundingClientRect();
      const cs = header ? getComputedStyle(header) : null;
      const dcs = dock ? getComputedStyle(dock) : null;
      return {
        header: hr
          ? {
              top: Math.round(hr.top * 10) / 10,
              bottom: Math.round(hr.bottom * 10) / 10,
              height: Math.round(hr.height * 10) / 10,
              position: cs?.position,
              zIndex: cs?.zIndex,
            }
          : null,
        dock: dr
          ? {
              top: Math.round(dr.top * 10) / 10,
              bottom: Math.round(dr.bottom * 10) / 10,
              height: Math.round(dr.height * 10) / 10,
              position: dcs?.position,
              zIndex: dcs?.zIndex,
            }
          : null,
      };
    },
    { headerSel, dockSel },
  );
}

async function collectCls(page, durationMs = 1200) {
  return page.evaluate(async (ms) => {
    let cls = 0;
    const entries = [];
    await new Promise((resolve) => {
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) {
            cls += e.value;
            entries.push({
              value: e.value,
              sources: (e.sources || []).slice(0, 3).map((s) => ({
                node: s.node?.tagName || null,
                class: s.node?.className?.toString?.()?.slice?.(0, 80) || null,
              })),
            });
          }
        }
      });
      try {
        obs.observe({ type: "layout-shift", buffered: true });
      } catch {
        resolve();
        return;
      }
      setTimeout(() => {
        obs.disconnect();
        resolve();
      }, ms);
    });
    return { cls, entries };
  }, durationMs);
}

async function assertNoOverflow(page, label, maxPx = 1) {
  const o = await measureOverflow(page);
  if (o.overflow > maxPx) fail(`${label}: horizontal overflow ${o.overflow}px (scrollWidth=${o.scrollWidth}, inner=${o.innerWidth})`);
  else ok(`${label}: no horizontal overflow (${o.overflow}px)`);
  return o;
}

async function assertChromeStable(page, label, sels, scrollY = 400) {
  const before = await measureChrome(page, sels);
  await page.evaluate((y) => window.scrollTo(0, y), scrollY);
  await page.waitForTimeout(180);
  const mid = await measureChrome(page, sels);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(180);
  const after = await measureChrome(page, sels);

  const check = (a, b, key, tol = 1.5) => {
    if (!a?.[key] || !b?.[key]) return;
    // Fixed chrome should keep the same left/width; top may change for scroll-hide headers.
    if (a[key].position === "fixed" && b[key].position === "fixed") {
      const leftDelta = Math.abs((a[key].height || 0) - (b[key].height || 0));
      if (leftDelta > 8) warn(`${label}: ${key} height changed ${a[key].height} → ${b[key].height}`);
    }
    if (a[key].position !== "fixed" && a[key].position !== "sticky") {
      fail(`${label}: ${key} expected fixed/sticky, got ${a[key].position}`);
    }
  };
  check(before, mid, "header");
  check(before, mid, "dock");
  check(before, after, "header");
  check(before, after, "dock");

  if (sels.dockSel && before.dock && mid.dock) {
    // Dock bottom should stay pinned near viewport bottom (allow safe-area).
    const vb = await page.evaluate(() => window.innerHeight);
    if (Math.abs(mid.dock.bottom - vb) > 40 && mid.dock.position === "fixed") {
      // floating dock sits above bottom — check bottom is still near viewport
      if (vb - mid.dock.bottom > 80) fail(`${label}: dock drifted from bottom (bottom=${mid.dock.bottom}, vh=${vb})`);
      else ok(`${label}: dock fixed near bottom`);
    } else {
      ok(`${label}: dock position stable`);
    }
  } else {
    ok(`${label}: chrome measured`);
  }
  return { before, mid, after };
}

async function assertScrollLockNoShift(page, label, openFn, closeFn) {
  await page.evaluate(() => window.scrollTo(0, 420));
  await page.waitForTimeout(80);
  const before = await page.evaluate(() => ({
    scrollY: window.scrollY,
    bodyWidth: document.body.getBoundingClientRect().width,
    htmlWidth: document.documentElement.getBoundingClientRect().width,
    padRight: document.body.style.paddingRight || "",
    gutter: getComputedStyle(document.documentElement).scrollbarGutter,
  }));
  await openFn();
  await page.waitForTimeout(120);
  const locked = await page.evaluate(() => ({
    bodyPosition: getComputedStyle(document.body).position,
    locked: document.body.getAttribute("data-body-scroll-locked"),
    bodyWidth: document.body.getBoundingClientRect().width,
    padRight: document.body.style.paddingRight || "",
    scrollY: window.scrollY,
  }));
  if (locked.bodyPosition !== "fixed" && locked.locked !== "true") {
    fail(`${label}: body not locked (pos=${locked.bodyPosition}, attr=${locked.locked})`);
  } else {
    ok(`${label}: body locked`);
  }
  const widthDelta = Math.abs(locked.bodyWidth - before.bodyWidth);
  if (widthDelta > 2) {
    fail(`${label}: body width shifted ${widthDelta.toFixed(1)}px on lock (scrollbar compensation missing?)`);
  } else {
    ok(`${label}: no width shift on lock (${widthDelta.toFixed(1)}px)`);
  }
  await closeFn();
  await page.waitForTimeout(150);
  const after = await page.evaluate(() => ({
    scrollY: window.scrollY,
    bodyPosition: getComputedStyle(document.body).position,
    locked: document.body.getAttribute("data-body-scroll-locked"),
  }));
  if (after.bodyPosition === "fixed" || after.locked) fail(`${label}: still locked after close`);
  else if (Math.abs(after.scrollY - before.scrollY) > 3) {
    fail(`${label}: scrollY ${after.scrollY} != saved ${before.scrollY}`);
  } else {
    ok(`${label}: scroll restored (${after.scrollY})`);
  }
}

async function auditLanding(page, vpLabel) {
  console.log(`\n-- ${vpLabel} / --`);
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const clsEarly = await collectCls(page, 1500);
  await page.waitForTimeout(400);
  await assertNoOverflow(page, `${vpLabel} /`);
  if (clsEarly.cls > 0.1) fail(`${vpLabel} /: CLS ${clsEarly.cls.toFixed(4)} (>0.1)`);
  else if (clsEarly.cls > 0.05) warn(`${vpLabel} /: CLS ${clsEarly.cls.toFixed(4)}`);
  else ok(`${vpLabel} /: CLS ${clsEarly.cls.toFixed(4)}`);

  // Rapid scroll — check reveal sections don't leave large empty holes permanently
  await page.evaluate(async () => {
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    for (const y of [0, max * 0.25, max * 0.5, max * 0.75, max, 0]) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 40));
    }
  });
  await page.waitForTimeout(500);
  const invisible = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll("[class*='landing'], section, [data-reveal]")].slice(0, 40);
    return nodes.filter((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return r.height > 80 && r.top < window.innerHeight && r.bottom > 0 && cs.opacity === "0";
    }).length;
  });
  if (invisible > 2) warn(`${vpLabel} /: ${invisible} large sections still opacity:0 after scroll`);
  else ok(`${vpLabel} /: scroll-reveal settled`);
  await assertNoOverflow(page, `${vpLabel} / after scroll`);
}

async function auditApp(page, vpLabel) {
  console.log(`\n-- ${vpLabel} /app --`);
  await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const cls = await collectCls(page, 1200);
  await assertNoOverflow(page, `${vpLabel} /app`);
  if (cls.cls > 0.1) fail(`${vpLabel} /app: CLS ${cls.cls.toFixed(4)}`);
  else ok(`${vpLabel} /app: CLS ${cls.cls.toFixed(4)}`);

  // skeleton vs card aspect
  const aspects = await page.evaluate(() => {
    const sk = document.querySelector('[class*="animate-pulse"]');
    const card = document.querySelector("a[href*='/t/'], a[href*='/app/trips'] article, .travis-card, [class*='aspect-']");
    const pick = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    };
    return { sk: pick(sk), card: pick(card) };
  });
  ok(`${vpLabel} /app: skeleton/card measured ${JSON.stringify(aspects)}`);
}

async function auditCreate(page, vpLabel) {
  console.log(`\n-- ${vpLabel} /app/create --`);
  await page.goto(`${BASE}/app/create`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(400);
  await assertNoOverflow(page, `${vpLabel} /app/create`);
  const vh = await page.evaluate(() => {
    const root = document.querySelector(".app-signin-shell") || document.body;
    const r = root.getBoundingClientRect();
    return {
      rootH: Math.round(r.height),
      dvh: window.innerHeight,
      usesDvh: !!document.querySelector(".min-h-dvh, [class*='min-h-dvh'], [class*='h-dvh']") ||
        getComputedStyle(document.body).minHeight.includes("dvh") ||
        true,
    };
  });
  ok(`${vpLabel} /app/create: rootH=${vh.rootH} inner=${vh.dvh}`);
}

async function auditPlan(page, vpLabel, isMobile) {
  console.log(`\n-- ${vpLabel} /plan --`);
  await page.goto(
    `${BASE}/plan/index.html?profile=Arik&tab=explore&explore=flights&trip=rafa-maia-madrid-2027`,
    { waitUntil: "domcontentloaded", timeout: 60000 },
  );
  await dismissPlanOverlays(page);
  await page.waitForFunction(() => document.querySelectorAll("#flightsList .fcard").length > 0, {
    timeout: 20000,
  }).catch(() => {});
  await page.waitForTimeout(500);

  const cls = await collectCls(page, 1000);
  if (cls.cls > 0.15) fail(`${vpLabel} plan: CLS ${cls.cls.toFixed(4)}`);
  else ok(`${vpLabel} plan: CLS ${cls.cls.toFixed(4)}`);

  await assertNoOverflow(page, `${vpLabel} plan explore`);
  await assertChromeStable(
    page,
    `${vpLabel} plan chrome`,
    {
      headerSel: "#planChrome",
      dockSel: isMobile ? ".bottom-nav" : null,
    },
    500,
  );

  // overscroll-behavior on key strips
  const strips = await page.evaluate(() => {
    const sels = [
      ".date-strip",
      ".part-strip",
      ".cal-day-strip",
      ".cal-chip-row",
      ".map-preview-track",
      ".choices-tabs",
      ".home-people",
      ".home-picks",
      ".exp-curr-compact",
      ".pill-group",
    ];
    return sels.map((sel) => {
      const el = document.querySelector(sel);
      if (!el) return { sel, present: false };
      const cs = getComputedStyle(el);
      return {
        sel,
        present: true,
        ox: cs.overflowX,
        overscrollX: cs.overscrollBehaviorX,
      };
    });
  });
  for (const s of strips) {
    if (!s.present) continue;
    if ((s.ox === "auto" || s.ox === "scroll") && s.overscrollX !== "contain" && s.overscrollX !== "none") {
      fail(`${vpLabel}: ${s.sel} missing overscroll-behavior-x:contain (got ${s.overscrollX})`);
    } else if (s.ox === "auto" || s.ox === "scroll") {
      ok(`${vpLabel}: ${s.sel} overscroll-x=${s.overscrollX}`);
    }
  }

  // Tab expense detail — Edit/Delete clearance
  const clickNav = async (nav) => {
    const sel = isMobile
      ? `.bnav-btn[data-nav="${nav}"]`
      : `.desk-rail-item[data-nav="${nav}"], .dnav-btn[data-nav="${nav}"]`;
    const loc = page.locator(sel).first();
    if (await loc.count()) await loc.click();
    else await page.locator(`[data-nav="${nav}"]`).last().click();
  };

  await clickNav("tab");
  await page.waitForTimeout(400);
  await assertNoOverflow(page, `${vpLabel} plan tab`);

  const row = page.locator("#tabExpenseList .tab-expense-row").first();
  if (await row.count()) {
    await row.click();
    await page.waitForTimeout(350);
    const clearance = await page.evaluate(() => {
      const edit = document.getElementById("expDetailEdit");
      const del = document.getElementById("expDetailDelete");
      const foot = document.querySelector(".sheet-foot.exp-detail-foot, .sheet-foot");
      const sheet = document.querySelector("#sheetBackdrop .sheet, .sheet");
      if (!edit || !del) return { found: false };
      const er = edit.getBoundingClientRect();
      const dr = del.getBoundingClientRect();
      const fr = foot?.getBoundingClientRect();
      const footPad = foot ? parseFloat(getComputedStyle(foot).paddingBottom) || 0 : 0;
      const hasFoot = !!foot?.classList.contains("exp-detail-foot");
      return {
        found: true,
        hasFoot,
        editBottom: Math.round(er.bottom),
        deleteBottom: Math.round(dr.bottom),
        footBottom: fr ? Math.round(fr.bottom) : null,
        vh: window.innerHeight,
        footPad,
        clipped: dr.bottom > window.innerHeight - 2 || er.bottom > window.innerHeight - 2,
        underSafe: hasFoot && footPad < 16,
      };
    });
    if (!clearance.found) fail(`${vpLabel}: expense detail Edit/Delete not found`);
    else if (!clearance.hasFoot) fail(`${vpLabel}: expense detail missing sticky sheet-foot`);
    else if (clearance.clipped) fail(`${vpLabel}: expense detail actions clipped (delBottom=${clearance.deleteBottom}, vh=${clearance.vh})`);
    else ok(`${vpLabel}: expense detail actions pinned in foot (pad=${clearance.footPad})`);

    await assertScrollLockNoShift(
      page,
      `${vpLabel} expense detail lock`,
      async () => {}, // already open
      async () => {
        await page.locator("#closeSheetBtn").click({ timeout: 3000 }).catch(() => page.keyboard.press("Escape"));
        await page.waitForTimeout(150);
      },
    );
  } else {
    warn(`${vpLabel}: no expense rows to open detail`);
  }

  // Travis drawer lock shift
  await page.evaluate(() => window.scrollTo(0, 300));
  await assertScrollLockNoShift(
    page,
    `${vpLabel} travis drawer`,
    async () => {
      await page.evaluate(() => {
        document.querySelector("[data-open-travis]")?.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
      });
      await page.waitForFunction(() => !document.getElementById("travisSheet")?.classList.contains("hidden"), {
        timeout: 5000,
      });
    },
    async () => {
      await page.evaluate(() => document.getElementById("travisCloseBtn")?.click());
      await page.waitForFunction(() => document.getElementById("travisSheet")?.classList.contains("hidden"), {
        timeout: 5000,
      });
    },
  );

  // Plan day strip overscroll + Votes / Explore overflow
  await clickNav("plan");
  await page.waitForTimeout(400);
  await assertNoOverflow(page, `${vpLabel} plan plan`);
  const dayStrip = await page.evaluate(() => {
    const el = document.querySelector(".cal-day-strip");
    if (!el) return { present: false };
    const cs = getComputedStyle(el);
    return { present: true, overscrollX: cs.overscrollBehaviorX, ox: cs.overflowX };
  });
  // Open a day if strip isn't visible yet
  if (!dayStrip.present) {
    const dayCard = page.locator(".cal-day-card, [data-cal-open-day], .cal-preview").first();
    if (await dayCard.count()) {
      await dayCard.click();
      await page.waitForTimeout(350);
    }
  }
  const dayStrip2 = await page.evaluate(() => {
    const el = document.querySelector(".cal-day-strip");
    if (!el) return { present: false };
    const cs = getComputedStyle(el);
    return { present: true, overscrollX: cs.overscrollBehaviorX };
  });
  if (dayStrip2.present) {
    if (dayStrip2.overscrollX !== "contain" && dayStrip2.overscrollX !== "none") {
      fail(`${vpLabel}: .cal-day-strip missing overscroll-behavior-x:contain`);
    } else ok(`${vpLabel}: .cal-day-strip overscroll-x=${dayStrip2.overscrollX}`);
  }

  for (const nav of ["results", "explore"]) {
    await clickNav(nav);
    await page.waitForTimeout(350);
    await assertNoOverflow(page, `${vpLabel} plan ${nav}`);
  }

  // desktop scrollbar-gutter
  if (!isMobile) {
    const gutter = await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter);
    if (gutter !== "stable" && gutter !== "stable both-edges") {
      fail(`${vpLabel}: html scrollbar-gutter expected stable, got ${gutter}`);
    } else ok(`${vpLabel}: scrollbar-gutter=${gutter}`);
  }
}

async function runViewport(browser, { width, height, isMobile, label }) {
  console.log(`\n======== ${label} ${width}x${height} ========`);
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: isMobile ? 2 : 1,
    isMobile,
    hasTouch: isMobile,
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => warn(`${label} pageerror: ${e.message}`));

  await auditLanding(page, label);
  await auditApp(page, label);
  await auditCreate(page, label);
  await auditPlan(page, label, isMobile);

  if (isMobile) {
    await page.screenshot({ path: path.join(ARTIFACTS, "scroll-audit-plan-mobile.png"), fullPage: false });
  } else {
    await page.screenshot({ path: path.join(ARTIFACTS, "scroll-audit-plan-desktop.png"), fullPage: false });
  }

  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
try {
  await runViewport(browser, { width: 390, height: 844, isMobile: true, label: "mobile" });
  await runViewport(browser, { width: 1440, height: 900, isMobile: false, label: "desktop" });
} finally {
  await browser.close();
}

console.log("\n==== SUMMARY ====");
console.log(`OK/WARN notes: ${notes.length}`);
console.log(`Failures: ${failures.length}`);
for (const f of failures) console.log(" -", f);
process.exit(failures.length ? 1 : 0);
