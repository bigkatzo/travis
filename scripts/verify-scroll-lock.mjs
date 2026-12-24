/**
 * Verify body scroll lock for /plan overlays (mobile + desktop).
 */
import { chromium } from "playwright";

const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan";

async function prepare(page) {
  await page.goto(`${base}?profile=Arik&tab=explore`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("pickerOverlay")?.classList.add("hidden");
    try {
      localStorage.setItem("travis_profile", "Arik");
    } catch {}
  });
  await page.waitForFunction(
    () => document.getElementById("sheetBackdrop") && document.getElementById("travisSheet"),
    { timeout: 15000 },
  );
  await page.waitForTimeout(500);
}

async function scrollPage(page, y = 600) {
  await page.evaluate((yy) => window.scrollTo(0, yy), y);
  await page.waitForTimeout(80);
}

async function lockState(page) {
  return page.evaluate(() => {
    const body = document.body;
    return {
      scrollY: window.scrollY || document.documentElement.scrollTop || 0,
      bodyPosition: getComputedStyle(body).position,
      bodyTop: body.style.top,
      bodyLockedAttr: body.getAttribute("data-body-scroll-locked"),
      htmlOverflow: document.documentElement.style.overflow,
      bodyOverflow: body.style.overflow,
    };
  });
}

function assertLocked(state, label) {
  if (state.bodyPosition !== "fixed") {
    throw new Error(`${label}: expected position:fixed, got ${state.bodyPosition}`);
  }
  if (state.bodyLockedAttr !== "true") {
    throw new Error(`${label}: missing data-body-scroll-locked`);
  }
  if (!String(state.bodyTop || "").startsWith("-")) {
    throw new Error(`${label}: expected body.top negative scroll offset, got ${state.bodyTop}`);
  }
  console.log("  OK locked:", label, state.bodyTop);
}

function assertUnlocked(state, label, expectedY) {
  if (state.bodyPosition === "fixed") {
    throw new Error(`${label}: still position:fixed after close`);
  }
  if (state.bodyLockedAttr) {
    throw new Error(`${label}: data-body-scroll-locked still set`);
  }
  const y = state.scrollY;
  if (Math.abs(y - expectedY) > 2) {
    throw new Error(`${label}: scrollY restored to ${y}, expected ~${expectedY}`);
  }
  console.log("  OK unlocked:", label, `scrollY=${y}`);
}

async function openById(page, id) {
  await page.evaluate((elId) => {
    document.getElementById(elId)?.classList.remove("hidden");
    const el = document.getElementById(elId);
    if (el?.hasAttribute("aria-hidden")) el.setAttribute("aria-hidden", "false");
  }, id);
  await page.waitForTimeout(100);
}

async function hideById(page, id) {
  await page.evaluate((elId) => {
    document.getElementById(elId)?.classList.add("hidden");
    const el = document.getElementById(elId);
    if (el?.hasAttribute("aria-hidden")) el.setAttribute("aria-hidden", "true");
  }, id);
  await page.waitForTimeout(100);
}

