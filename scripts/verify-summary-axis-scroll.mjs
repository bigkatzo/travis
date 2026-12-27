/**
 * Mobile Chromium (390×844, touch) audit for Summary vertical-scroll stalls.
 *
 * Asserts native axis targeting on .home-people / .home-picks and verifies
 * vertical/diagonal touch drags starting on traveler avatars + leading cards
 * scroll the page (no pan-x-only / mandatory-snap trap).
 */
import { chromium, devices } from "playwright";
import fs from "fs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const OUT = process.env.ARTIFACTS_DIR || "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });

const failures = [];
function fail(msg) {
  failures.push(msg);
  console.error("FAIL:", msg);
}
function ok(msg) {
  console.log("OK:", msg);
}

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

/** CDP touch swipe (real touch pipeline — not mouse). */
async function touchSwipe(page, { x, y, dx = 0, dy = 0, steps = 12 }) {
  const session = await page.context().newCDPSession(page);
  const points = (px, py) => [{ x: px, y: py, radiusX: 12, radiusY: 12, force: 0.6, id: 1 }];
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: points(x, y),
  });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: points(x + dx * t, y + dy * t),
    });
    await page.waitForTimeout(16);
  }
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await session.detach();
}

async function main() {
  const html = fs.readFileSync(new URL("../public/plan/index.html", import.meta.url), "utf8");
  const ptr = fs.readFileSync(new URL("../public/plan/pull-to-refresh.js", import.meta.url), "utf8");

  // Static source guards — never pan-x alone / mandatory snap on Summary strips.
  const peopleBlock = html.match(/\.home-people\s*\{[^}]+\}/s)?.[0] || "";
  const picksBlock = html.match(/\.home-picks\s*\{[^}]+\}/s)?.[0] || "";
  if (/touch-action:\s*pan-x\s*;/.test(peopleBlock)) fail(".home-people still uses touch-action: pan-x alone");
  else if (!/touch-action:\s*pan-x\s+pan-y/.test(peopleBlock)) fail(".home-people missing touch-action: pan-x pan-y");
  else ok(".home-people allows pan-x pan-y");

  if (/touch-action:\s*pan-x\s*;/.test(picksBlock)) fail(".home-picks still uses touch-action: pan-x alone");
  else if (!/touch-action:\s*pan-x\s+pan-y/.test(picksBlock)) fail(".home-picks missing touch-action: pan-x pan-y");
  else ok(".home-picks allows pan-x pan-y");

  if (/scroll-snap-type:\s*x\s+mandatory/.test(picksBlock)) fail(".home-picks still uses scroll-snap-type: x mandatory");
  else if (!/scroll-snap-type:\s*x\s+proximity/.test(picksBlock)) fail(".home-picks missing scroll-snap-type: x proximity");
  else ok(".home-picks uses proximity snap");

  if (!/overflow-y:\s*clip/.test(peopleBlock) || !/overflow-y:\s*clip/.test(picksBlock)) {
    fail("Summary strips missing overflow-y: clip (avoid vertical scrollport)");
  } else ok("Summary strips use overflow-y: clip");

  if (!/overscroll-behavior-x:\s*contain/.test(peopleBlock) || /overscroll-behavior:\s*contain/.test(peopleBlock)) {
    fail(".home-people overscroll-behavior should be x-only contain");
  } else ok(".home-people overscroll-behavior-x: contain");

  if (!ptr.includes(".home-people") || !ptr.includes(".home-picks")) {
    fail("pull-to-refresh IGNORE_CLOSEST missing Summary strips");
  } else ok("PTR ignores .home-people / .home-picks");

  if (!ptr.includes("dy > threshold && dy > Math.abs(dx) * 1.5") && !ptr.includes("dy > Math.abs(dx) * 1.5")) {
    fail("PTR preventDefault not gated on clear vertical pull engagement");
  } else ok("PTR preventDefault requires clear PTR engagement");

  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await ctx.newPage();

  await page.goto(`${BASE}/plan/index.html?profile=Arik&tab=home&trip=rafa-maia-madrid-2027&v=${Date.now()}`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await dismiss(page);
  await page.waitForSelector("#homeSummary .home-person, .home-people .home-person", { timeout: 25000 });
  await page.waitForSelector(".home-picks .home-pick", { timeout: 25000 });
  await page.waitForTimeout(800);

  const css = await page.evaluate(() => {
    const people = document.querySelector(".home-people");
    const picks = document.querySelector(".home-picks");
    const person = document.querySelector(".home-person");
    const pick = document.querySelector(".home-pick");
    const read = (el) => {
      if (!el) return null;
      const s = getComputedStyle(el);
      return {
        touchAction: s.touchAction,
        overflowX: s.overflowX,
        overflowY: s.overflowY,
        overscrollBehaviorX: s.overscrollBehaviorX,
        overscrollBehaviorY: s.overscrollBehaviorY,
        scrollSnapType: s.scrollSnapType,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      };
    };
    return {
      people: read(people),
      picks: read(picks),
      person: person ? getComputedStyle(person).touchAction : null,
      pick: pick ? getComputedStyle(pick).touchAction : null,
      pageOverflow:
        Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      scrollY: window.scrollY,
    };
  });

  const allowsY = (ta) => /\bpan-y\b|\bmanipulation\b|\bauto\b/.test(ta || "");
  if (!allowsY(css.people?.touchAction)) fail(`computed .home-people touch-action=${css.people?.touchAction}`);
  else ok(`computed .home-people touch-action=${css.people?.touchAction}`);
  if (!allowsY(css.picks?.touchAction)) fail(`computed .home-picks touch-action=${css.picks?.touchAction}`);
  else ok(`computed .home-picks touch-action=${css.picks?.touchAction}`);
  if (!allowsY(css.person)) fail(`computed .home-person touch-action=${css.person}`);
  else ok(`computed .home-person touch-action=${css.person}`);
  if (!allowsY(css.pick)) fail(`computed .home-pick touch-action=${css.pick}`);
  else ok(`computed .home-pick touch-action=${css.pick}`);

  if (css.pageOverflow > 1) fail(`horizontal page overflow ${css.pageOverflow}px`);
  else ok("no horizontal page overflow");

  if (String(css.picks?.scrollSnapType || "").includes("mandatory")) {
    fail(`computed .home-picks scroll-snap-type=${css.picks?.scrollSnapType}`);
  } else ok(`computed .home-picks scroll-snap-type=${css.picks?.scrollSnapType}`);

  // Vertical drag on traveler avatar → page scrolls down.
  await page.evaluate(() => window.scrollTo(0, 0));
  const personBox = await page.locator(".home-person").first().boundingBox();
  if (!personBox) fail("no .home-person box");
  else {
    const before = await page.evaluate(() => window.scrollY);
    await touchSwipe(page, {
      x: personBox.x + personBox.width / 2,
      y: personBox.y + personBox.height / 2,
      dx: 8,
      dy: -220,
      steps: 16,
    });
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => window.scrollY);
    if (after <= before + 24) fail(`vertical drag on .home-person did not scroll page (${before} → ${after})`);
    else ok(`vertical drag on .home-person scrolled page (${before} → ${after})`);
  }

  // Diagonal-vertical drag on a leading card → page scrolls.
  await page.evaluate(() => window.scrollTo(0, 0));
  const pickBox = await page.locator(".home-pick").first().boundingBox();
  if (!pickBox) fail("no .home-pick box");
  else {
    const before = await page.evaluate(() => window.scrollY);
    await touchSwipe(page, {
      x: pickBox.x + pickBox.width / 2,
      y: pickBox.y + Math.min(120, pickBox.height / 2),
      dx: 36,
      dy: -240,
      steps: 18,
    });
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => window.scrollY);
    if (after <= before + 24) fail(`diagonal drag on .home-pick did not scroll page (${before} → ${after})`);
    else ok(`diagonal drag on .home-pick scrolled page (${before} → ${after})`);
  }

  // Horizontal drag on picks still moves the strip when overflowed.
  if (css.picks && css.picks.scrollWidth > css.picks.clientWidth + 8 && pickBox) {
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const el = document.querySelector(".home-picks");
      if (el) el.scrollLeft = 0;
    });
    const beforeLeft = await page.evaluate(() => document.querySelector(".home-picks")?.scrollLeft || 0);
    await touchSwipe(page, {
      x: pickBox.x + pickBox.width / 2,
      y: pickBox.y + Math.min(100, pickBox.height / 2),
      dx: -160,
      dy: 6,
      steps: 14,
    });
    await page.waitForTimeout(200);
    const afterLeft = await page.evaluate(() => document.querySelector(".home-picks")?.scrollLeft || 0);
    if (afterLeft <= beforeLeft + 8) fail(`horizontal drag on .home-picks did not scroll strip (${beforeLeft} → ${afterLeft})`);
    else ok(`horizontal drag on .home-picks scrolled strip (${beforeLeft} → ${afterLeft})`);
  } else {
    ok("home-picks not horizontally overflowed — skip strip pan check");
  }

  await page.screenshot({ path: `${OUT}/summary-axis-scroll.png`, fullPage: false });

  await browser.close();

  if (failures.length) {
    console.error(`\n${failures.length} failure(s)`);
    process.exit(1);
  }
  console.log("\nAll Summary axis-scroll checks passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
