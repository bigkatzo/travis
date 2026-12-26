/**
 * Verify Plan day-strip sticky geometry: no gap above the strip when chrome
 * scroll-hides on mobile, and timeline cards do not bleed above it.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";

async function boot(page) {
  const qs = new URLSearchParams({
    profile: "Arik",
    tab: "plan",
    trip: "rafa-maia-madrid-2027",
  });
  await page.goto(`${BASE}?${qs}`, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.evaluate(({ profile }) => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    try {
      localStorage.setItem("travis_profile", profile);
      localStorage.setItem("travis_theme", "dark");
    } catch {}
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  }, { profile: "Arik" });
  await page.waitForTimeout(800);
  // Open a day with timeline content
  await page.locator(".cal-day-card[data-open-day]").first().click({ force: true });
  await page.waitForSelector(".cal-day-sticky", { timeout: 10000 });
  await page.waitForTimeout(400);
}

async function metrics(page) {
  return page.evaluate(() => {
    const header = document.getElementById("planChrome");
    const sticky = document.querySelector(".cal-day-sticky");
    const block = document.querySelector(".cal-block, .cal-block.is-span");
    const root = document.documentElement;
    const cs = getComputedStyle(root);
    const hdr = header?.getBoundingClientRect();
    const st = sticky?.getBoundingClientRect();
    const bl = block?.getBoundingClientRect();
    // Sample a point just above the sticky strip
    const probeY = st ? Math.max(2, Math.round(st.top) - 4) : 4;
    const stack = document.elementsFromPoint(195, probeY).map(
      (el) => el.id || el.className?.toString?.().split(/\s+/).filter(Boolean)[0] || el.tagName
    );
    const stickyTopVar = cs.getPropertyValue("--plan-sticky-top").trim();
    const pad = cs.getPropertyValue("--plan-chrome-pad").trim();
    const collapse = cs.getPropertyValue("--collapse-h").trim();
    return {
      chromeHidden: !!header?.classList.contains("is-chrome-hidden"),
      stickyTopVar,
      pad,
      collapse,
      header: hdr
        ? { top: Math.round(hdr.top), bottom: Math.round(hdr.bottom), height: Math.round(hdr.height) }
        : null,
      sticky: st
        ? { top: Math.round(st.top), bottom: Math.round(st.bottom), height: Math.round(st.height) }
        : null,
      block: bl
        ? { top: Math.round(bl.top), bottom: Math.round(bl.bottom), text: (block?.textContent || "").trim().slice(0, 48) }
        : null,
      probeY,
      stackAbove: stack.slice(0, 8),
      scrollY: window.scrollY,
    };
  });
}

function assertNoGap(m, label, failures) {
  if (!m.sticky) {
    failures.push(`${label}: missing .cal-day-sticky`);
    return;
  }
  if (m.chromeHidden) {
    // When chrome is hidden on Plan, sticky must sit flush with remnant header
    // bottom (≈0–safe-area) — never leave a ~60px bleed gap.
    const remnantBottom = Math.max(0, m.header?.bottom ?? 0);
    const gap = m.sticky.top - remnantBottom;
    if (gap > 2) {
      failures.push(`${label}: gap above sticky ${gap}px (sticky.top=${m.sticky.top}, header.bottom=${remnantBottom})`);
    }
    if (m.sticky.top > 8) {
      failures.push(`${label}: sticky still parked below viewport top (top=${m.sticky.top})`);
    }
    // Topmost paint just above the strip must not be a timeline card
    const top = m.stackAbove[0] || "";
    const cardOnTop =
      String(top).includes("cal-block") ||
      String(top) === "ARTICLE" ||
      String(top).includes("cal-hour");
    if (cardOnTop) {
      failures.push(`${label}: timeline bleeds above sticky: ${m.stackAbove.join(" > ")}`);
    }
  } else if (m.scrollY > 20) {
    // Stuck under visible chrome: flush with header bottom
    const gap = Math.abs((m.sticky.top ?? 0) - (m.header?.bottom ?? 0));
    if (gap > 3) {
      failures.push(`${label}: sticky not flush under header (gap=${gap})`);
    }
  }
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const page = await ctx.newPage();
const failures = [];

await boot(page);
const atTop = await metrics(page);
console.log("AT_TOP", JSON.stringify(atTop, null, 2));
if (atTop.stickyTopVar !== atTop.pad) {
  failures.push(`at-top: --plan-sticky-top (${atTop.stickyTopVar}) should equal --plan-chrome-pad (${atTop.pad})`);
}
await page.screenshot({ path: `${OUT}/plan-day-strip-top.png`, fullPage: false });

// Scroll down enough to hide chrome and stick the day strip over timeline cards
await page.evaluate(async () => {
  const step = 48;
  for (let i = 0; i < 40; i++) {
    window.scrollBy(0, step);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
});
await page.waitForTimeout(500);

let scrolled = await metrics(page);
console.log("SCROLLED", JSON.stringify(scrolled, null, 2));
if (!scrolled.chromeHidden) {
  await page.evaluate(() => {
    if (typeof window.__setPlanChromeHidden === "function") window.__setPlanChromeHidden(true);
  });
  await page.waitForTimeout(300);
  scrolled = await metrics(page);
  console.log("SCROLLED_FORCED", JSON.stringify(scrolled, null, 2));
}
assertNoGap(scrolled, "scrolled-chrome-hidden", failures);

// Probe through the sticky band: opaque sticky/chrome must win over cards
const underSticky = await page.evaluate(() => {
  const sticky = document.querySelector(".cal-day-sticky");
  if (!sticky) return null;
  const r = sticky.getBoundingClientRect();
  const y = Math.round(r.top + r.height / 2);
  const stack = document.elementsFromPoint(200, y).map(
    (el) => el.id || el.className?.toString?.().split(/\s+/).filter(Boolean)[0] || el.tagName
  );
  return { y, stack: stack.slice(0, 6), top: stack[0] };
});
console.log("UNDER_STICKY", JSON.stringify(underSticky));
if (underSticky && !String(underSticky.top).includes("cal-day") && !String(underSticky.top).includes("cal-strip") && !String(underSticky.top).includes("cal-back") && !String(underSticky.top).includes("cal-add")) {
  // Allow interactive controls inside the sticky; reject raw timeline cards on top
  if (String(underSticky.top).includes("cal-block") || String(underSticky.top).includes("cal-hour")) {
    failures.push(`under-sticky: card paints over day-strip (${underSticky.stack.join(" > ")})`);
  }
}

await page.screenshot({ path: `${OUT}/plan-day-strip-scrolled.png`, fullPage: false });

// With chrome visible again but still scrolled (sticky engaged under header)
await page.evaluate(() => {
  if (typeof window.__setPlanChromeHidden === "function") window.__setPlanChromeHidden(false);
});
await page.waitForTimeout(350);
const stuckVisible = await metrics(page);
console.log("STUCK_VISIBLE", JSON.stringify(stuckVisible, null, 2));
assertNoGap(stuckVisible, "stuck-under-visible-chrome", failures);
await page.screenshot({ path: `${OUT}/plan-day-strip-stuck-visible.png`, fullPage: false });

// Restore top
await page.evaluate(() => window.scrollTo({ top: 0, behavior: "auto" }));
await page.waitForTimeout(250);
const restored = await metrics(page);
console.log("RESTORED", JSON.stringify(restored, null, 2));
if (restored.stickyTopVar !== restored.pad) {
  failures.push(`restored: --plan-sticky-top (${restored.stickyTopVar}) should equal pad (${restored.pad})`);
}
await page.screenshot({ path: `${OUT}/plan-day-strip-restored.png`, fullPage: false });

await browser.close();

if (failures.length) {
  console.error("FAIL:\n" + failures.map((f) => " - " + f).join("\n"));
  process.exit(1);
}
console.log("PASS: Plan day-strip sticky geometry");
