/**
 * Verify mobile pinned dock + header touch targets on /plan.
 * Checks ≥44×44 hit coverage, zero dead gaps between dock slots,
 * no overlapping z-index blockers, and mid-scroll tap registration.
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.PLAN_URL || process.env.BASE_URL || "http://127.0.0.1:3000";
const PLAN = BASE.replace(/\/$/, "").includes("/plan")
  ? `${BASE.replace(/\/$/, "")}/`
  : `${BASE.replace(/\/$/, "")}/plan/`;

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

async function boot(page) {
  await page.goto(`${PLAN}?profile=Arik&tab=explore&explore=flights`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.evaluate(() => {
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", "light");
    } catch {}
  });
  await page.waitForTimeout(500);
  // Ensure Explore so content is scrollable
  await page.locator('.bottom-nav [data-nav="explore"]').click({ force: true });
  await page.waitForTimeout(300);
}

function auditScript() {
  return (() => {
    const MIN = 44;
    const results = {
      dock: null,
      dockSlots: [],
      deadGaps: [],
      header: [],
      blockers: [],
      styles: {},
    };

    const owns = (el, node) => !!(node && el && (el === node || el.contains(node)));

    /** Sample a ≥min×min plate centered on the control; count hits that belong to it. */
    function hitCoverage(el, min = MIN) {
      const r = el.getBoundingClientRect();
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      const half = min / 2;
      let hits = 0;
      let total = 0;
      const step = 4;
      for (let dx = -half + 2; dx < half; dx += step) {
        for (let dy = -half + 2; dy < half; dy += step) {
          total += 1;
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
          const top = document.elementFromPoint(x, y);
          if (owns(el, top)) hits += 1;
        }
      }
      return {
        box: { w: r.width, h: r.height, x: r.x, y: r.y },
        hits,
        total,
        ratio: total ? hits / total : 0,
      };
    }

    const dock = document.querySelector(".bottom-nav");
    if (!dock) return { error: "no dock" };
    const dockCs = getComputedStyle(dock);
    results.dock = {
      box: (() => {
        const r = dock.getBoundingClientRect();
        return { w: r.width, h: r.height, x: r.x, y: r.y, bottom: r.bottom };
      })(),
      z: dockCs.zIndex,
      pe: dockCs.pointerEvents,
      touchAction: dockCs.touchAction,
      gap: dockCs.gap,
      padding: `${dockCs.paddingTop} ${dockCs.paddingRight} ${dockCs.paddingBottom} ${dockCs.paddingLeft}`,
      bottomCss: dockCs.bottom,
    };
    results.styles.dockTapThrough = [...dock.querySelectorAll(".bnav-btn")].every(
      (b) => b.dataset.tapThroughBound === "1"
    );

    const slots = [...dock.querySelectorAll(".bnav-btn")];
    for (const btn of slots) {
      const r = btn.getBoundingClientRect();
      const cov = hitCoverage(btn, MIN);
      const label =
        btn.getAttribute("aria-label") ||
        btn.querySelector(".bnav-label")?.textContent?.trim() ||
        btn.dataset.nav ||
        "travis";
      const svgPe = [...btn.querySelectorAll("svg, img, .bnav-label, .travis-dock")].map((n) =>
        getComputedStyle(n).pointerEvents
      );
      results.dockSlots.push({
        label,
        box: { w: r.width, h: r.height },
        minOk: r.width + 0.5 >= 48 && r.height + 0.5 >= 48,
        hitOk: cov.ratio >= 0.85,
        cov,
        svgPe,
        touchAction: getComputedStyle(btn).touchAction,
      });
    }

    // Dead gaps: midpoint between adjacent slot centers at dock mid-Y must hit a bnav-btn.
    for (let i = 0; i < slots.length - 1; i++) {
      const a = slots[i].getBoundingClientRect();
      const b = slots[i + 1].getBoundingClientRect();
      const x = (a.right + b.left) / 2;
      const y = (Math.min(a.bottom, b.bottom) + Math.max(a.top, b.top)) / 2;
      const top = document.elementFromPoint(x, y);
      const hitBtn = top?.closest?.(".bnav-btn");
      const dead = !hitBtn || !dock.contains(hitBtn);
      results.deadGaps.push({
        between: [i, i + 1],
        x,
        y,
        dead,
        hit: top?.className || top?.tagName || null,
      });
    }

    // Header controls
    const headerCtrls = [
      ["brand", document.getElementById("brandHomeBtn")],
      // Prefer the mobile header pill; the desk-rail trigger is display:none on phones.
      ["trip", document.getElementById("tripSwPill") || document.querySelector(".header [data-trip-sw-trigger]")],
      ["currency", document.getElementById("currSwitch")],
      ["bell", document.getElementById("notiBellBtn")],
    ];
    for (const [name, el] of headerCtrls) {
      if (!el) {
        results.header.push({ name, missing: true });
        continue;
      }
      const r = el.getBoundingClientRect();
      const cov = hitCoverage(el, MIN);
      results.header.push({
        name,
        box: { w: r.width, h: r.height },
        boxOk: r.width + 0.5 >= MIN && r.height + 0.5 >= MIN,
        hitOk: cov.ratio >= 0.75,
        cov,
        tapThrough: el.dataset.tapThroughBound === "1",
        touchAction: getComputedStyle(el).touchAction,
      });
    }

    // Blockers: anything above the dock mid that isn't the dock / toast / nudge
    const dr = dock.getBoundingClientRect();
    const samples = [
      [dr.left + 8, dr.top + dr.height / 2],
      [dr.left + dr.width / 2, dr.top + dr.height / 2],
      [dr.right - 8, dr.top + dr.height / 2],
    ];
    for (const [x, y] of samples) {
      const top = document.elementFromPoint(x, y);
      const ok =
        top &&
        (dock === top ||
          dock.contains(top) ||
          top.closest?.(".toast, .signin-nudge, .travis-sheet, .sheet-backdrop, .picker-overlay"));
      if (!ok) {
        results.blockers.push({
          x,
          y,
          hit: top?.className || top?.tagName || null,
          z: top ? getComputedStyle(top).zIndex : null,
        });
      }
    }

    return results;
  })();
}

