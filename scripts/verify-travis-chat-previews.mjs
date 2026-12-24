/**
 * Mobile (390×844) dark-mode: Travis chat preview cards for chips.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  colorScheme: "dark",
});
const page = await ctx.newPage();

await page.goto(`${base}?profile=Arik&tab=explore&explore=flights`, {
  waitUntil: "domcontentloaded",
});
await page.evaluate(() => {
  document.getElementById("splash")?.classList.add("hidden");
  document.getElementById("splash")?.remove();
  try {
    localStorage.setItem("travis_profile", "Arik");
    localStorage.setItem("travis_theme", "dark");
  } catch {}
  document.documentElement.setAttribute("data-theme", "dark");
  document.getElementById("pickerOverlay")?.classList.add("hidden");
});
await page.waitForSelector("#flightsList, #exploreTabs", { timeout: 15000 });
await page.waitForTimeout(500);

await page.locator("button.bnav-travis[data-open-travis]").click({ force: true });
await page.waitForFunction(
  () => !document.getElementById("travisSheet")?.classList.contains("hidden"),
  null,
  { timeout: 8000 },
);

async function overflowOk() {
  return page.evaluate(() => {
    const sheet = document.getElementById("travisSheet");
    const msgs = document.getElementById("travisMsgs");
    if (!sheet || !msgs) return { ok: false, reason: "missing nodes" };
    const sheetOverflow = sheet.scrollWidth - sheet.clientWidth;
    const msgsOverflow = msgs.scrollWidth - msgs.clientWidth;
    const cards = [...msgs.querySelectorAll(".travis-prev")];
    const cardOverflow = cards.some((c) => c.scrollWidth - c.clientWidth > 1);
    return {
      ok: sheetOverflow <= 1 && msgsOverflow <= 1 && !cardOverflow,
      sheetOverflow,
      msgsOverflow,
      cardCount: cards.length,
    };
  });
}

await page.getByRole("button", { name: "Cheapest nonstop flight" }).click();
await page.waitForSelector(".travis-prev[data-jump-flight]", { timeout: 8000 });
const flightCards = await page.locator(".travis-prev[data-jump-flight]").count();
if (flightCards < 1 || flightCards > 3) {
  throw new Error(`Expected 1–3 flight preview cards, got ${flightCards}`);
}
const flightText = await page.locator(".travis-msg.bot.has-prev").last().innerText();
if (!/TLV/.test(flightText) || !/MAD/.test(flightText)) {
  throw new Error("Flight preview missing TLV ⇄ MAD");
}
if (!/Nonstop/i.test(flightText)) {
  throw new Error("Flight preview missing Nonstop tag");
}
const flightOverflow = await overflowOk();
console.log("flightOverflow", flightOverflow);
if (!flightOverflow.ok) {
  throw new Error(`Horizontal overflow after flight chip: ${JSON.stringify(flightOverflow)}`);
}

await page.getByRole("button", { name: "Best stay for 7 near Chueca" }).click();
await page.waitForSelector(".travis-prev[data-jump-stay]", { timeout: 8000 });
const stayCards = await page.locator(".travis-msg.bot.has-prev").last().locator(".travis-prev[data-jump-stay]").count();
if (stayCards < 1 || stayCards > 3) {
  throw new Error(`Expected 1–3 stay preview cards, got ${stayCards}`);
}
const stayOverflow = await overflowOk();
console.log("stayOverflow", stayOverflow);
if (!stayOverflow.ok) {
  throw new Error(`Horizontal overflow after stay chip: ${JSON.stringify(stayOverflow)}`);
}

// Scroll messages so both replies' cards are visible for the screenshot
await page.evaluate(() => {
  const el = document.getElementById("travisMsgs");
  if (el) el.scrollTop = el.scrollHeight;
});
await page.waitForTimeout(250);

const shotPath = join(OUT, "travis-chat-previews-mobile-dark.png");
await page.screenshot({ path: shotPath, fullPage: false });
console.log("wrote", shotPath);

console.log("OK: Travis chat preview cards verified");
await browser.close();
