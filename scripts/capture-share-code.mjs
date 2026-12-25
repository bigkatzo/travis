/**
 * Capture share-code join + share sheet screenshots (mobile 390×844).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const origin = process.env.BASE_URL || "http://127.0.0.1:3000";

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

const browser = await chromium.launch({ headless: true });

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.goto(`${origin}/t/mad-9k4x7p2q`, { waitUntil: "networkidle" });
  await page.waitForSelector("text=Join trip", { timeout: 15000 });
  await page.waitForTimeout(600);
  await shot(page, "share-code-join-mobile.png");
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem("travis_profile", "Arik");
    } catch {}
  });
  await page.goto(`${origin}/plan/?profile=Arik&tab=explore`, {
    waitUntil: "domcontentloaded",
  });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForTimeout(700);
  // Open share sheet via home share or rail invite
  const opened = await page.evaluate(() => {
    const btn =
      document.getElementById("homeShareBtn") ||
      document.getElementById("pickerShareBtn") ||
      document.querySelector('[data-rail-action="invite"]');
    if (!btn) return false;
    btn.click();
    return true;
  });
  if (!opened) {
    // Fallback: show picker then invite
    await page.evaluate(() => {
      document.getElementById("pickerOverlay")?.classList.remove("hidden");
    });
    await page.waitForTimeout(300);
    await page.click("#pickerShareBtn");
  }
  await page.waitForSelector("#shareBackdrop:not(.hidden)", { timeout: 10000 });
  await page.waitForSelector("#shareCodePill, .share-code-pill", { timeout: 8000 });
  await page.waitForTimeout(500);
  await shot(page, "share-code-sheet-mobile.png");
  await ctx.close();
}

await browser.close();
console.log("done");
