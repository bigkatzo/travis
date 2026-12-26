/**
 * Full mobile/desktop verification for header clearance, votes hydration,
 * currency picker, flight modal, and key interactive flows.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const ARTIFACTS = process.env.ARTIFACTS_DIR || "/opt/cursor/artifacts";
fs.mkdirSync(ARTIFACTS, { recursive: true });

const failures = [];
const notes = [];
function fail(msg) { failures.push(msg); console.error("FAIL:", msg); }
function ok(msg) { notes.push(msg); console.log("OK:", msg); }

async function dismissOverlays(page) {
  await page.evaluate(() => {
    try { localStorage.setItem("travis_profile", "Arik"); } catch {}
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
}

async function measureClearance(page, cardSel, label, { maxDeadGap = 40, contentSel = null } = {}) {
  const data = await page.evaluate(({ sel, contentSel: csel }) => {
    if (typeof window.__syncPlanChromeMetrics === "function") window.__syncPlanChromeMetrics();
    const header = document.getElementById("planChrome");
    const hdr = header?.getBoundingClientRect();
    const card = document.querySelector(sel);
    const content = csel ? document.querySelector(csel) : card;
    const cr = card?.getBoundingClientRect();
    const ctr = content?.getBoundingClientRect();
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    // Dead gap = blank space under sticky chrome before the first real content row
    // (hood pills / section title), not before a deep card.
    const gap = ctr && hdr ? Math.round(ctr.top - hdr.bottom) : null;
    return {
      headerBottom: hdr ? Math.round(hdr.bottom) : null,
      cardTop: cr ? Math.round(cr.top) : null,
      contentTop: ctr ? Math.round(ctr.top) : null,
      cardFound: !!card,
      pad: getComputedStyle(document.documentElement).getPropertyValue("--plan-chrome-pad").trim(),
      overflow,
      gap,
    };
  }, { sel: cardSel, contentSel });
  if (!data.cardFound) fail(`${label}: no card for ${cardSel}`);
  else if (data.cardTop < data.headerBottom - 1) fail(`${label}: overlap cardTop=${data.cardTop} < hdr=${data.headerBottom}`);
  else if (data.gap != null && data.gap > maxDeadGap) fail(`${label}: dead gap ${data.gap}px between header and content`);
  else ok(`${label}: clear (gap=${data.gap}px, pad=${data.pad})`);
  // Negative gap means content starts inside the sticky chrome band (pin filters) — fine.
  if (data.overflow) fail(`${label}: horizontal overflow`);
  return data;
}

async function runViewport(browser, { width, height, isMobile, label: vpLabel }) {
  console.log(`\n======== ${vpLabel} ${width}x${height} ========`);
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: isMobile ? 2 : 1,
    isMobile,
    hasTouch: isMobile,
  });
  const page = await ctx.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const badNet = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("response", (r) => {
    const u = r.url();
    if (r.status() >= 400 && !/favicon|chrome-extension/.test(u)) badNet.push(`${r.status()} ${u}`);
  });

  const clickNav = async (nav) => {
    const sel = isMobile ? `.bnav-btn[data-nav="${nav}"]` : `.desk-rail-item[data-nav="${nav}"], .dnav-btn[data-nav="${nav}"]`;
    const loc = page.locator(sel).first();
    if (await loc.count()) await loc.click();
    else await page.locator(`[data-nav="${nav}"]`).last().click();
  };
  const clickExplore = async (tab) => {
    await page.locator(`#exploreTabs [data-explore="${tab}"]`).first().click();
  };

  const t0 = Date.now();
  await page.goto(`${BASE}/plan/index.html?profile=Arik&tab=explore&explore=flights&trip=rafa-maia-madrid-2027`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await dismissOverlays(page);

  let firstCardMs = null;
  for (let i = 0; i < 80; i++) {
    const n = await page.evaluate(() => document.querySelectorAll("#flightsList .fcard").length);
    if (n > 0) { firstCardMs = Date.now() - t0; break; }
    await page.waitForTimeout(25);
  }
  if (firstCardMs == null) fail(`${vpLabel}: no flight cards`);
  else ok(`${vpLabel}: first flight card in ${firstCardMs}ms`);

  await page.waitForTimeout(600);
  // Wait for votes hydrate (API or cache)
  await page.waitForFunction(() => {
    const v = window.__travisPlanState?.votes || {};
    return Object.keys(v).some((pid) => Object.values(v[pid] || {}).some((x) => x?.vote));
  }, { timeout: 10000 }).catch(() => {});

  await measureClearance(page, "#flightsList .fcard", `${vpLabel} Flights`, {
    contentSel: "#flightsList .fcard, #pinFiltersFlights .filter-row",
  });

  // Filter row: sort-wrap should shield pills; no manual refresh chrome
  const filt = await page.evaluate(() => {
    const refreshGone = !document.getElementById("refreshPricesBtn");
    const voted = document.getElementById("fltVotedOnlyBtn")?.getBoundingClientRect();
    const sort = document.getElementById("fltSort")?.getBoundingClientRect();
    const wrap = document.querySelector("#pinFiltersFlights .sort-wrap");
    const z = wrap ? getComputedStyle(wrap).zIndex : "0";
    if (!voted || !sort) return { refreshGone, ok: true, missing: true, z };
    const overlap = !(voted.right <= sort.left + 0.5 || sort.right <= voted.left + 0.5);
    return { refreshGone, overlap, z, votedR: Math.round(voted.right), sortL: Math.round(sort.left) };
  });
  if (!filt.refreshGone) fail(`${vpLabel}: refreshPricesBtn should be removed`);
  else if (filt.overlap && Number(filt.z) < 1) fail(`${vpLabel}: Voted/sort collide without sort-wrap shield`);
  else ok(`${vpLabel}: filter row ok (refreshGone, overlap=${!!filt.overlap}, z=${filt.z})`);

  if (isMobile) await page.screenshot({ path: path.join(ARTIFACTS, "fix-flights-mobile.png"), fullPage: false });

  // Flight modal
  await page.locator("#flightsList .fcard").first().click();
  await page.waitForTimeout(400);
  const sheetOpen = await page.evaluate(() => {
    const bd = document.getElementById("sheetBackdrop");
    return !!(bd && !bd.classList.contains("hidden") && document.querySelector("#sheetContent .sheet-title")?.textContent);
  });
  if (!sheetOpen) fail(`${vpLabel}: flight detail modal did not open`);
  else ok(`${vpLabel}: flight detail modal opens`);
  await page.locator("#closeSheetBtn").click({ timeout: 3000 }).catch(() => page.keyboard.press("Escape"));
  await page.waitForTimeout(200);

  await clickExplore("stays");
  await page.waitForTimeout(350);
  await measureClearance(page, "#staysGrid .card", `${vpLabel} Stays`, {
    contentSel: "#stayHoodPills, #explore-stays .hood-row, #staysGrid .card",
  });
  if (isMobile) await page.screenshot({ path: path.join(ARTIFACTS, "fix-stays-mobile.png"), fullPage: false });

  await clickExplore("activities");
  await page.waitForTimeout(350);
  await measureClearance(page, "#exploreActList .pick-card", `${vpLabel} Activities`, {
    contentSel: "#exploreActList .pick-card, #explore-activities .seg, #actSectionPills",
  });
  if (isMobile) await page.screenshot({ path: path.join(ARTIFACTS, "fix-activities-mobile.png"), fullPage: false });

  // Plan
  await clickNav("plan");
  await page.waitForTimeout(500);
  await measureClearance(page, "#view-plan .plan-head p, #view-plan .cal-day-card", `${vpLabel} Plan`);
  const planBits = await page.evaluate(() => {
    const dateVisible = [...document.querySelectorAll(".cal-edge-pick, .cal-edge-date")].some((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const painted =
        r.width > 8 &&
        r.height > 8 &&
        cs.opacity !== "0" &&
        cs.visibility !== "hidden" &&
        cs.display !== "none" &&
        cs.pointerEvents !== "none";
      return painted;
    });
    const whiteBox = (() => {
      const btn = document.querySelector(".cal-edge-ctrl.pre .cal-edge-btn");
      if (!btn) return false;
      const r = btn.getBoundingClientRect();
      // Probe just to the right of the button — a leaked date chrome paints a solid surface there.
      for (const dx of [12, 36, 64]) {
        const hit = document.elementFromPoint(r.right + dx, r.top + r.height / 2);
        if (!hit) continue;
        if (hit.matches?.(".cal-edge-date, .cal-edge-pick, input[type=date]")) return true;
        const cs = getComputedStyle(hit);
        const bg = cs.backgroundColor || "";
        const solid =
          /rgb\(255,\s*255,\s*255\)|#fff/i.test(bg) ||
          (/rgba?\(255,\s*255,\s*255,\s*([01]|0?\.\d+)\)/.test(bg) && !/,\s*0\)/.test(bg));
        if (solid && hit !== btn && !hit.contains?.(btn) && parseFloat(cs.borderRadius) >= 6) return true;
      }
      return false;
    })();
    const zeroBadges = [...document.querySelectorAll(".cal-count-badge")].filter((b) => b.textContent.trim() === "0").length;
    const darkWedding = [...document.querySelectorAll(".cal-preview.wedding")].some((el) => {
      const bg = getComputedStyle(el).backgroundColor;
      return /rgb\(31,\s*26,\s*23\)|#1f1a17/i.test(bg);
    });
    const pillBg = [...document.querySelectorAll(".cal-preview.wedding, .cal-preview.travel, .cal-preview.stay")].some((el) => {
      const br = getComputedStyle(el).borderRadius;
      const bg = getComputedStyle(el).backgroundColor;
      const opaque = bg && !/rgba?\(0,\s*0,\s*0,\s*0\)|transparent/i.test(bg) && !/rgba?\([^)]+,\s*0\)/.test(bg);
      return opaque && parseFloat(br) >= 6;
    });
    return { dateVisible, whiteBox, zeroBadges, darkWedding, pillBg };
  });
  if (planBits.dateVisible || planBits.whiteBox) fail(`${vpLabel}: empty date chrome still visible beside Pre-trip`);
  else ok(`${vpLabel}: no visible empty date input`);
  if (planBits.zeroBadges) fail(`${vpLabel}: ${planBits.zeroBadges} zero count bubbles`);
  else ok(`${vpLabel}: no 0 count bubbles`);
  if (planBits.darkWedding || planBits.pillBg) fail(`${vpLabel}: heavy calendar event pills still present`);
  else ok(`${vpLabel}: soft calendar event rows`);
  if (isMobile) await page.screenshot({ path: path.join(ARTIFACTS, "fix-plan-mobile.png"), fullPage: false });

  // Votes
  await clickNav("results");
  await page.waitForTimeout(700);
  await measureClearance(page, "#view-results .section-title, #rankList .rank-card, #rankList .empty", `${vpLabel} Votes`);
  const votes = await page.evaluate(() => {
    const sub = document.getElementById("votesSub")?.textContent || "";
    const share = document.getElementById("shareSummaryBtn")?.textContent?.trim();
    const tabs = [...document.querySelectorAll("#resTabPills [data-rtab]")].map((b) => b.dataset.rtab);
    const filtersInHeader = !document.getElementById("pinFiltersVotes")?.classList.contains("hidden")
      && document.getElementById("pinFiltersVotes")?.getBoundingClientRect().height > 10;
    const inline = !!document.getElementById("votesInlineFilters");
    const emptyVoted = (document.querySelector("#rankList .empty")?.textContent || "").includes("No voted options");
    const cards = document.querySelectorAll("#rankList .rank-card").length;
    const part = typeof window.getParticipation === "function" ? null : null;
    const peopleVoted = (() => {
      const m = sub.match(/(\d+)\s+of/);
      return m ? Number(m[1]) : -1;
    })();
    return { sub, share, tabs, filtersInHeader, inline, emptyVoted, cards, peopleVoted };
  });
  if (votes.peopleVoted < 2) fail(`${vpLabel}: expected ≥2 of 7 voted, got "${votes.sub}"`);
  else ok(`${vpLabel}: Votes sub="${votes.sub}"`);
  if (votes.emptyVoted && votes.cards === 0) fail(`${vpLabel}: stuck on empty Voted-only state`);
  else ok(`${vpLabel}: Votes list cards=${votes.cards}`);
  if (votes.filtersInHeader) fail(`${vpLabel}: Votes filters still in sticky header`);
  else ok(`${vpLabel}: Votes filters not in sticky header`);
  if (!votes.inline) fail(`${vpLabel}: Votes inline filters missing`);
  if (!votes.tabs.includes("activities")) fail(`${vpLabel}: Activities tab missing from Votes seg`);
  else ok(`${vpLabel}: Votes tabs=${votes.tabs.join(",")}`);
  if (votes.share !== "Share") fail(`${vpLabel}: Share button text is "${votes.share}"`);
  else ok(`${vpLabel}: Share button quiet label`);
  if (isMobile) await page.screenshot({ path: path.join(ARTIFACTS, "fix-votes-tab-mobile.png"), fullPage: false });

  // Vote button on Votes list
  const voteBtn = page.locator("#rankList [data-fvote], #rankList .vote-btns button, #rankList button[data-vote]").first();
  if (await voteBtn.count()) {
    await voteBtn.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(250);
    ok(`${vpLabel}: vote control clicked`);
  } else {
    notes.push(`${vpLabel}: no inline vote button found (ok if sheet-only)`);
  }

  // Tab
  await clickNav("tab");
  await page.waitForTimeout(400);
  await measureClearance(page, "#view-tab .section-title, #view-tab .tab-summary", `${vpLabel} Tab`);
  if (isMobile) await page.screenshot({ path: path.join(ARTIFACTS, "fix-tab-mobile.png"), fullPage: false });
  const addExp = page.locator("#addExpenseBtn, [data-add-expense], button:has-text('Add expense')").first();
  if (await addExp.count()) {
    await addExp.click();
    await page.waitForTimeout(350);
    const expOpen = await page.evaluate(() => {
      const bd = document.getElementById("sheetBackdrop") || document.querySelector(".sheet-backdrop:not(.hidden)");
      return !!(bd && !bd.classList.contains("hidden"));
    });
    if (!expOpen) fail(`${vpLabel}: Add expense sheet did not open`);
    else ok(`${vpLabel}: Add expense sheet opens`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
  } else {
    fail(`${vpLabel}: Add expense button missing`);
  }

  // Currency picker
  await clickNav("explore");
  await page.waitForTimeout(200);
  await page.evaluate(() => window.openCurrencyPicker?.());
  await page.waitForTimeout(300);
  const curr = await page.evaluate(() => {
    const sheet = document.getElementById("currReplaceSheet");
    const open = document.getElementById("currReplaceBackdrop") && !document.getElementById("currReplaceBackdrop").classList.contains("hidden");
    const search = sheet?.querySelector("input[type='search'], #currPickerSearch");
    const list = sheet?.querySelector(".curr-edit-list, .curr-picker-list, .curr-edit-row");
    const hint = (sheet?.querySelector(".curr-picker-hint")?.textContent || "").trim();
    const chips = [...(sheet?.querySelectorAll(".curr-chip") || [])].map((c) => (c.textContent || "").replace(/\s+/g, " ").trim());
    const onChips = [...(sheet?.querySelectorAll(".curr-chip.on") || [])].map((c) => c.getAttribute("data-toggle-curr"));
    const dupes = chips.filter((t) => /^([A-Z]{3})\s+\1$/.test(t));
    return { open, hasSearch: !!search, hasList: !!list, hint, chips: chips.length, onChips, dupes, chf: chips.find((t) => t.includes("CHF")) };
  });
  if (!curr.open) fail(`${vpLabel}: currency picker closed`);
  else ok(`${vpLabel}: currency picker open`);
  if (!curr.hasSearch) fail(`${vpLabel}: currency picker missing search`);
  else if (curr.hasList) fail(`${vpLabel}: currency picker still has row list`);
  else ok(`${vpLabel}: currency chip-only with search`);
  if (!/selected · tap to change/.test(curr.hint)) fail(`${vpLabel}: currency hint missing "selected · tap to change" (${curr.hint})`);
  if (curr.dupes.length) fail(`${vpLabel}: duplicate chips ${curr.dupes.join(",")}`);
  else ok(`${vpLabel}: CHF chip="${curr.chf}"`);
  if (isMobile) await page.screenshot({ path: path.join(ARTIFACTS, "fix-currencies-mobile.png"), fullPage: false });
  await page.evaluate(() => window.closeCurrencyPicker?.());

  // Other routes
  for (const route of ["/app", "/app/create", "/app/auth", "/t/mad-9k4x7p2q"]) {
    const res = await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(400);
    const status = res?.status() ?? 0;
    if (status >= 400) fail(`${vpLabel} ${route}: HTTP ${status}`);
    else ok(`${vpLabel} ${route}: HTTP ${status}`);
  }

  const filteredPage = pageErrors.filter((e) => !/ResizeObserver|Non-Error/i.test(e));
  for (const e of filteredPage) fail(`${vpLabel} pageerror: ${e}`);
  for (const e of consoleErrors.filter((e) => !/favicon|React DevTools|hydration/i.test(e)).slice(0, 8)) {
    fail(`${vpLabel} console: ${e}`);
  }
  for (const e of [...new Set(badNet)].slice(0, 10)) {
    if (/ 404 .*\/plan\/(airlines|photos|avatars)/.test(e)) notes.push(`soft 404: ${e}`);
    else fail(`${vpLabel} network: ${e}`);
  }

  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
try {
  await runViewport(browser, { width: 390, height: 844, isMobile: true, label: "mobile" });
  await runViewport(browser, { width: 1440, height: 900, isMobile: false, label: "desktop" });
} finally {
  await browser.close();
}

console.log("\n==== RESULT ====");
if (failures.length) {
  console.error(`${failures.length} failure(s)`);
  failures.forEach((f) => console.error(" -", f));
  process.exit(1);
}
console.log("All checks passed");
process.exit(0);
