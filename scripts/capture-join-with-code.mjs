/**
 * Capture Join with code UI on /plan and /app (light + dark), and verify navigation.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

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
  await page.waitForTimeout(500);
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
}

async function openPlanJoin(page) {
  await page.goto(`${BASE}/plan/?profile=Arik&tab=explore`, {
    waitUntil: "domcontentloaded",
  });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForTimeout(500);
  // Prefer the mobile header pill; rail trigger is desktop-only / often hidden.
  const pill = page.locator("#tripSwPill");
  const rail = page.locator("#tripSwRailBtn");
  if (await pill.isVisible().catch(() => false)) await pill.click();
  else if (await rail.isVisible().catch(() => false)) await rail.click();
  else await page.locator("[data-trip-sw-trigger]:visible").first().click();
  await page.waitForSelector("#tripSwBackdrop:not(.hidden)", { timeout: 8000 });
  await page.locator("[data-trip-sw-join]").first().click();
  await page.waitForSelector("#joinCodeBackdrop:not(.hidden)", { timeout: 8000 });
  await page.waitForTimeout(250);
}

async function openAppJoin(page) {
  await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  const joinBtn = page.getByRole("button", { name: "Join with code" }).first();
  await joinBtn.click();
  await page.waitForSelector('[role="dialog"][aria-modal="true"]', { timeout: 8000 });
  await page.waitForTimeout(200);
}

const browser = await chromium.launch({ headless: true });

// --- /plan light ---
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "light",
  });
  const page = await ctx.newPage();
  await openPlanJoin(page);
  // Assert no native prompt
  const promptUsed = await page.evaluate(() => typeof window.__joinPromptHit === "boolean" && window.__joinPromptHit);
  if (promptUsed) throw new Error("window.prompt was used");
  await shot(page, "join_plan_modal_light.png");

  // code input navigates
  await page.fill("#joinCodeInput", "mad-9k4x7p2q");
  await page.click("#joinCodeSubmit");
  await page.waitForURL(/\/t\/mad-9k4x7p2q/, { timeout: 10000 });
  console.log("plan code →", page.url());

  // full link
  await openPlanJoin(page);
  await page.fill("#joinCodeInput", "https://travis.run/t/mad-9k4x7p2q");
  await page.click("#joinCodeSubmit");
  await page.waitForURL(/\/t\/mad-9k4x7p2q/, { timeout: 10000 });
  console.log("plan link →", page.url());
  await ctx.close();
}

// --- /plan dark ---
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem("travis_theme", "dark");
      document.documentElement.setAttribute("data-theme", "dark");
    } catch {}
  });
  await openPlanJoin(page);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await page.waitForTimeout(150);
  await shot(page, "join_plan_modal_dark.png");
  await ctx.close();
}

// --- /plan desktop ---
{
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    colorScheme: "light",
  });
  const page = await ctx.newPage();
  await openPlanJoin(page);
  await shot(page, "join_plan_modal_desktop.png");
  await ctx.close();
}

// --- /app light + dark + nav tests ---
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "light",
  });
  const page = await ctx.newPage();
  await signIn(page);
  // ensure at least one trip so header Join shows (seed may create Madrid)
  await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  // If empty, open via empty-state Join with code
  const joinCount = await page.getByRole("button", { name: "Join with code" }).count();
  if (!joinCount) throw new Error("Join with code button missing on /app");
  await openAppJoin(page);
  await shot(page, "join_app_modal_light.png");

  await page.fill('input[placeholder="mad-9k4x7p2q"]', "mad-9k4x7p2q");
  await page.getByRole("button", { name: "Join trip" }).click();
  await page.waitForURL(/\/t\/mad-9k4x7p2q/, { timeout: 10000 });
  console.log("app code →", page.url());

  await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(600);
  await openAppJoin(page);
  await page.fill('input[placeholder="mad-9k4x7p2q"]', "https://travis.run/t/mad-9k4x7p2q");
  await page.getByRole("button", { name: "Join trip" }).click();
  await page.waitForURL(/\/t\/mad-9k4x7p2q/, { timeout: 10000 });
  console.log("app link →", page.url());
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
  });
  const page = await ctx.newPage();
  await signIn(page);
  await page.evaluate(() => {
    document.documentElement.classList.add("dark");
    document.documentElement.setAttribute("data-theme", "dark");
  });
  await openAppJoin(page);
  await shot(page, "join_app_modal_dark.png");
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    colorScheme: "light",
  });
  const page = await ctx.newPage();
  await signIn(page);
  await openAppJoin(page);
  await shot(page, "join_app_modal_desktop.png");
  await ctx.close();
}

await browser.close();
console.log("done");