async function runViewport(browser, { width, height, label }) {
  console.log(`\n======== ${label} ${width}x${height} ========`);
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await boot(page);

  const audit = await page.evaluate(auditScript);
  writeFileSync(join(OUT, `touch-targets-${width}.json`), JSON.stringify(audit, null, 2));

  if (audit.error) {
    fail(`${label}: ${audit.error}`);
    await ctx.close();
    return;
  }

  if (!audit.styles.dockTapThrough) fail(`${label}: dock buttons missing tap-through-scroll binding`);
  else ok(`${label}: dock tap-through-scroll bound`);

  if (audit.dock?.pe !== "auto" && audit.dock?.pe !== "auto") {
    /* pointer-events auto is fine */
  }
  if (Number(audit.dock?.z) < 100) fail(`${label}: dock z-index too low (${audit.dock?.z})`);
  else ok(`${label}: dock z-index ${audit.dock?.z}`);

  for (const slot of audit.dockSlots) {
    if (!slot.minOk) fail(`${label}: dock "${slot.label}" box ${slot.box.w.toFixed(1)}×${slot.box.h.toFixed(1)} < 48×48`);
    else ok(`${label}: dock "${slot.label}" box ${slot.box.w.toFixed(1)}×${slot.box.h.toFixed(1)}`);
    if (!slot.hitOk) fail(`${label}: dock "${slot.label}" hit coverage ${(slot.cov.ratio * 100).toFixed(0)}%`);
    const badPe = (slot.svgPe || []).some((p) => p && p !== "none");
    if (badPe) fail(`${label}: dock "${slot.label}" inner icon/label missing pointer-events:none`);
  }

  for (const g of audit.deadGaps) {
    if (g.dead) fail(`${label}: dead gap between slots ${g.between.join("-")} at (${g.x.toFixed(0)},${g.y.toFixed(0)}) hit=${g.hit}`);
  }
  if (audit.deadGaps.every((g) => !g.dead)) ok(`${label}: zero dead gaps between dock slots`);

  if (audit.blockers.length) {
    for (const b of audit.blockers) fail(`${label}: dock blocked at (${b.x},${b.y}) by ${b.hit} z=${b.z}`);
  } else ok(`${label}: no overlapping blockers on dock`);

  for (const h of audit.header) {
    if (h.missing) {
      fail(`${label}: header ${h.name} missing`);
      continue;
    }
    // Currency / trip may use hit plates; accept either box≥44 or strong hit coverage.
    if (!h.boxOk && !h.hitOk) {
      fail(
        `${label}: header ${h.name} undersized ${h.box.w.toFixed(1)}×${h.box.h.toFixed(1)} and weak hit ${(h.cov.ratio * 100).toFixed(0)}%`
      );
    } else {
      ok(
        `${label}: header ${h.name} box ${h.box.w.toFixed(1)}×${h.box.h.toFixed(1)} hit ${(h.cov.ratio * 100).toFixed(0)}%`
      );
    }
  }

  // Mid-scroll tap: scroll content, then dispatch touchend on Plan while "scrolling".
  await page.evaluate(() => {
    window.scrollTo(0, 600);
  });
  await page.waitForTimeout(50);
  const midScrollNav = await page.evaluate(() => {
    const btn = document.querySelector('.bottom-nav [data-nav="plan"]');
    if (!btn) return { ok: false, reason: "no plan btn" };
    const r = btn.getBoundingClientRect();
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    // Simulate a quick tap during scroll (touchstart → touchend, no move).
    const start = new TouchEvent("touchstart", {
      bubbles: true,
      cancelable: true,
      touches: [new Touch({ identifier: 1, target: btn, clientX: cx, clientY: cy })],
      targetTouches: [new Touch({ identifier: 1, target: btn, clientX: cx, clientY: cy })],
      changedTouches: [new Touch({ identifier: 1, target: btn, clientX: cx, clientY: cy })],
    });
    btn.dispatchEvent(start);
    const end = new TouchEvent("touchend", {
      bubbles: true,
      cancelable: true,
      touches: [],
      targetTouches: [],
      changedTouches: [new Touch({ identifier: 1, target: btn, clientX: cx, clientY: cy })],
    });
    btn.dispatchEvent(end);
    return {
      ok: document.getElementById("planChrome")?.getAttribute("data-primary-nav") === "plan"
        || !document.getElementById("view-plan")?.classList.contains("hidden"),
      nav: document.getElementById("planChrome")?.getAttribute("data-primary-nav"),
      planVisible: !document.getElementById("view-plan")?.classList.contains("hidden"),
    };
  });
  if (!midScrollNav.ok) fail(`${label}: mid-scroll tap did not switch to Plan (nav=${midScrollNav.nav})`);
  else ok(`${label}: mid-scroll tap registered → Plan`);

  // Switch back via Votes with another synthetic tap
  await page.evaluate(() => {
    const btn = document.querySelector('.bottom-nav [data-nav="results"]');
    const r = btn.getBoundingClientRect();
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    const touch = (type, touches) =>
      btn.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [new Touch({ identifier: 2, target: btn, clientX: cx, clientY: cy })],
        })
      );
    const t = new Touch({ identifier: 2, target: btn, clientX: cx, clientY: cy });
    touch("touchstart", [t]);
    touch("touchend", []);
    return !document.getElementById("view-results")?.classList.contains("hidden");
  });

  await page.screenshot({ path: join(OUT, `touch-targets-${width}.png`), fullPage: false });
  await ctx.close();
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
  headless: true,
  args: ["--no-sandbox"],
});

try {
  for (const vp of [
    { width: 375, height: 812, label: "iPhone-375" },
    { width: 390, height: 844, label: "iPhone-390" },
  ]) {
    await runViewport(browser, vp);
  }
} finally {
  await browser.close();
}

console.log(`\n${"=".repeat(48)}`);
console.log(`Notes: ${notes.length}  Failures: ${failures.length}`);
if (failures.length) {
  console.error(failures.map((f) => ` - ${f}`).join("\n"));
  process.exit(1);
}
console.log("All mobile touch-target checks passed.");