async function runViewport(browser, name, viewport) {
  console.log(`\n=== ${name} ${viewport.width}x${viewport.height} ===`);
  const ctx = await browser.newContext({
    viewport,
    isMobile: viewport.width < 500,
    hasTouch: viewport.width < 500,
    deviceScaleFactor: viewport.width < 500 ? 2 : 1,
  });
  const page = await ctx.newPage();
  await prepare(page);
  await scrollPage(page, 520);
  const before = await lockState(page);
  const savedY = before.scrollY;
  console.log("  scrolled to", savedY);

  // Shared sheet backdrop
  await openById(page, "sheetBackdrop");
  assertLocked(await lockState(page), "sheet open");
  await hideById(page, "sheetBackdrop");
  assertUnlocked(await lockState(page), "sheet close", savedY);

  // Travis drawer (sheet + backdrop)
  await scrollPage(page, savedY);
  await page.evaluate(() => {
    document.getElementById("travisBackdrop")?.classList.remove("hidden");
    document.getElementById("travisSheet")?.classList.remove("hidden");
    document.getElementById("travisBackdrop")?.setAttribute("aria-hidden", "false");
  });
  await page.waitForTimeout(100);
  assertLocked(await lockState(page), "travis open");
  await page.evaluate(() => {
    document.getElementById("travisBackdrop")?.classList.add("hidden");
    document.getElementById("travisSheet")?.classList.add("hidden");
    document.getElementById("travisBackdrop")?.setAttribute("aria-hidden", "true");
  });
  await page.waitForTimeout(100);
  assertUnlocked(await lockState(page), "travis close", savedY);

  // Notifications
  await scrollPage(page, savedY);
  await page.evaluate(() => {
    document.getElementById("notiBackdrop")?.classList.remove("hidden");
    document.getElementById("notiPanel")?.classList.remove("hidden");
  });
  await page.waitForTimeout(100);
  assertLocked(await lockState(page), "noti open");
  await page.evaluate(() => {
    document.getElementById("notiBackdrop")?.classList.add("hidden");
    document.getElementById("notiPanel")?.classList.add("hidden");
  });
  await page.waitForTimeout(100);
  assertUnlocked(await lockState(page), "noti close", savedY);

  // Choices
  await scrollPage(page, savedY);
  await openById(page, "choicesBackdrop");
  assertLocked(await lockState(page), "choices open");
  await hideById(page, "choicesBackdrop");
  assertUnlocked(await lockState(page), "choices close", savedY);

  // Currency replace
  await scrollPage(page, savedY);
  await openById(page, "currReplaceBackdrop");
  assertLocked(await lockState(page), "currency open");
  await hideById(page, "currReplaceBackdrop");
  assertUnlocked(await lockState(page), "currency close", savedY);

  // Nested: sheet + currency — unlock only after both close
  await scrollPage(page, savedY);
  await openById(page, "sheetBackdrop");
  assertLocked(await lockState(page), "nested sheet");
  await openById(page, "currReplaceBackdrop");
  assertLocked(await lockState(page), "nested currency+sheet");
  await hideById(page, "currReplaceBackdrop");
  assertLocked(await lockState(page), "still locked after currency close");
  await hideById(page, "sheetBackdrop");
  assertUnlocked(await lockState(page), "unlocked after both closed", savedY);

  // Profile picker
  await scrollPage(page, savedY);
  await openById(page, "pickerOverlay");
  assertLocked(await lockState(page), "picker open");
  await hideById(page, "pickerOverlay");
  assertUnlocked(await lockState(page), "picker close", savedY);

  // Real open/close via UI button (Travis) when visible
  await scrollPage(page, savedY);
  const opened = await page.evaluate(() => {
    const btn = document.querySelector("[data-open-travis]");
    if (!btn) return false;
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    return true;
  });
  if (opened) {
    await page.waitForFunction(() => !document.getElementById("travisSheet")?.classList.contains("hidden"), {
      timeout: 5000,
    });
    assertLocked(await lockState(page), "travis UI open");
    await page.evaluate(() => {
      document.getElementById("travisCloseBtn")?.click();
    });
    await page.waitForFunction(() => document.getElementById("travisSheet")?.classList.contains("hidden"), {
      timeout: 5000,
    });
    await page.waitForTimeout(120);
    assertUnlocked(await lockState(page), "travis UI close", savedY);

    // Escape
    await page.evaluate(() => {
      document.querySelector("[data-open-travis]")?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });
    await page.waitForFunction(() => !document.getElementById("travisSheet")?.classList.contains("hidden"));
    assertLocked(await lockState(page), "travis before Escape");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("travisSheet")?.classList.contains("hidden"));
    await page.waitForTimeout(120);
    assertUnlocked(await lockState(page), "travis Escape", savedY);
  }

  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
try {
  await runViewport(browser, "mobile", { width: 390, height: 844 });
  await runViewport(browser, "desktop", { width: 1280, height: 800 });
  console.log("\nAll scroll-lock checks passed.");
} finally {
  await browser.close();
}
