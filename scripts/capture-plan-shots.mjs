/**
 * Capture /plan verification screenshots (mobile + desktop).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";

async function shot(page, name) {
  const path = join(OUT, name);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

async function boot(page, { profile = "Arik", tab = "explore", explore = "flights", showPicker = false, keepSplash = false } = {}) {
  const qs = new URLSearchParams();
  if (!showPicker && !keepSplash) qs.set("profile", profile);
  qs.set("tab", tab);
  if (explore) qs.set("explore", explore);
  await page.goto(`${base}?${qs.toString()}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(({ profile, showPicker, explore, keepSplash }) => {
    try { localStorage.removeItem("travis_ui_state"); } catch {}
    if (keepSplash) {
      try { localStorage.removeItem("travis_profile"); } catch {}
      document.getElementById("splash")?.classList.remove("hidden", "leaving");
      document.getElementById("pickerOverlay")?.classList.remove("hidden");
      return;
    }
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    if (showPicker) {
      try { localStorage.removeItem("travis_profile"); } catch {}
      document.getElementById("pickerOverlay")?.classList.remove("hidden");
    } else {
      try { localStorage.setItem("travis_profile", profile); } catch {}
      document.getElementById("pickerOverlay")?.classList.add("hidden");
      if (explore && typeof setExploreTab === "function") {
        // fall through — URL params + applySavedUiState handle it
      }
    }
  }, { profile, showPicker, explore, keepSplash });
  await page.waitForTimeout(500);
}

const browser = await chromium.launch({ headless: true });

// Splash + black picker (mobile + desktop) — dedicated capture for PR evidence
{
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const mPage = await mobile.newPage();
  await mPage.addInitScript(() => {
    try { localStorage.removeItem("travis_profile"); } catch {}
  });
  await boot(mPage, { showPicker: true, keepSplash: true, tab: "explore" });
  await mPage.waitForSelector("#splash:not(.hidden) .splash-rm, #splash:not(.hidden) #splashTitle", { timeout: 8000 });
  await mPage.waitForTimeout(900);
  await shot(mPage, "plan-mobile-00-madrid-splash.png");
  await mPage.evaluate(() => {
    const splash = document.getElementById("splash");
    splash?.classList.add("hidden");
    splash?.classList.remove("leaving");
    document.getElementById("pickerOverlay")?.classList.remove("hidden");
  });
  await mPage.waitForSelector(".picker-eyebrow, .picker-brand, .profile-tile", { timeout: 8000 });
  await mPage.waitForTimeout(500);
  await shot(mPage, "plan-mobile-01-profile-picker.png");
  await mobile.close();

  const desktop = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  const dPage = await desktop.newPage();
  await dPage.addInitScript(() => {
    try { localStorage.removeItem("travis_profile"); } catch {}
  });
  await boot(dPage, { showPicker: true, keepSplash: true });
  await dPage.waitForSelector("#splash:not(.hidden) .splash-rm, #splash:not(.hidden) #splashTitle", { timeout: 8000 });
  await dPage.waitForTimeout(900);
  await shot(dPage, "plan-desktop-00-madrid-splash.png");
  await dPage.evaluate(() => {
    const splash = document.getElementById("splash");
    splash?.classList.add("hidden");
    splash?.classList.remove("leaving");
    document.getElementById("pickerOverlay")?.classList.remove("hidden");
  });
  await dPage.waitForSelector(".picker-eyebrow, .picker-brand, .profile-tile", { timeout: 8000 });
  await dPage.waitForTimeout(500);
  await shot(dPage, "plan-desktop-01-profile-picker.png");
  await desktop.close();
}

// Mobile
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();

  await boot(page, { showPicker: true, tab: "explore" });
  await page.waitForSelector(".picker-eyebrow, .picker-brand, .profile-tile", { timeout: 8000 });
  await page.waitForTimeout(600);
  await shot(page, "plan-mobile-01-profile-picker.png");

  await boot(page, { profile: "Arik", tab: "explore", explore: "flights" });
  await page.waitForSelector("#exploreTabs .explore-tab.active, #flightsList", { timeout: 15000 });
  await page.waitForTimeout(1000);
  await shot(page, "plan-mobile-02-explore-flights.png");
  await shot(page, "plan-mobile-02-flights-dock.png");

  await page.locator('#exploreTabs [data-explore="activities"]').click({ force: true });
  await page.waitForSelector("#exploreActList .pick-card, #explore-activities:not(.hidden)", { timeout: 8000 });
  await page.locator('#actSectionPills [data-actsec="food"]').click({ force: true });
  await page.waitForSelector("#exploreActList .pick-card", { timeout: 8000 });
  await page.waitForTimeout(700);
  await shot(page, "plan-mobile-06-explore-food.png");

  await page.locator(".bnav-travis").click({ force: true });
  await page.waitForSelector("#travisSheet:not(.hidden)", { timeout: 8000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const input = document.getElementById("travisInput");
    const form = document.getElementById("travisCompose");
    if (input && form) {
      input.value = "Cheapest nonstop flight";
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    }
  });
  await page.waitForTimeout(700);
  await shot(page, "plan-mobile-03-travis-assistant.png");
  await page.locator("#travisCloseBtn").click({ force: true }).catch(() => {});
  await page.waitForTimeout(200);

  await page.locator('#exploreTabs [data-explore="stays"]').click({ force: true });
  await page.waitForTimeout(1100);
  await shot(page, "plan-mobile-04-stays.png");

  await page.locator('.bottom-nav [data-nav="tab"]').click({ force: true });
  await page.waitForSelector("#tabSummary .tab-net, #view-tab:not(.hidden)", { timeout: 8000 });
  await page.waitForTimeout(700);
  await shot(page, "plan-mobile-05-tab.png");
  await ctx.close();
}

// Desktop
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();

  await boot(page, { showPicker: true });
  await page.waitForSelector(".picker-eyebrow, .picker-brand, .profile-tile", { timeout: 8000 });
  await page.waitForTimeout(600);
  await shot(page, "plan-desktop-01-profile-picker.png");

  await boot(page, { profile: "Arik", tab: "explore", explore: "flights" });
  await page.waitForSelector("#flightsList", { timeout: 15000 });
  await page.waitForTimeout(1000);
  await shot(page, "plan-desktop-02-flights.png");

  // Desktop: calendar + date chips live in the top header (not under Explore tabs)
  const deskDates = await page.evaluate(() => {
    const cal = document.getElementById("datesToggleBtn");
    const strip = document.getElementById("dateStripWrap");
    const more = document.getElementById("datesMoreBtn") || document.querySelector("#dateStrip [data-dates-more]");
    const dateStrip = document.getElementById("dateStrip");
    const tabsRow = document.getElementById("exploreTabsRow");
    return {
      calInHeader: !!cal?.closest(".header-actions, #datesToggleSlot"),
      calInlineTabs: !!(tabsRow && cal && tabsRow.contains(cal)),
      stripInHeader: !!strip?.closest("#dateStripDesktopHost, .header-collapse"),
      stripUnderTabs: !!strip?.closest("#exploreTabsBand, #dateStripMobileHost"),
      moreOk: !!more && !!dateStrip?.contains(more),
      datesPressed: cal?.getAttribute("aria-pressed"),
      slotReserved: !!document.getElementById("datesToggleSlot"),
      placement: document.documentElement.dataset.datesChrome || null,
      actionsOrder: [...(document.querySelectorAll(".header-actions > *") || [])].map(
        (el) => el.id || el.className?.toString?.().split(" ")[0] || el.tagName
      ),
    };
  });
  console.log("DESKTOP_DATES", JSON.stringify(deskDates));
  if (
    !deskDates.calInHeader ||
    deskDates.calInlineTabs ||
    !deskDates.stripInHeader ||
    deskDates.stripUnderTabs ||
    !deskDates.moreOk ||
    deskDates.datesPressed !== "true" ||
    deskDates.actionsOrder?.[0] !== "datesToggleSlot"
  ) {
    console.error("FAIL: desktop dates chrome should match pre-PR #102 header (calendar slot → utilities)", deskDates);
    process.exitCode = 1;
  }

  await page.locator("[data-open-travis]").first().click({ force: true });
  await page.waitForSelector("#travisSheet:not(.hidden)", { timeout: 8000 });
  await page.evaluate(() => {
    const form = document.getElementById("travisCompose");
    const input = document.getElementById("travisInput");
    if (input && form) {
      input.value = "What's leading the vote?";
      form.requestSubmit();
    }
  });
  await page.waitForTimeout(700);
  await shot(page, "plan-desktop-03-travis-assistant.png");
  await page.locator("#travisCloseBtn").click({ force: true }).catch(() => {});

  await page.locator('#exploreTabs [data-explore="stays"]').click({ force: true });
  await page.waitForTimeout(1100);
  await shot(page, "plan-desktop-04-stays.png");

  const tabNav = page.locator('.desk-rail [data-nav="tab"], .desktop-nav [data-nav="tab"]').first();
  await tabNav.click({ force: true });
  await page.waitForTimeout(900);
  await shot(page, "plan-desktop-05-tab.png");
  await ctx.close();
}

// Dark mode — Explore + Tab (system dark + travis_theme)
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await page.addInitScript(() => {
    try { localStorage.setItem("travis_theme", "system"); } catch {}
  });

  await boot(page, { profile: "Arik", tab: "explore", explore: "flights" });
  await page.waitForSelector("#exploreTabs .explore-tab.active, #flightsList", { timeout: 15000 });
  await page.waitForTimeout(1100);

  // At scrollY=0: top chrome visible, content starts below fixed header
  const topState = await page.evaluate(() => {
    const header = document.getElementById("planChrome") || document.querySelector(".header");
    const top = document.querySelector(".header-top");
    const dates = document.getElementById("dateStrip");
    const pin = document.getElementById("planChromePin");
    const main = document.querySelector(".main");
    const flights = document.getElementById("flightsList");
    const headerBox = header?.getBoundingClientRect();
    const topBox = top?.getBoundingClientRect();
    const datesBox = dates?.getBoundingClientRect();
    const pinBox = pin?.getBoundingClientRect();
    const mainPad = parseFloat(getComputedStyle(main).paddingTop) || 0;
    const firstCard = flights?.querySelector(".fcard, article, .flight-card");
    const cardTop = firstCard ? firstCard.getBoundingClientRect().top : null;
    const style = header ? getComputedStyle(header) : null;
    return {
      scrollY: window.scrollY,
      chromeHidden: header?.classList.contains("is-chrome-hidden") || false,
      headerTop: headerBox ? Math.round(headerBox.top) : null,
      topHeight: topBox ? Math.round(topBox.height) : null,
      datesTop: datesBox ? Math.round(datesBox.top) : null,
      pinTop: pinBox ? Math.round(pinBox.top) : null,
      mainPad: Math.round(mainPad),
      cardTop: cardTop != null ? Math.round(cardTop) : null,
      position: style?.position || null,
      transform: style?.transform || null,
      actionsOrder: [...(document.querySelectorAll(".header-actions > *") || [])].map(
        (el) => el.id || el.className?.toString?.().split(" ")[0] || el.tagName
      ),
      calendarVisible: !!document.getElementById("datesToggleBtn"),
      datesPressed: document.getElementById("datesToggleBtn")?.getAttribute("aria-pressed"),
      moreVisible: !!(document.getElementById("datesMoreBtn") || document.querySelector("#dateStrip [data-dates-more]")),
    };
  });
  console.log("TOP_STATE", JSON.stringify(topState));
  if (topState.scrollY !== 0 || topState.chromeHidden || (topState.topHeight ?? 0) < 40) {
    console.error("FAIL: at scrollY=0 top chrome should be visible", topState);
    process.exitCode = 1;
  }
  if (topState.position !== "fixed" || (topState.headerTop ?? 99) > 2) {
    console.error("FAIL: header must be position:fixed at top:0", topState);
    process.exitCode = 1;
  }
  if ((topState.cardTop ?? 0) < (topState.mainPad ?? 999) - 20) {
    console.error("FAIL: content should start below fixed header (no overlap)", topState);
    process.exitCode = 1;
  }
  // Mobile: calendar lives with Explore tabs — header may keep an empty reserved desktop slot
  const orderOk =
    !topState.actionsOrder?.includes("datesToggleBtn") &&
    topState.actionsOrder?.some((id) => id === "headerActionsCluster" || String(id).includes("curr"));
  if (!orderOk) {
    console.error("FAIL: mobile header actions should not host the calendar toggle", topState.actionsOrder);
    process.exitCode = 1;
  }
  const clusterOrder = await page.evaluate(() =>
    [...(document.querySelectorAll("#headerActionsCluster > *, .header-actions-cluster > *") || [])].map(
      (el) => el.id || el.className?.toString?.().split(" ")[0] || el.tagName
    )
  );
  const clusterOk =
    clusterOrder[0]?.includes("curr") &&
    clusterOrder[1] === "openPickerBtn" &&
    clusterOrder[2] === "notiBellBtn";
  if (!clusterOk) {
    console.error("FAIL: right cluster order should be currency → profile → bell", clusterOrder);
    process.exitCode = 1;
  }
  if (!topState.calendarVisible || topState.datesPressed !== "true" || !topState.moreVisible) {
    console.error("FAIL: calendar toggle + More dates pill should be visible and dates open by default", topState);
    process.exitCode = 1;
  }
  // Calendar must sit inline with Explore tabs (not in the top header actions)
  const calPos = await page.evaluate(() => {
    const cal = document.getElementById("datesToggleBtn");
    const tabs = document.getElementById("exploreTabs");
    const row = document.getElementById("exploreTabsRow");
    const pin = document.getElementById("pinTabsRow");
    const more = document.getElementById("datesMoreBtn") || document.querySelector("#dateStrip [data-dates-more]");
    const dateStrip = document.getElementById("dateStrip");
    const calBox = cal?.getBoundingClientRect();
    const tabsBox = tabs?.getBoundingClientRect();
    const inHeader = !!cal?.closest(".header-actions");
    const inPin = !!cal?.closest("#pinTabsRow, .pin-tabs-row");
    const inRow = !!(row && cal && row.contains(cal));
    return {
      inHeader,
      inPin,
      inRow,
      calLeft: calBox ? Math.round(calBox.left) : null,
      tabsRight: tabsBox ? Math.round(tabsBox.right) : null,
      sameRow: calBox && tabsBox ? Math.abs(calBox.top - tabsBox.top) < 8 : false,
      pinHasCalendar: !!pin?.querySelector("#datesToggleBtn"),
      moreInStrip: !!(more && dateStrip?.contains(more)),
    };
  });
  console.log("CALENDAR_POS", JSON.stringify(calPos));
  if (calPos.inHeader || !calPos.inPin || !calPos.pinHasCalendar || !calPos.inRow) {
    console.error("FAIL: calendar toggle must live inline with Explore tabs in pin chrome", calPos);
    process.exitCode = 1;
  }
  if (!calPos.sameRow || (calPos.calLeft ?? 0) < (calPos.tabsRight ?? 999) - 2) {
    console.error("FAIL: calendar icon must sit immediately right of Explore tabs", calPos);
    process.exitCode = 1;
  }
  if (!calPos.moreInStrip) {
    console.error("FAIL: More custom-dates pill must live inside the scrollable date chips strip", calPos);
    process.exitCode = 1;
  }
  // Minimalist active style: same neutral shell as bell (no green ring/fill when open)
  const calStyle = await page.evaluate(() => {
    const cal = document.getElementById("datesToggleBtn");
    const bell = document.getElementById("notiBellBtn");
    if (!cal || !bell) return null;
    const cs = getComputedStyle(cal);
    const bs = getComputedStyle(bell);
    return {
      pressed: cal.getAttribute("aria-pressed"),
      calBg: cs.backgroundColor,
      bellBg: bs.backgroundColor,
      calBorder: cs.borderTopColor,
      bellBorder: bs.borderTopColor,
      calColor: cs.color,
      hasGreenClass: /19\s*,\s*199\s*,\s*107|34\s*,\s*197\s*,\s*94|travis-green/i.test(
        `${cs.backgroundColor} ${cs.borderTopColor}`
      ),
    };
  });
  console.log("CALENDAR_STYLE", JSON.stringify(calStyle));
  if (!calStyle || calStyle.pressed !== "true" || calStyle.hasGreenClass) {
    console.error("FAIL: open calendar must keep neutral shell (no green ring/fill)", calStyle);
    process.exitCode = 1;
  }
  if (calStyle.calBg !== calStyle.bellBg || calStyle.calBorder !== calStyle.bellBorder) {
    console.error("FAIL: calendar shell should match bell shell", calStyle);
    process.exitCode = 1;
  }
  await shot(page, "plan-mobile-dark-top.png");
  await shot(page, "plan-mobile-dark-explore.png");

  // Scroll down: translate3d hides top header; pin (tabs + mobile date strip + filters) flush at y=0
  await page.evaluate(async () => {
    const step = 24;
    for (let i = 0; i < 20; i++) {
      window.scrollBy(0, step);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  });
  await page.waitForTimeout(500);
  const chromeDown = await page.evaluate(() => {
    const header = document.getElementById("planChrome") || document.querySelector(".header");
    const top = document.querySelector(".header-top");
    const dates = document.getElementById("dateStrip");
    const pin = document.getElementById("planChromePin");
    const tabsBand = document.getElementById("exploreTabsBand");
    const filtersBand = document.getElementById("pinFiltersFlights");
    const style = header ? getComputedStyle(header) : null;
    const topBox = top?.getBoundingClientRect();
    const datesBox = dates?.getBoundingClientRect();
    const pinBox = pin?.getBoundingClientRect();
    const tabsBox = tabsBand?.getBoundingClientRect();
    const filtersBox = filtersBand?.getBoundingClientRect();
    const collapseH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--collapse-h")) || 0;
    return {
      headerTopHidden: header?.classList.contains("is-chrome-hidden") || false,
      transform: style?.transform || null,
      collapseH: Math.round(collapseH),
      topBottom: topBox ? Math.round(topBox.bottom) : null,
      datesTop: datesBox ? Math.round(datesBox.top) : null,
      pinTop: pinBox ? Math.round(pinBox.top) : null,
      tabsTop: tabsBox ? Math.round(tabsBox.top) : null,
      filtersTop: filtersBox ? Math.round(filtersBox.top) : null,
      scrollY: window.scrollY,
      datesInPin: !!dates?.closest("#planChromePin, #exploreTabsBand"),
    };
  });
  console.log("SCROLL_DOWN_CHROME", JSON.stringify(chromeDown));
  if (!chromeDown.headerTopHidden) {
    console.error("FAIL: chrome should be hidden via is-chrome-hidden after scroll down", chromeDown);
    process.exitCode = 1;
  }
  if ((chromeDown.topBottom ?? 99) > 2) {
    console.error("FAIL: top chrome should be translated above y=0", chromeDown);
    process.exitCode = 1;
  }
  if (Math.abs(chromeDown.pinTop ?? 99) > 3) {
    console.error("FAIL: pin (tabs+filters) must sit flush at y=0 (zero gap)", chromeDown);
    process.exitCode = 1;
  }
  // Mobile: date chips stay with Explore pin chrome (not the collapsing top bar)
  if (!chromeDown.datesInPin || (chromeDown.datesTop ?? -1) < -2) {
    console.error("FAIL: mobile date chips should remain visible with pin chrome after scroll", chromeDown);
    process.exitCode = 1;
  }
  // Topmost paint at y≈0 must be fixed chrome (cards may sit underneath in the hit stack)
  const topBleed = await page.evaluate(() => {
    const stack = document.elementsFromPoint(195, 4).map(
      (el) => el.id || el.className?.toString?.().split(" ")[0] || el.tagName
    );
    const isChrome = (s) =>
      s === "planChrome" ||
      s === "HEADER" ||
      s === "planChromePin" ||
      s === "pinTabsRow" ||
      String(s).includes("header") ||
      String(s).includes("pin-");
    const isCard = (s) => String(s).includes("fcard") || s === "ARTICLE" || String(s).includes("flight-list");
    const top = stack[0] || "";
    return {
      stack: stack.slice(0, 6),
      top,
      chromeOnTop: isChrome(top),
      cardOnTop: isCard(top),
    };
  });
  console.log("TOP_BLEED", JSON.stringify(topBleed));
  if (!topBleed.chromeOnTop || topBleed.cardOnTop) {
    console.error("FAIL: fixed chrome must be topmost at y=0 (no card bleed)", topBleed);
    process.exitCode = 1;
  }
  await shot(page, "plan-mobile-dark-scrolled.png");

  // Scroll up: chrome returns (translate3d(0,0,0))
  await page.evaluate(async () => {
    const step = 24;
    for (let i = 0; i < 16; i++) {
      window.scrollBy(0, -step);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  });
  await page.waitForTimeout(450);
  const chromeUp = await page.evaluate(() => {
    const header = document.getElementById("planChrome") || document.querySelector(".header");
    const top = document.querySelector(".header-top");
    const topBox = top?.getBoundingClientRect();
    const style = header ? getComputedStyle(header) : null;
    return {
      headerTopHidden: header?.classList.contains("is-chrome-hidden") || false,
      topHeight: topBox ? Math.round(topBox.height) : null,
      topTop: topBox ? Math.round(topBox.top) : null,
      transform: style?.transform || null,
      scrollY: window.scrollY,
    };
  });
  console.log("SCROLL_UP_CHROME", JSON.stringify(chromeUp));
  if (chromeUp.headerTopHidden || (chromeUp.topHeight ?? 0) < 40 || (chromeUp.topTop ?? 99) > 8) {
    console.error("FAIL: top chrome should reappear after scroll up", chromeUp);
    process.exitCode = 1;
  }

  // Calendar toggle collapses dates row
  await page.locator("#datesToggleBtn").click({ force: true });
  await page.waitForTimeout(350);
  const datesCollapsed = await page.evaluate(() => {
    const header = document.getElementById("planChrome");
    const wrap = document.getElementById("dateStripWrap");
    const btn = document.getElementById("datesToggleBtn");
    return {
      classCollapsed: header?.classList.contains("dates-collapsed") || false,
      wrapHeight: wrap ? Math.round(wrap.getBoundingClientRect().height) : null,
      pressed: btn?.getAttribute("aria-pressed"),
    };
  });
  console.log("DATES_COLLAPSED", JSON.stringify(datesCollapsed));
  if (!datesCollapsed.classCollapsed || (datesCollapsed.wrapHeight ?? 99) > 2 || datesCollapsed.pressed !== "false") {
    console.error("FAIL: calendar toggle should collapse dates row", datesCollapsed);
    process.exitCode = 1;
  }
  await page.locator("#datesToggleBtn").click({ force: true });
  await page.waitForTimeout(350);

  // Tab switches keep exact header spacing + no console errors
  const navs = [
    { sel: '.bottom-nav [data-nav="plan"]', view: "#view-plan:not(.hidden)" },
    { sel: '.bottom-nav [data-nav="results"]', view: "#view-results:not(.hidden)" },
    { sel: '.bottom-nav [data-nav="tab"]', view: "#view-tab:not(.hidden)" },
    { sel: '.bottom-nav [data-nav="explore"]', view: "#view-explore:not(.hidden)" },
  ];
  for (const n of navs) {
    await page.locator(n.sel).click({ force: true });
    await page.waitForSelector(n.view, { timeout: 8000 });
    await page.waitForTimeout(250);
    const spacing = await page.evaluate(() => {
      const header = document.getElementById("planChrome");
      const main = document.querySelector(".main");
      const pad = parseFloat(getComputedStyle(main).paddingTop) || 0;
      const h = header ? header.getBoundingClientRect().height : 0;
      return { pad: Math.round(pad), h: Math.round(h), gap: Math.round(pad - h) };
    });
    console.log("NAV_SPACING", n.sel, JSON.stringify(spacing));
    if (Math.abs(spacing.gap) > 14) {
      console.error("FAIL: main padding should match fixed header height", n.sel, spacing);
      process.exitCode = 1;
    }
  }

  // Explore sub-tabs
  for (const tab of ["stays", "activities", "flights"]) {
    await page.locator(`#exploreTabs [data-explore="${tab}"]`).click({ force: true });
    await page.waitForTimeout(200);
  }
  await page.locator('#actSectionPills [data-actsec="food"]').click({ force: true });
  await page.waitForTimeout(200);

  await page.locator('.bottom-nav [data-nav="tab"]').click({ force: true });
  await page.waitForSelector("#tabSummary .tab-net, #view-tab:not(.hidden)", { timeout: 8000 });
  await page.waitForTimeout(800);
  await shot(page, "plan-mobile-dark-tab.png");

  // Appearance control lives in profile settings (no header toggle)
  await page.locator("#openPickerBtn").click({ force: true });
  await page.waitForSelector("#appearSeg, .appear-seg", { timeout: 8000 });
  await page.waitForTimeout(500);
  await shot(page, "plan-mobile-dark-appearance.png");

  // Currency section + edit options
  await page.waitForSelector("#setCurrencySec, .set-curr-switch", { timeout: 8000 });
  await page.evaluate(() => {
    document.getElementById("setCurrencySec")?.scrollIntoView({ block: "center" });
  });
  await page.waitForTimeout(400);
  await shot(page, "plan-mobile-dark-currency-settings.png");

  await page.locator("#setCurrEditBtn").click({ force: true });
  await page.waitForSelector("#currEditPanel, .curr-edit-list", { timeout: 8000 });
  await page.waitForTimeout(400);
  await shot(page, "plan-mobile-dark-currency-edit.png");

  // Long-press a settings pill to open the replace sheet (tap must not change currency)
  const eurPill = page.locator('#setCurrSwitch .set-curr-btn[data-curr="EUR"]');
  await eurPill.waitFor({ timeout: 8000 });
  const eurBox = await eurPill.boundingBox();
  if (!eurBox) {
    console.error("FAIL: EUR pill missing for long-press");
    process.exitCode = 1;
  } else {
    await page.mouse.move(eurBox.x + eurBox.width / 2, eurBox.y + eurBox.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(520);
    await page.mouse.up();
    await page.waitForSelector("#currReplaceBackdrop:not(.hidden) #currReplaceSheet .sheet-title", { timeout: 8000 });
    const replaceTitle = await page.locator("#currReplaceSheet .sheet-title").textContent();
    console.log("REPLACE_TITLE", replaceTitle);
    if (!/Replace EUR/.test(replaceTitle || "")) {
      console.error("FAIL: long-press should open Replace EUR", replaceTitle);
      process.exitCode = 1;
    }
    const stillEur = await page.locator('#setCurrSwitch .set-curr-btn[data-curr="EUR"]').count();
    if (!stillEur) {
      console.error("FAIL: long-press should not remove EUR");
      process.exitCode = 1;
    }
    await page.waitForTimeout(300);
    await shot(page, "plan-mobile-dark-currency-replace.png");
    await page.locator("#currReplaceClose").click({ force: true });
    await page.waitForFunction(() => document.getElementById("currReplaceBackdrop")?.classList.contains("hidden"));
  }

  // Toggle MXN into the picker and select it from settings
  const mxnRow = page.locator('[data-toggle-curr="MXN"]');
  if (await mxnRow.count()) {
    const alreadyOn = await mxnRow.evaluate((el) => el.classList.contains("on"));
    if (!alreadyOn) {
      await mxnRow.click({ force: true });
      await page.waitForTimeout(450);
    }
  }
  const setMxn = page.locator('#setCurrSwitch .set-curr-btn[data-curr="MXN"]');
  if (await setMxn.count()) {
    await setMxn.click({ force: true });
    await page.waitForTimeout(400);
  } else {
    console.error("FAIL: MXN should appear in settings currency segment after edit");
    process.exitCode = 1;
  }

  // Close settings and verify header + live prices on Flights
  await page.locator("#closeSheetBtn").click({ force: true });
  await page.waitForTimeout(350);
  await page.locator('.bottom-nav [data-nav="explore"]').click({ force: true });
  await page.waitForSelector("#flightsList .amt, #explore-flights:not(.hidden)", { timeout: 10000 });
  await page.waitForTimeout(700);

  const headerHasMxn = await page.locator('#currSwitch .curr-btn[data-curr="MXN"]').count();
  const active = await page.locator("#currSwitch .curr-btn.active").getAttribute("data-curr");
  const priceSample = await page.locator(".amt").first().textContent().catch(() => null);
  console.log("CURRENCY_VERIFY", JSON.stringify({ headerHasMxn, active, priceSample }));
  if (!headerHasMxn || active !== "MXN") {
    console.error("FAIL: header picker should include active MXN", { headerHasMxn, active });
    process.exitCode = 1;
  }
  if (!priceSample || !/MX\$|MXN/.test(priceSample)) {
    console.error("FAIL: flight/stay prices should show MXN symbol after switch", priceSample);
    process.exitCode = 1;
  }

  if (errors.length) {
    console.error("DARK_CONSOLE_ERRORS", errors);
    process.exitCode = 1;
  } else {
    console.log("dark mode: zero console errors");
  }
  await ctx.close();
}

await browser.close();
console.log("done");
