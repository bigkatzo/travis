/**
 * Smoke-test: background body scroll lock when plan sheets open.
 * Usage: node scripts/verify-body-scroll-lock.mjs [baseUrl]
 */
import { chromium, devices } from "playwright";

const base = process.argv[2] || "http://127.0.0.1:3000";
const url = `${base.replace(/\/$/, "")}/plan`;

function locked(page) {
  return page.evaluate(() => ({
    bodyPos: getComputedStyle(document.body).position,
    bodyTop: document.body.style.top,
    dataset: document.body.dataset.bodyScrollLocked || "",
  }));
}

async function expectLocked(page, label) {
  // Give MutationObserver a frame
  await page.waitForTimeout(80);
  const s = await locked(page);
  if (s.bodyPos !== "fixed" || !s.dataset) {
    throw new Error(`${label}: expected body lock, got ${JSON.stringify(s)}`);
  }
  console.log(`  ✓ locked — ${label}`);
}

async function expectUnlocked(page, label) {
  await page.waitForTimeout(80);
  const s = await locked(page);
  if (s.bodyPos === "fixed" || s.dataset) {
    throw new Error(`${label}: expected unlock, got ${JSON.stringify(s)}`);
  }
  console.log(`  ✓ unlocked — ${label}`);
}

async function clearOverlays(page) {
  await page.evaluate(() => {
    for (const id of [
      "splash",
      "pickerOverlay",
      "sheetBackdrop",
      "currReplaceBackdrop",
      "choicesBackdrop",
      "travisSheet",
      "travisBackdrop",
      "notiPanel",
      "notiBackdrop",
    ]) {
      document.getElementById(id)?.classList.add("hidden");
    }
    document.getElementById("fakeDynamicSheet")?.remove();
  });
  await page.waitForTimeout(100);
}

async function openByRemovingHidden(page, id) {
  await page.evaluate((elId) => {
    document.getElementById(elId)?.classList.remove("hidden");
  }, id);
}

async function closeByAddingHidden(page, id) {
  await page.evaluate((elId) => {
    document.getElementById(elId)?.classList.add("hidden");
  }, id);
}

async function run(viewportLabel, contextOptions) {
  console.log(`\n== ${viewportLabel} ==`);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
  await page.waitForFunction(() => typeof startBodyScrollLockObserver === "undefined" || document.body != null);
  // Wait for plan module boot
  await page.waitForTimeout(1000);

  await clearOverlays(page);
  await expectUnlocked(page, "baseline");

  // Profile picker
  await openByRemovingHidden(page, "pickerOverlay");
  await expectLocked(page, "profile picker");
  await closeByAddingHidden(page, "pickerOverlay");
  await expectUnlocked(page, "after picker close");

  // Main sheet (settings / stay / flight / activity / expense)
  await openByRemovingHidden(page, "sheetBackdrop");
  await expectLocked(page, "sheetBackdrop");
  await closeByAddingHidden(page, "sheetBackdrop");
  await expectUnlocked(page, "after sheet close");

  // Currency replace sheet
  await openByRemovingHidden(page, "currReplaceBackdrop");
  await expectLocked(page, "currency replace");
  await closeByAddingHidden(page, "currReplaceBackdrop");
  await expectUnlocked(page, "after currency replace close");

  // Traveler choices
  await openByRemovingHidden(page, "choicesBackdrop");
  await expectLocked(page, "traveler choices");
  await closeByAddingHidden(page, "choicesBackdrop");
  await expectUnlocked(page, "after choices close");

  // Notifications
  await openByRemovingHidden(page, "notiPanel");
  await openByRemovingHidden(page, "notiBackdrop");
  await expectLocked(page, "notifications");
  await closeByAddingHidden(page, "notiPanel");
  await closeByAddingHidden(page, "notiBackdrop");
  await expectUnlocked(page, "after notifications close");

  // Travis assistant
  await openByRemovingHidden(page, "travisBackdrop");
  await openByRemovingHidden(page, "travisSheet");
  await expectLocked(page, "Travis assistant");
  await closeByAddingHidden(page, "travisSheet");
  await closeByAddingHidden(page, "travisBackdrop");
  await expectUnlocked(page, "after Travis close");

  // Nested: settings + currency replace
  await openByRemovingHidden(page, "sheetBackdrop");
  await openByRemovingHidden(page, "currReplaceBackdrop");
  await expectLocked(page, "nested settings + currency");
  await closeByAddingHidden(page, "currReplaceBackdrop");
  await expectLocked(page, "settings remains after nested close");
  await closeByAddingHidden(page, "sheetBackdrop");
  await expectUnlocked(page, "after nested stack closed");

  // Dynamically added dialog inherits lock via MutationObserver
  await page.evaluate(() => {
    const el = document.createElement("div");
    el.id = "fakeDynamicSheet";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.className = "sheet-backdrop";
    el.innerHTML =
      '<div class="sheet" data-scroll-lock-scroll style="max-height:40vh;overflow:auto"><p>dynamic</p></div>';
    document.body.appendChild(el);
  });
  await expectLocked(page, "dynamically added dialog");
  await page.evaluate(() => document.getElementById("fakeDynamicSheet")?.remove());
  await expectUnlocked(page, "after dynamic dialog removed");

  // Scroll position restore (no jump)
  await page.evaluate(() => {
    document.body.style.height = "3000px";
    window.scrollTo(0, 640);
  });
  await page.waitForTimeout(50);
  const before = await page.evaluate(() => window.scrollY);
  await openByRemovingHidden(page, "sheetBackdrop");
  await expectLocked(page, "lock at scrollY");
  await closeByAddingHidden(page, "sheetBackdrop");
  await expectUnlocked(page, "unlock restores");
  const after = await page.evaluate(() => window.scrollY);
  if (Math.abs(after - before) > 2) {
    throw new Error(`scroll restore jumped: before=${before} after=${after}`);
  }
  console.log(`  ✓ scrollY restored (${before} → ${after})`);

  await browser.close();
}

const mobile = { ...devices["iPhone 13"] };
const desktop = {
  viewport: { width: 1280, height: 800 },
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
};

await run("mobile", mobile);
await run("desktop", desktop);
console.log("\nAll body-scroll-lock checks passed.");
