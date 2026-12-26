/**
 * Verify Join trip modal: muted ASCII placeholder, flush bottom sheet,
 * in-field Paste button (clipboard fill + graceful denial).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3010";

let failed = 0;
function fail(msg) {
  console.error("FAIL:", msg);
  failed += 1;
}
function ok(msg) {
  console.log("ok  ", msg);
}

async function openPlanJoin(page) {
  await page.goto(`${BASE}/plan/?profile=Arik&tab=explore`, {
    waitUntil: "domcontentloaded",
  });
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForTimeout(400);
  const pill = page.locator("#tripSwPill");
  if (await pill.isVisible().catch(() => false)) await pill.click();
  else await page.locator("[data-trip-sw-trigger]:visible").first().click();
  await page.waitForSelector("#tripSwBackdrop:not(.hidden)", { timeout: 8000 });
  await page.locator("[data-trip-sw-join]").first().click();
  await page.waitForSelector("#joinCodeBackdrop:not(.hidden)", { timeout: 8000 });
  await page.waitForTimeout(200);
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
  await page.waitForTimeout(400);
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

async function openAppJoin(page) {
  // Prefer deep-link so empty/header CTA label differences ("Join" vs "Join with code") don't matter.
  await page.goto(`${BASE}/app?join=1`, { waitUntil: "networkidle" });
  await page.waitForSelector('[role="dialog"][aria-modal="true"]', { timeout: 10000 });
  await page.waitForTimeout(200);
}

async function assertModalChrome(page, { sheetSel, inputSel, pasteSel, label, pasteIsPlaywright = false }) {
  const pasteHandle = pasteIsPlaywright
    ? await page.getByRole("button", { name: "Paste", exact: true }).elementHandle()
    : null;
  const m = await page.evaluate(
    ({ sheetSel, inputSel, pasteSel, pasteEl }) => {
      const sheet = document.querySelector(sheetSel);
      const input = document.querySelector(inputSel);
      const paste = pasteEl || document.querySelector(pasteSel);
      if (!sheet || !input || !paste) return null;
      const sr = sheet.getBoundingClientRect();
      const ir = input.getBoundingClientRect();
      const pr = paste.getBoundingClientRect();
      const vh = window.innerHeight;
      const cs = getComputedStyle(sheet);
      const ph = getComputedStyle(input, "::placeholder");
      return {
        sheetBottomGap: Math.round(vh - sr.bottom),
        sheetLeft: Math.round(sr.left),
        sheetRightGap: Math.round(window.innerWidth - sr.right),
        paddingBottom: cs.paddingBottom,
        borderTopLeftRadius: cs.borderTopLeftRadius,
        borderBottomLeftRadius: cs.borderBottomLeftRadius,
        placeholder: input.getAttribute("placeholder"),
        value: input.value,
        placeholderColor: ph.color,
        pasteText: (paste.textContent || "").trim(),
        pasteInside:
          pr.left >= ir.left - 1 &&
          pr.right <= ir.right + 1 &&
          pr.top >= ir.top - 2 &&
          pr.bottom <= ir.bottom + 2,
        inputPadRight: getComputedStyle(input).paddingRight,
      };
    },
    { sheetSel, inputSel, pasteSel, pasteEl: pasteHandle },
  );
  if (!m) return fail(`${label}: missing sheet/input/paste`);

  const titleText = await page.evaluate((sheetSel) => {
    const sheet = document.querySelector(sheetSel);
    if (!sheet) return "";
    const titled = sheet.querySelector("[id]")?.closest("[aria-labelledby]") || sheet;
    const id = titled.getAttribute?.("aria-labelledby");
    const el = (id && document.getElementById(id)) || sheet.querySelector("p, h1, h2, h3");
    return (el?.textContent || "").trim();
  }, sheetSel);
  if (titleText !== "Paste a code or link") {
    fail(`${label}: heading ${JSON.stringify(titleText)}`);
  } else {
    ok(`${label}: heading Paste a code or link`);
  }

  if (m.placeholder !== "mad-9k4x7p2q") fail(`${label}: bad placeholder ${m.placeholder}`);
  else if ([...m.placeholder].some((c) => c.charCodeAt(0) === 0xd7)) fail(`${label}: × in placeholder`);
  else ok(`${label}: placeholder ASCII mad-9k4x7p2q`);

  if (m.value !== "") fail(`${label}: pre-filled value`);
  else ok(`${label}: empty value`);

  if (m.sheetBottomGap > 2) fail(`${label}: bottom gap ${m.sheetBottomGap}`);
  else ok(`${label}: flush bottom`);

  if (m.sheetLeft > 2 || m.sheetRightGap > 2) fail(`${label}: not full-bleed`);
  else ok(`${label}: full-bleed`);

  if (parseFloat(m.paddingBottom) < 24) fail(`${label}: padding-bottom ${m.paddingBottom}`);
  else ok(`${label}: padding-bottom ${m.paddingBottom}`);

  if (m.borderTopLeftRadius !== "20px") fail(`${label}: top radius ${m.borderTopLeftRadius}`);
  else ok(`${label}: top radius 20px`);

  if (m.pasteText !== "Paste") fail(`${label}: paste label ${m.pasteText}`);
  else ok(`${label}: Paste button present`);

  if (!m.pasteInside) fail(`${label}: Paste not inside input`);
  else ok(`${label}: Paste inside input`);

  if (parseFloat(m.inputPadRight) < 48) fail(`${label}: input pad-right ${m.inputPadRight}`);
  else ok(`${label}: input pad-right ${m.inputPadRight}`);
}

async function assertPasteFlow(page, { pasteClick, inputSel, label }) {
  await page.evaluate(async () => {
    await navigator.clipboard.writeText("  mad-9k4x7p2q  ");
  });
  await pasteClick();
  await page.waitForTimeout(150);
  const value = await page.inputValue(inputSel);
  if (value !== "mad-9k4x7p2q") fail(`${label}: paste fill got ${JSON.stringify(value)}`);
  else ok(`${label}: Paste fills trimmed clipboard`);

  // Deny clipboard and ensure no crash + focus retained
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        readText: async () => {
          throw new Error("denied");
        },
      },
    });
  });
  await page.fill(inputSel, "");
  await pasteClick();
  await page.waitForTimeout(150);
  const focused = await page.evaluate(
    (sel) => document.activeElement === document.querySelector(sel),
    inputSel,
  );
  if (!focused) fail(`${label}: input not focused after clipboard deny`);
  else ok(`${label}: clipboard deny focuses input`);
}

const browser = await chromium.launch({ headless: true });

for (const theme of ["light", "dark"]) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: theme,
    isMobile: true,
    hasTouch: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();

  await openPlanJoin(page);
  await page.evaluate((t) => {
    document.documentElement.setAttribute("data-theme", t);
  }, theme);
  await page.waitForTimeout(80);
  await assertModalChrome(page, {
    sheetSel: "#joinCodeSheet",
    inputSel: "#joinCodeInput",
    pasteSel: "#joinCodePaste",
    label: `/plan ${theme}`,
  });
  await assertPasteFlow(page, {
    pasteClick: () => page.locator("#joinCodePaste").click(),
    inputSel: "#joinCodeInput",
    label: `/plan ${theme}`,
  });
  // reopen clean for screenshot
  await page.evaluate(() => {
    document.getElementById("joinCodeBackdrop")?.classList.add("hidden");
  });
  await openPlanJoin(page);
  await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
  await page.screenshot({ path: join(OUT, `join-modal-plan-${theme}.png`), fullPage: false });
  console.log("wrote", join(OUT, `join-modal-plan-${theme}.png`));
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: "light",
    isMobile: true,
    hasTouch: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  await signIn(page);
  await openAppJoin(page);
  await assertModalChrome(page, {
    sheetSel: '[role="dialog"][aria-modal="true"]',
    inputSel: '[role="dialog"][aria-modal="true"] input',
    pasteSel: "",
    pasteIsPlaywright: true,
    label: "/app light",
  });
  await assertPasteFlow(page, {
    pasteClick: () => page.getByRole("button", { name: "Paste", exact: true }).click(),
    inputSel: '[role="dialog"][aria-modal="true"] input',
    label: "/app light",
  });
  await openAppJoin(page);
  await page.screenshot({ path: join(OUT, "join-modal-app-light.png"), fullPage: false });
  console.log("wrote", join(OUT, "join-modal-app-light.png"));
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: "dark",
    isMobile: true,
    hasTouch: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  await signIn(page);
  await page.evaluate(() => {
    document.documentElement.classList.add("dark");
    document.documentElement.setAttribute("data-theme", "dark");
  });
  await openAppJoin(page);
  await page.evaluate(() => {
    document.documentElement.classList.add("dark");
    document.documentElement.setAttribute("data-theme", "dark");
  });
  await assertModalChrome(page, {
    sheetSel: '[role="dialog"][aria-modal="true"]',
    inputSel: '[role="dialog"][aria-modal="true"] input',
    pasteSel: "",
    pasteIsPlaywright: true,
    label: "/app dark",
  });
  await page.screenshot({ path: join(OUT, "join-modal-app-dark.png"), fullPage: false });
  console.log("wrote", join(OUT, "join-modal-app-dark.png"));
  await ctx.close();
}

await browser.close();
if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nJoin trip modal verification passed");
