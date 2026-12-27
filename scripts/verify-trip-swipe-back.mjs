/**
 * Verify history-backed trip swipe-back + branded 404.
 * Mobile viewport 390x844.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3010";
const TRIP = "mad-9k4x7p2q";

let failed = 0;
function fail(msg) {
  console.error("FAIL:", msg);
  failed += 1;
}
function ok(msg) {
  console.log("ok  ", msg);
}

async function dismissSplashAndPicker(page) {
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("pickerOverlay")?.classList.add("hidden");
    try {
      localStorage.setItem("travis_profile", "Arik");
    } catch {}
  });
  await page.waitForTimeout(300);
}

async function waitForPlan(page) {
  await page.waitForFunction(
    () => !!document.querySelector("[data-nav]") || !!document.getElementById("view-home"),
    { timeout: 20000 },
  );
  await dismissSplashAndPicker(page);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  });
  const page = await context.newPage();

  // --- Branded 404 ---
  {
    const res = await page.goto(`${BASE}/this-route-does-not-exist`, {
      waitUntil: "domcontentloaded",
    });
    if (!res || res.status() !== 404) fail(`404 status expected, got ${res?.status()}`);
    else ok("unknown path returns 404");
    await page.waitForSelector("text=Wrong gate", { timeout: 10000 });
    const body = await page.locator("body").innerText();
    if (!/couldn't find that page or trip/i.test(body)) fail("404 copy missing");
    else ok("404 branded copy");
    if (!/My Trips/i.test(body) || !/Home/i.test(body)) fail("404 actions missing");
    else ok("404 actions");
    await page.screenshot({
      path: join(OUT, "branded-404-mobile.png"),
      fullPage: true,
    });
    ok("saved branded-404-mobile.png");
  }

  // Invalid section under a valid trip code
  {
    const res = await page.goto(`${BASE}/t/${TRIP}/not-a-real-section`, {
      waitUntil: "domcontentloaded",
    });
    // Soft/App Router notFound → 404; proxy does not rewrite invalid sections.
    const status = res?.status();
    if (status !== 404 && status !== 200) fail(`invalid section status ${status}`);
    await page.waitForSelector("text=Wrong gate", { timeout: 10000 }).catch(() => null);
    const has404 = await page.locator("text=Wrong gate").count();
    if (has404) ok("invalid trip section shows branded 404");
    else fail("invalid trip section did not show branded 404");
  }

  // Direct deep links
  for (const [path, expectNav] of [
    [`/t/${TRIP}/explore`, "explore"],
    [`/t/${TRIP}/votes`, "results"],
  ]) {
    const res = await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
    if (!res || res.status() !== 200) fail(`${path} status ${res?.status()}`);
    else ok(`${path} → 200`);
    await waitForPlan(page);
    const nav = await page.evaluate(() => window.__travisPlanState?.nav);
    if (nav !== expectNav) fail(`${path} nav=${nav}, expected ${expectNav}`);
    else ok(`${path} renders ${expectNav}`);
  }

  // Swipe-back stack: /app → trip Summary → Explore → Plan → Tab → Travis → back×5
  await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(500);
  // Seed demo so Madrid card exists
  await page.evaluate(() => {
    try {
      const raw = localStorage.getItem("travis_demo_v2");
      const s = raw
        ? JSON.parse(raw)
        : {
            version: 1,
            mode: "demo",
            currentUserId: "u1",
            profiles: [{ id: "u1", displayName: "Arik" }],
            trips: [],
            members: [],
            splashSeenAt: new Date().toISOString(),
          };
      s.splashSeenAt = new Date().toISOString();
      if (!s.currentUserId) s.currentUserId = "u1";
      localStorage.setItem("travis_demo_v2", JSON.stringify(s));
    } catch {}
  });

  await page.goto(`${BASE}/t/${TRIP}`, { waitUntil: "domcontentloaded" });
  await waitForPlan(page);
  let path = await page.evaluate(() => location.pathname);
  if (path.replace(/\/$/, "") !== `/t/${TRIP}`) fail(`Summary path ${path}`);
  else ok("landed on Summary /t/mad-…");

  const nav = await page.evaluate(() => window.__travisPlanState?.nav);
  if (nav !== "home") fail(`expected home/Summary, got ${nav}`);
  else ok("Summary view active");

  const mobileNav = (name) => page.locator(`.bottom-nav [data-nav="${name}"]`).first();

  // Explore
  await mobileNav("explore").click();
  await page.waitForTimeout(400);
  path = await page.evaluate(() => location.pathname);
  if (!path.endsWith("/explore")) fail(`Explore path ${path}`);
  else ok("pushed /explore");

  // Plan
  await mobileNav("plan").click();
  await page.waitForTimeout(400);
  path = await page.evaluate(() => location.pathname);
  if (!path.endsWith("/plan")) fail(`Plan path ${path}`);
  else ok("pushed /plan");

  // Tab
  await mobileNav("tab").click();
  await page.waitForTimeout(400);
  path = await page.evaluate(() => location.pathname);
  if (!path.endsWith("/tab")) fail(`Tab path ${path}`);
  else ok("pushed /tab");

  // Open Travis chat (mobile dock or floating control)
  const travisBtn = page.locator(".bottom-nav [data-open-travis], [data-open-travis]:visible").first();
  await travisBtn.click();
  await page.waitForSelector("#travisSheet:not(.hidden), #travisBackdrop:not(.hidden)", {
    timeout: 8000,
  });
  ok("Travis chat open");

  // Back 1: close Travis, stay on Tab
  await page.goBack();
  await page.waitForTimeout(500);
  const travisHidden = await page.evaluate(() => {
    const sheet = document.getElementById("travisSheet");
    return !sheet || sheet.classList.contains("hidden");
  });
  path = await page.evaluate(() => location.pathname);
  const nav1 = await page.evaluate(() => window.__travisPlanState?.nav);
  if (!travisHidden) fail("Travis still open after goBack");
  else ok("back closes Travis");
  if (!path.endsWith("/tab") || nav1 !== "tab") fail(`after Travis close: ${path} nav=${nav1}`);
  else ok("still on Tab");

  // Back 2: Plan
  await page.goBack();
  await page.waitForTimeout(500);
  path = await page.evaluate(() => location.pathname);
  const nav2 = await page.evaluate(() => window.__travisPlanState?.nav);
  if (!path.endsWith("/plan") || nav2 !== "plan") fail(`expected plan, got ${path} nav=${nav2}`);
  else ok("back → Plan");

  // Back 3: Explore
  await page.goBack();
  await page.waitForTimeout(500);
  path = await page.evaluate(() => location.pathname);
  const nav3 = await page.evaluate(() => window.__travisPlanState?.nav);
  if (!path.endsWith("/explore") || nav3 !== "explore") fail(`expected explore, got ${path} nav=${nav3}`);
  else ok("back → Explore");

  // Back 4: Summary
  await page.goBack();
  await page.waitForTimeout(500);
  path = await page.evaluate(() => location.pathname.replace(/\/$/, ""));
  const nav4 = await page.evaluate(() => window.__travisPlanState?.nav);
  if (path !== `/t/${TRIP}` || nav4 !== "home") fail(`expected Summary, got ${path} nav=${nav4}`);
  else ok("back → Summary");

  // Back 5: leave trip (to /app or prior)
  await page.goBack();
  await page.waitForTimeout(800);
  path = await page.evaluate(() => location.pathname);
  if (path.startsWith(`/t/${TRIP}`)) fail(`still on trip after final back: ${path}`);
  else ok(`final back left trip → ${path}`);

  await page.screenshot({
    path: join(OUT, "swipe-back-final.png"),
    fullPage: false,
  });

  await browser.close();
  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log("\nAll swipe-back + 404 checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
