/**
 * Mobile (390×844) dark-mode verification for Travis chat drawer:
 * - chat input computed font-size >= 16px
 * - background scroll locked while open (body position fixed, scrollY stable)
 * - scroll restored on close
 * - screenshot of open drawer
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
await page.waitForTimeout(600);

// Scroll the page so we can verify restore
await page.evaluate(() => window.scrollTo(0, 420));
await page.waitForTimeout(200);
const scrollBefore = await page.evaluate(() => window.scrollY || 0);
if (scrollBefore < 100) {
  throw new Error(`Expected page scrolled before open, got scrollY=${scrollBefore}`);
}

await page.locator("button.bnav-travis[data-open-travis]").click({ force: true });
await page.waitForSelector("#travisSheet:not(.hidden)", { timeout: 8000 });
await page.waitForTimeout(350);

const openState = await page.evaluate(() => {
  const input = document.getElementById("travisInput");
  const sheet = document.getElementById("travisSheet");
  const backdrop = document.getElementById("travisBackdrop");
  const closeBtn = document.getElementById("travisCloseBtn");
  const grab = sheet?.querySelector(".travis-sheet-grab");
  const body = document.body;
  const cs = input ? getComputedStyle(input) : null;
  const sheetCs = sheet ? getComputedStyle(sheet) : null;
  const bdCs = backdrop ? getComputedStyle(backdrop) : null;
  const fontSize = cs ? parseFloat(cs.fontSize) : 0;
  const closeSvg = closeBtn?.querySelector("svg");
  return {
    fontSize,
    bodyPosition: body.style.position,
    bodyTop: body.style.top,
    bodyOverflow: body.style.overflow,
    htmlOverscroll: document.documentElement.style.overscrollBehavior,
    scrollY: window.scrollY || 0,
    sheetTop: sheet?.style.top || "",
    sheetHeight: sheet?.style.height || "",
    sheetHidden: sheet?.classList.contains("hidden") ?? true,
    inputFocused: document.activeElement === input,
    sheetRadius: sheetCs?.borderRadius || "",
    sheetBg: sheetCs?.backgroundColor || "",
    backdropBg: bdCs?.backgroundColor || "",
    grabDisplay: grab ? getComputedStyle(grab).display : "absent",
    closeAria: closeBtn?.getAttribute("aria-label") || "",
    closeHasSvg: !!closeSvg,
  };
});

console.log("openState", JSON.stringify(openState, null, 2));

if (!(openState.fontSize >= 16)) {
  throw new Error(`Chat input font-size must be >= 16px, got ${openState.fontSize}`);
}
if (openState.sheetRadius && openState.sheetRadius !== "0px") {
  throw new Error(`Mobile Travis sheet must be edge-to-edge (radius 0), got ${openState.sheetRadius}`);
}
if (openState.grabDisplay !== "none" && openState.grabDisplay !== "absent") {
  throw new Error(`Mobile Travis grab handle must be hidden, got display=${openState.grabDisplay}`);
}
if (openState.closeAria !== "Close" || !openState.closeHasSvg) {
  throw new Error(
    `Travis close must be SVG with aria-label=Close (aria=${openState.closeAria}, svg=${openState.closeHasSvg})`,
  );
}
{
  const opaque = (c) => {
    const m = String(c || "").match(/rgba?\(([^)]+)\)/i);
    if (!m) return false;
    const parts = m[1].split(",").map((p) => p.trim());
    if (parts.length < 3) return false;
    if (parts.length === 3) return true;
    return Number(parts[3]) >= 0.98;
  };
  if (!opaque(openState.sheetBg)) {
    throw new Error(`Travis sheet background must be opaque, got ${openState.sheetBg}`);
  }
  if (!opaque(openState.backdropBg)) {
    throw new Error(`Travis backdrop must be opaque on mobile, got ${openState.backdropBg}`);
  }
}
if (openState.bodyPosition !== "fixed") {
  throw new Error(`Expected body position:fixed while open, got ${openState.bodyPosition}`);
}
if (!openState.bodyTop.startsWith("-")) {
  throw new Error(`Expected body top:-${scrollBefore}px, got ${openState.bodyTop}`);
}
if (openState.scrollY !== 0) {
  // With position:fixed, browsers typically report scrollY 0
  console.log("note: scrollY while locked is", openState.scrollY);
}
if (!openState.inputFocused) {
  throw new Error("Chat input should auto-focus on open so the keyboard can appear");
}
const placeholder = await page.evaluate(
  () => document.getElementById("travisInput")?.getAttribute("placeholder") || "",
);
if (placeholder !== "Ask Travis anything") {
  throw new Error(`Expected placeholder "Ask Travis anything", got "${placeholder}"`);
}

const shotPath = join(OUT, "travis-chat-drawer-mobile-dark.png");
await page.screenshot({ path: shotPath, fullPage: false });
console.log("wrote", shotPath);

await page.locator("#travisCloseBtn").click({ force: true });
await page.waitForFunction(
  () => document.getElementById("travisSheet")?.classList.contains("hidden"),
  null,
  { timeout: 8000 },
);
await page.waitForTimeout(400);

const closeState = await page.evaluate(() => ({
  bodyPosition: document.body.style.position,
  bodyTop: document.body.style.top,
  bodyOverflow: document.body.style.overflow,
  scrollY: window.scrollY || 0,
  sheetHidden: document.getElementById("travisSheet")?.classList.contains("hidden"),
}));

console.log("closeState", JSON.stringify(closeState, null, 2));
console.log("scrollBefore", scrollBefore);

if (!closeState.sheetHidden) {
  throw new Error("Travis sheet should be hidden after close");
}
if (closeState.bodyPosition === "fixed") {
  throw new Error("Body should not remain position:fixed after close");
}
const delta = Math.abs((closeState.scrollY || 0) - scrollBefore);
if (delta > 2) {
  throw new Error(
    `Scroll should restore near ${scrollBefore}, got ${closeState.scrollY} (delta ${delta})`,
  );
}

// Attempt background scroll while open again — should stay locked
await page.locator("button.bnav-travis[data-open-travis]").click({ force: true });
await page.waitForSelector("#travisSheet:not(.hidden)", { timeout: 8000 });
const lockedY = await page.evaluate(() => {
  const y0 = window.scrollY || 0;
  window.scrollTo(0, y0 + 200);
  return { y0, y1: window.scrollY || 0, bodyPosition: document.body.style.position };
});
console.log("scrollAttemptWhileOpen", JSON.stringify(lockedY));
if (lockedY.bodyPosition !== "fixed") {
  throw new Error("Body lock lost on second open");
}
if (lockedY.y1 !== lockedY.y0) {
  throw new Error(`Background scroll moved while open: ${lockedY.y0} -> ${lockedY.y1}`);
}

await page.locator("#travisCloseBtn").click({ force: true });
await page.waitForFunction(
  () => document.getElementById("travisSheet")?.classList.contains("hidden"),
  null,
  { timeout: 8000 },
);

console.log("OK: Travis chat mobile lock verified");
await browser.close();
