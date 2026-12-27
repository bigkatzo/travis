/**
 * Mobile screenshot of the settings-sheet Edit Traveler sub-step.
 */
import { chromium } from "playwright";
import { mkdir } from "fs/promises";

const BASE = process.env.TRAVIS_BASE || "http://127.0.0.1:3000";
const OUT = "/opt/cursor/artifacts";

async function dismissChrome(page) {
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForTimeout(250);
}

async function waitForServer(url, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.ok || (res.status >= 300 && res.status < 500)) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server not ready: ${url}`);
}

async function capture(theme) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: theme === "dark" ? "dark" : "light",
  });
  await context.addInitScript((t) => {
    try {
      localStorage.setItem("travis_theme", t);
      localStorage.setItem("travis_profile", "Arik");
      localStorage.removeItem("travis_ui_state");
    } catch {}
    document.documentElement.setAttribute("data-theme", t);
  }, theme);

  const page = await context.newPage();
  await page.goto(`${BASE}/plan/?profile=Arik&tab=explore`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.waitForTimeout(700);
  await dismissChrome(page);
  await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);

  await page.locator("#openPickerBtn").click({ force: true });
  await page.locator("#sheetContent .set-title").waitFor({ state: "visible", timeout: 10000 });
  await page.waitForTimeout(300);

  // Scroll to travelers and open edit on the first roster pencil.
  await page.locator("#setTravelersSec").scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const editBtn = page.locator("#setTravelersSec [data-roster-edit]").first();
  await editBtn.waitFor({ state: "visible", timeout: 8000 });
  await editBtn.click();

  await page.locator("#sheetContent .traveler-form-step").waitFor({ state: "visible", timeout: 8000 });
  await page.locator("#tfBack").waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(400);

  const metrics = await page.evaluate(() => {
    const sheet = document.getElementById("sheetContent");
    const form = document.querySelector("#sheetContent .traveler-form-step");
    const input = form?.querySelector('input[name="name"]');
    const back = document.getElementById("tfBack");
    const close = document.getElementById("closeSheetBtn");
    const title = document.getElementById("tfStepTitle");
    const cs = input ? getComputedStyle(input) : null;
    return {
      scrollTop: sheet?.scrollTop ?? null,
      formTop: form?.getBoundingClientRect().top ?? null,
      sheetTop: sheet?.getBoundingClientRect().top ?? null,
      inputFont: cs?.fontSize || null,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      hasBack: !!back,
      hasClose: !!close,
      title: title?.textContent?.trim() || "",
      sheetWidth: sheet?.getBoundingClientRect().width ?? null,
    };
  });

  if (metrics.scrollTop !== 0) throw new Error(`Expected scrollTop 0, got ${metrics.scrollTop}`);
  if (!metrics.hasBack || !metrics.hasClose) throw new Error("Missing Back or Close on Edit Traveler step");
  if (metrics.inputFont !== "16px") throw new Error(`Expected 16px input font, got ${metrics.inputFont}`);
  if (metrics.overflowX) throw new Error("Horizontal overflow detected");
  if (metrics.formTop == null || metrics.sheetTop == null || metrics.formTop > metrics.sheetTop + 220) {
    throw new Error(`Edit form not near top of sheet: formTop=${metrics.formTop} sheetTop=${metrics.sheetTop}`);
  }

  const out = `${OUT}/edit-traveler-step-mobile-${theme}.png`;
  await page.screenshot({ path: out, fullPage: false });
  console.log(JSON.stringify({ theme, out, metrics }, null, 2));
  await browser.close();
  return out;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  await waitForServer(`${BASE}/plan/`);
  await capture("light");
  await capture("dark");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
