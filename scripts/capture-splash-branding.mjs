/**
 * Capture /plan splash with Travis brand mark (mobile + desktop).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";

async function capture(viewport, name) {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    isMobile: viewport.width < 600,
    hasTouch: viewport.width < 600,
  });
  const page = await ctx.newPage();

  await page.addInitScript(() => {
    try {
      localStorage.removeItem("travis_profile");
      localStorage.removeItem("travis_ui_state");
    } catch {}
  });

  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    const splash = document.getElementById("splash");
    if (!splash) return;
    splash.classList.remove("hidden", "leaving");
    // Freeze on splash: block auto-close timers from playSplash
    const id = window.setTimeout(() => {}, 0);
    for (let i = 0; i <= id + 50; i++) window.clearTimeout(i);
    // Force footer animations visible for the shot
    document.querySelectorAll(".splash-badge, .splash-kicker, .splash-rm, .splash-tagline, .splash-brand, .splash-hint")
      .forEach((el) => {
        el.style.opacity = "1";
        el.style.animation = "none";
        el.style.transform = "none";
        el.style.filter = "none";
      });
  });
  // Let video/poster settle
  await page.waitForTimeout(900);
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
  await browser.close();
}

await capture({ width: 390, height: 844 }, "splash-travis-brand-mobile-390x844.png");
await capture({ width: 1280, height: 800 }, "splash-travis-brand-desktop-1280x800.png");
