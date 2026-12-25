/**
 * Capture Unslop UI screenshots at mobile + desktop viewports.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";

async function seedApp(page) {
  await page.goto(`${BASE}/app/auth`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    try {
      localStorage.setItem("travis_demo_v2", JSON.stringify({
        version: 1,
        mode: "demo",
        currentUserId: null,
        profiles: [],
        trips: [],
        members: [],
        invites: [],
        options: [],
        votes: [],
        notes: [],
        preferences: [],
        assistantMessages: [],
        expenses: [],
        settlements: [],
        missions: [],
        activity: [],
        splashSeenAt: new Date().toISOString(),
      }));
    } catch {}
  });
  await page.reload({ waitUntil: "networkidle" });
  const name = page.locator('input[autocomplete="name"]');
  if (await name.count()) {
    await name.fill("Arik");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForURL(/\/app/);
  }
  await page.waitForTimeout(600);
}

async function shot(page, path) {
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

async function runViewport(browser, { w, h, suffix }) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await seedApp(page);

  await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  // Dismiss splash if still showing
  await page.evaluate(() => {
    try {
      const raw = localStorage.getItem("travis_demo_v2");
      if (!raw) return;
      const s = JSON.parse(raw);
      s.splashSeenAt = new Date().toISOString();
      localStorage.setItem("travis_demo_v2", JSON.stringify(s));
    } catch {}
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  await shot(page, `${OUT}/unslop-app-${suffix}.png`);

  await page.goto(`${BASE}/app/create`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  // Seed sample and advance to travelers for iOS grouped form shot
  const sampleBtn = page.getByRole("button", { name: "Use Madrid sample" });
  if (await sampleBtn.count()) {
    await sampleBtn.click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForTimeout(500);
    // Quiz step may appear; continue through to travelers if present
    for (let i = 0; i < 3; i++) {
      const travelersHeading = page.getByText("Travelers", { exact: true });
      if (await travelersHeading.count()) break;
      const cont = page.getByRole("button", { name: "Continue", exact: true });
      if (await cont.count()) {
        await cont.click();
        await page.waitForTimeout(400);
      } else break;
    }
  }
  await page.waitForTimeout(300);
  await shot(page, `${OUT}/unslop-form-${suffix}.png`);

  await page.goto(`${BASE}/plan/index.html?profile=Arik&tab=explore&explore=flights`, {
    waitUntil: "domcontentloaded",
  });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    try {
      localStorage.setItem("travis_profile", "Arik");
      localStorage.setItem("travis_theme", "light");
    } catch {}
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForTimeout(700);
  await shot(page, `${OUT}/unslop-plan-${suffix}.png`);

  // Settings sheet (grouped form) on plan for desktop evidence
  if (suffix === "desktop") {
    await page.locator("#settingsBtn, [data-open-settings], button:has-text('Settings')").first().click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(400);
  }

  await page.close();
}

const browser = await chromium.launch({ headless: true });
try {
  await runViewport(browser, { w: 390, h: 844, suffix: "mobile" });
  await runViewport(browser, { w: 1440, h: 900, suffix: "desktop" });
} finally {
  await browser.close();
}
console.log("done");
