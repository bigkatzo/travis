/**
 * Verify mobile pinned dock + header touch targets at 375 and 390 CSS px.
 * Checks ≥44×44 hit boxes, zero dead gaps between dock slots, no z-index
 * blockers over the dock, and mid-scroll tap registration.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";
const MIN = 44;

const failures = [];
function fail(msg) {
  failures.push(msg);
  console.error("FAIL:", msg);
}
function ok(msg) {
  console.log("OK:", msg);
}

async function boot(page) {
  await page.goto(`${base}?profile=Arik&tab=explore&explore=flights`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.evaluate(() => {
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", "dark");
    } catch {}
  });
  await page.waitForTimeout(500);
}

async function auditViewport(browser, { width, height }) {
  const label = `${width}x${height}`;
  console.log(`\n======== ${label} ========`);
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
  });
  const page = await ctx.newPage();
  await boot(page);

  const audit = await page.evaluate((minSize) => {
    const issues = [];
    const notes = [];

    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: r.x,
        y: r.y,
        w: r.width,
        h: r.height,
        right: r.right,
        bottom: r.bottom,
        cx: r.x + r.width / 2,
        cy: r.y + r.height / 2,
      };
    };

    const dock = document.querySelector(".bottom-nav");
    const btns = [...document.querySelectorAll(".bottom-nav .bnav-btn")];
    if (!dock || btns.length !== 5) {
      issues.push(`dock missing or unexpected btn count (${btns.length})`);
      return { issues, notes };
    }

    const dockBox = box(dock);
    const cs = getComputedStyle(dock);
    notes.push(`dock ${Math.round(dockBox.w)}×${Math.round(dockBox.h)} z=${cs.zIndex} pe=${cs.pointerEvents}`);

    if (cs.pointerEvents === "none") issues.push("dock has pointer-events:none");
    if (Number(cs.zIndex) < 100) issues.push(`dock z-index too low: ${cs.zIndex}`);

    // Full-slot targets
    const slots = btns.map((b, i) => {
      const r = box(b);
      const bcs = getComputedStyle(b);
      if (r.w < minSize - 0.5 || r.h < minSize - 0.5) {
        issues.push(`dock[${i}] hit ${r.w.toFixed(1)}×${r.h.toFixed(1)} < ${minSize}`);
      }
      if (bcs.touchAction && !bcs.touchAction.includes("manipulation") && bcs.touchAction !== "manipulation") {
        // touch-action can be "manipulation" exactly
      }
      if (bcs.touchAction !== "manipulation") {
        issues.push(`dock[${i}] touch-action=${bcs.touchAction}`);
      }
      // Inner artwork must not steal hits
      for (const child of b.querySelectorAll("svg, img, .bnav-label, .travis-dock")) {
        if (getComputedStyle(child).pointerEvents !== "none") {
          issues.push(`dock[${i}] child ${child.className || child.tagName} missing pointer-events:none`);
        }
      }
      return { i, ...r, label: b.dataset.nav || "travis" };
    });

    // Zero dead gaps between adjacent slot border boxes (allow 0.5px subpixel)
    for (let i = 0; i < slots.length - 1; i++) {
      const gap = slots[i + 1].x - slots[i].right;
      if (gap > 0.75) {
        issues.push(`dead gap ${gap.toFixed(2)}px between dock[${i}] and dock[${i + 1}]`);
      }
    }

    // Slots should collectively span the dock content box (no side gutters > 1px)
    const first = slots[0];
    const last = slots[slots.length - 1];
    if (first.x - dockBox.x > 1.5) issues.push(`left dock gutter ${ (first.x - dockBox.x).toFixed(2)}px`);
    if (dockBox.right - last.right > 1.5) issues.push(`right dock gutter ${(dockBox.right - last.right).toFixed(2)}px`);

    // Sample center of each slot: topmost element should be the button (or its descendant)
    for (const s of slots) {
      const top = document.elementFromPoint(s.cx, Math.min(s.cy, window.innerHeight - 2));
      const hitBtn = top?.closest?.(".bnav-btn");
      const expected = btns[s.i];
      if (hitBtn !== expected) {
        issues.push(
          `dock[${s.i}] center blocked by ${top?.tagName}.${top?.className} (expected ${s.label})`,
        );
      }
    }

    // Header controls
    const headerCtrls = [
      ["brand", document.getElementById("brandHomeBtn")],
      ["trip", document.getElementById("tripSwPill")],
      ["curr", document.getElementById("currSwitch")],
      ["bell", document.getElementById("notiBellBtn")],
    ];
    for (const [name, el] of headerCtrls) {
      if (!el) {
        issues.push(`header ${name} missing`);
        continue;
      }
      const r = box(el);
      if (r.w < minSize - 0.5 || r.h < minSize - 0.5) {
        issues.push(`header ${name} hit ${r.w.toFixed(1)}×${r.h.toFixed(1)} < ${minSize}`);
      }
      const pe = getComputedStyle(el).pointerEvents;
      if (pe === "none") issues.push(`header ${name} pointer-events:none`);
      notes.push(`header ${name} ${Math.round(r.w)}×${Math.round(r.h)}`);
    }

    return { issues, notes, slots, dockBox };
  }, MIN);

  for (const n of audit.notes || []) ok(`${label}: ${n}`);
  for (const issue of audit.issues || []) fail(`${label}: ${issue}`);

  // Ensure tall content, scroll, then tap dock via pointer events while "scrolling"
  // (simulates iOS momentum: first contact must still switch tabs).
  await page.evaluate(() => {
    const main = document.querySelector(".main");
    if (main && !document.getElementById("__touchAuditPad")) {
      const pad = document.createElement("div");
      pad.style.height = `${Math.max(window.innerHeight * 4, 2400)}px`;
      pad.id = "__touchAuditPad";
      main.appendChild(pad);
    }
    window.scrollTo(0, 900);
  });
  await page.waitForTimeout(80);

  const midScroll = await page.evaluate(() => {
    const btn = document.querySelector('.bottom-nav .bnav-btn[data-nav="plan"]');
    if (!btn) return { ok: false, reason: "no plan btn" };
    const r = btn.getBoundingClientRect();
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    // Keep scrolling while we synthesize a touch pointer tap on the dock.
    window.scrollTo({ top: 1400, behavior: "smooth" });
    const down = new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      pointerType: "touch",
      pointerId: 1,
      clientX: cx,
      clientY: cy,
      isPrimary: true,
    });
    const up = new PointerEvent("pointerup", {
      bubbles: true,
      cancelable: true,
      pointerType: "touch",
      pointerId: 1,
      clientX: cx,
      clientY: cy,
      isPrimary: true,
    });
    btn.dispatchEvent(down);
    btn.dispatchEvent(up);
    return {
      ok: true,
      primary: document.getElementById("planChrome")?.getAttribute("data-primary-nav"),
      planVisible: !document.getElementById("view-plan")?.classList.contains("hidden"),
      planActive: !!document.querySelector('.bnav-btn[data-nav="plan"].active'),
      scrollY: window.scrollY || 0,
    };
  });
  await page.waitForTimeout(200);
  const midAfter = await page.evaluate(() => ({
    primary: document.getElementById("planChrome")?.getAttribute("data-primary-nav"),
    planVisible: !document.getElementById("view-plan")?.classList.contains("hidden"),
  }));
  if (!midScroll.ok) fail(`${label}: mid-scroll setup failed (${midScroll.reason})`);
  else if (!midAfter.planVisible && midAfter.primary !== "plan") {
    fail(`${label}: mid-scroll tap did not switch to Plan (nav=${midAfter.primary}, visible=${midAfter.planVisible})`);
  } else {
    ok(`${label}: mid-scroll tap → Plan`);
  }

  // Votes tap (pointer) without waiting for scroll settle
  await page.evaluate(() => {
    const btn = document.querySelector('.bottom-nav .bnav-btn[data-nav="results"]');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    btn.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, cancelable: true, pointerType: "touch", pointerId: 2,
      clientX: cx, clientY: cy, isPrimary: true,
    }));
    btn.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true, cancelable: true, pointerType: "touch", pointerId: 2,
      clientX: cx, clientY: cy, isPrimary: true,
    }));
  });
  await page.waitForTimeout(250);
  const votes = await page.evaluate(() => ({
    primary: document.getElementById("planChrome")?.getAttribute("data-primary-nav"),
    visible: !document.getElementById("view-results")?.classList.contains("hidden"),
  }));
  if (!votes.visible && votes.primary !== "results") {
    fail(`${label}: Votes tap failed (nav=${votes.primary})`);
  } else {
    ok(`${label}: Votes tap ok`);
  }

  // Current trip in switcher → Summary (scroll to top), not a no-op close.
  const activeTripResult = await page.evaluate(async () => {
    document.querySelector('.bnav-btn[data-nav="explore"]')?.click();
    await new Promise((r) => setTimeout(r, 200));
    // Reveal chrome so the trip pill is on-screen, then open the switcher.
    if (typeof window.__setPlanChromeHidden === "function") window.__setPlanChromeHidden(false);
    window.scrollTo(0, 80);
    await new Promise((r) => setTimeout(r, 120));
    document.getElementById("tripSwPill")?.click();
    await new Promise((r) => setTimeout(r, 220));
    const bd = document.getElementById("tripSwBackdrop");
    const open = !!(bd && !bd.classList.contains("hidden"));
    if (!open) return { ok: false, reason: "switcher did not open" };
    const active = document.querySelector(".trip-sw-row.is-active, .trip-sw-row[aria-current='true']");
    if (!active) return { ok: false, reason: "no active trip row" };
    // Scroll down first so Summary must actually scroll back to top.
    window.scrollTo(0, 400);
    active.click();
    // Close animation (~220ms) + rAF settle + Summary nav
    await new Promise((r) => setTimeout(r, 700));
    return {
      ok: true,
      switcherOpen: !document.getElementById("tripSwBackdrop")?.classList.contains("hidden"),
      primary: document.getElementById("planChrome")?.getAttribute("data-primary-nav"),
      homeVisible: !document.getElementById("view-home")?.classList.contains("hidden"),
      scrollY: window.scrollY || 0,
    };
  });
  if (!activeTripResult.ok) {
    fail(`${label}: active-trip flow failed (${activeTripResult.reason})`);
  } else if (activeTripResult.switcherOpen) {
    fail(`${label}: switcher stayed open after active-trip tap`);
  } else if (!activeTripResult.homeVisible && activeTripResult.primary !== "home") {
    fail(`${label}: active-trip tap did not open Summary (nav=${activeTripResult.primary})`);
  } else if (activeTripResult.scrollY > 8) {
    fail(`${label}: Summary opened but scrollY=${activeTripResult.scrollY} (expected top)`);
  } else {
    ok(`${label}: active-trip tap → Summary @ top`);
  }

  await page.screenshot({
    path: join(OUT, `mobile-dock-touch-${width}.png`),
    fullPage: false,
  });

  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
try {
  for (const vp of [
    { width: 375, height: 812 },
    { width: 390, height: 844 },
  ]) {
    await auditViewport(browser, vp);
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\n${failures.length} failure(s)`);
  process.exit(1);
}
console.log("\nAll mobile dock/header touch audits passed.");
