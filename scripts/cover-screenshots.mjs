/**
 * Mobile screenshots for trip cover + settings PFP.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";

async function signIn(page) {
  await page.goto(`${BASE}/app/auth`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    try {
      localStorage.clear();
      localStorage.setItem(
        "travis_demo_v2",
        JSON.stringify({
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
        }),
      );
    } catch {}
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.locator('input[autocomplete="name"]').fill("Arik");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL(/\/app/);
  await page.waitForTimeout(700);
  // Ensure splash skipped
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
  await page.waitForTimeout(500);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

try {
  await signIn(page);

  // 1) Trip card with Madrid cover
  await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  await page.waitForSelector('img[src*="madrid-wedding-cover"]', { timeout: 8000 });
  await page.screenshot({ path: `${OUT}/trip-card-cover-mobile.png` });
  console.log("wrote trip-card-cover-mobile.png");

  // 2) New Trip cover step
  await page.goto(`${BASE}/app/create`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Use Madrid sample" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForTimeout(500);
  // Quiz → Continue until Travelers
  for (let i = 0; i < 4; i++) {
    if (await page.getByText("Travelers", { exact: true }).count()) break;
    const cont = page.getByRole("button", { name: "Continue", exact: true });
    if (await cont.count()) {
      await cont.click();
      await page.waitForTimeout(400);
    } else break;
  }
  // Travelers → Continue to cover
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByText("Trip cover", { exact: true }).first().waitFor({ timeout: 5000 });
  // Wait for auto-generate shimmer to finish
  await page.waitForTimeout(1100);
  await page.getByText("Travis creates a custom cover from your trip details").waitFor({ timeout: 5000 });
  await page.screenshot({ path: `${OUT}/new-trip-cover-step-mobile.png` });
  console.log("wrote new-trip-cover-step-mobile.png");

  // 3) Settings PFP
  await page.goto(`${BASE}/app/auth`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  await page.getByText("Profile photo", { exact: true }).waitFor({ timeout: 5000 });
  await page.screenshot({ path: `${OUT}/settings-pfp-mobile.png` });
  console.log("wrote settings-pfp-mobile.png");
} finally {
  await browser.close();
}
console.log("done");
