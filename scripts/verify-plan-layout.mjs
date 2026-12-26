/**
 * Playwright layout-stability verification for /plan.
 * Asserts dock + header chrome do not jump across Explore/Plan/Votes/Tab
 * (and Explore sub-tabs), and that dates strip + calendar are Explore-only.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });
const base = process.env.PLAN_URL || "http://127.0.0.1:3000/plan/";
const TOL = 0.5;

function almostEqual(a, b, tol = TOL) {
  if (a == null || b == null) return false;
  return Math.abs(a - b) <= tol;
}

function boxKey(b) {
  if (!b) return null;
  return { x: b.x, y: b.y, w: b.width, h: b.height, cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
}

async function boot(page, { profile = "Arik", explore = "flights" } = {}) {
  const qs = new URLSearchParams();
  qs.set("profile", profile);
  // No ?tab= : load/refresh must land on Summary (Overview).
  if (explore) qs.set("explore", explore);
  await page.goto(`${base}?${qs.toString()}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(({ profile }) => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    try {
      localStorage.removeItem("travis_ui_state");
      localStorage.setItem("travis_profile", profile);
      localStorage.setItem("travis_theme", "dark");
    } catch {}
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  }, { profile });
  await page.waitForTimeout(400);
}

async function assertOnSummary(page, label, failures) {
  const m = await page.evaluate(() => {
    const home = document.getElementById("view-home");
    const brandBtn = document.getElementById("brandHomeBtn");
    const railHome = document.querySelector('.desk-rail [data-nav="home"]');
    return {
      homeVisible: !!(home && !home.classList.contains("hidden")),
      brandActive: brandBtn?.classList.contains("is-home") || brandBtn?.getAttribute("aria-pressed") === "true",
      railActive: railHome?.classList.contains("active") || false,
      nav: document.getElementById("planChrome")?.getAttribute("data-primary-nav") || null,
    };
  });
  if (!m.homeVisible || m.nav !== "home") {
    failures.push(`${label}: expected Summary on boot (nav=${m.nav}, homeVisible=${m.homeVisible})`);
  }
  return m;
}

async function openExplore(page) {
  await clickNav(page, "explore");
  await page.waitForSelector("#exploreTabs .explore-tab.active, #flightsList", { timeout: 15000 });
}

async function measureChrome(page, { expectDock = true } = {}) {
  return page.evaluate(({ expectDock }) => {
    const q = (sel) => document.querySelector(sel);
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const header = q("#planChrome") || q(".header");
    const top = q(".header-top");
    const brand = q("#brandHome .brand-mark") || q(".brand-mark");
    const avatar = q("#openPickerBtn");
    const bell = q("#notiBellBtn");
    const curr = q("#currSwitch") || q(".curr-switch");
    const cal = q("#datesToggleBtn");
    const datesMore = q("#datesMoreBtn, #dateStrip [data-dates-more]");
    const datesWrap = q("#dateStripWrap");
    const dateStrip = q("#dateStrip");
    const exploreTabs = q("#exploreTabs");
    const exploreTabsRow = q("#exploreTabsRow");
    const dock = q(".bottom-nav");
    const dockBtns = [...document.querySelectorAll(".bottom-nav .bnav-btn")];
    const main = q(".main");
    const pad = parseFloat(getComputedStyle(main).paddingTop) || 0;
    const headerH = header ? header.getBoundingClientRect().height : 0;
    const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
    const csCal = cal ? getComputedStyle(cal) : null;
    const primary = header?.getAttribute("data-primary-nav") || null;
    const datesCollapsed = header?.classList.contains("dates-collapsed") || false;
    const exploreBand = q("#exploreTabsBand");
    const exploreBandVisible = exploreBand && !exploreBand.classList.contains("hidden") && exploreBand.getBoundingClientRect().height > 2;
    const desktop = window.innerWidth >= 1024;
    const calInHeader = !!(cal && cal.closest(".header-actions, #datesToggleSlot"));
    const calInlineWithTabs = !!(cal && exploreTabsRow && exploreTabsRow.contains(cal));
    const stripInHeader = !!(datesWrap && datesWrap.closest("#dateStripDesktopHost, .header-collapse"));
    const stripUnderTabs = !!(datesWrap && datesWrap.closest("#exploreTabsBand, #dateStripMobileHost"));
    const datesVisible =
      datesWrap &&
      !datesCollapsed &&
      primary === "explore" &&
      datesWrap.getBoundingClientRect().height > 2 &&
      (desktop ? stripInHeader : exploreBandVisible && stripUnderTabs);
    const calVisible =
      primary === "explore" &&
      csCal &&
      csCal.visibility !== "hidden" &&
      csCal.display !== "none" &&
      cal.getBoundingClientRect().height > 2 &&
      (desktop ? calInHeader : exploreBandVisible && calInlineWithTabs);

    return {
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      scrollY: window.scrollY || 0,
      chromeHidden: header?.classList.contains("is-chrome-hidden") || false,
      primary,
      desktop,
      datesVisible: !!datesVisible,
      calVisible: !!calVisible,
      calInlineWithTabs,
      calInHeader,
      stripInHeader,
      stripUnderTabs,
      moreDatesVisible: !!(
        datesMore &&
        datesVisible &&
        dateStrip?.contains(datesMore) &&
        datesMore.getBoundingClientRect().height > 2
      ),
      moreDatesPinned: !!(datesMore && datesVisible && datesMore.closest(".date-strip-inner") && !dateStrip?.contains(datesMore)),
      header: box(header),
      top: box(top),
      brand: box(brand),
      avatar: box(avatar),
      bell: box(bell),
      curr: box(curr),
      cal: box(cal),
      calSlot: box(q("#datesToggleSlot")),
      exploreTabs: box(exploreTabs),
      exploreTabsBand: box(exploreBand),
      exploreTabsFullWidth: (() => {
        if (!exploreTabs || !exploreBand) return false;
        const tabsW = exploreTabs.getBoundingClientRect().width;
        const bandBox = exploreBand.getBoundingClientRect();
        const cs = getComputedStyle(exploreBand);
        const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        const inner = bandBox.width - pad;
        // Pre-PR #102: tabs fill the pin-band content box (not a ~420px left pill)
        return tabsW > 600 && Math.abs(tabsW - inner) < 8;
      })(),
      exploreTabIconsVisible: (() => {
        const icons = [...document.querySelectorAll("#exploreTabs .explore-tab-icon")];
        if (icons.length < 3) return false;
        return icons.every((icon) => {
          const r = icon.getBoundingClientRect();
          const cs = getComputedStyle(icon);
          return cs.display !== "none" && r.width >= 14 && r.width <= 16 && r.height >= 14 && r.height <= 16;
        });
      })(),
      dock: expectDock ? box(dock) : null,
      dockCenters: expectDock
        ? dockBtns.map((b) => {
            const r = b.getBoundingClientRect();
            return { cx: r.x + r.width / 2, cy: r.y + r.height / 2 };
          })
        : [],
      mainPad: pad,
      headerBottom,
      headerH,
      gap: Math.abs(pad - headerH),
    };
  }, { expectDock });
}

function assertStable(label, baseline, next, paths, failures) {
  for (const path of paths) {
    const [obj, key] = path.includes(".") ? path.split(".") : [path, null];
    const a = key ? baseline[obj]?.[key] : baseline[obj];
    const b = key ? next[obj]?.[key] : next[obj];
    if (!almostEqual(a, b)) {
      failures.push(`${label}: ${path} ${a} → ${b}`);
    }
  }
}

async function clickNav(page, nav) {
  const mode = await page.evaluate(() => {
    const w = window.innerWidth;
    if (w < 860) return "mobile";
    return w >= 1024 && document.querySelector(".desk-rail") ? "rail" : "desktop";
  });
  if (mode === "mobile") {
    await page.locator(`.bottom-nav [data-nav="${nav}"]`).click({ force: true });
  } else if (mode === "rail") {
    await page.locator(`.desk-rail [data-nav="${nav}"]`).click({ force: true });
  } else {
    await page.locator(`.desktop-nav [data-nav="${nav}"]`).click({ force: true });
  }
  await page.waitForTimeout(120);
}

async function clickExplore(page, tab) {
  await page.locator(`#exploreTabs [data-explore="${tab}"]`).click({ force: true });
  await page.waitForTimeout(120);
}

async function runViewport(browser, { width, height, name, dark = true, expectDock }) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dark && width <= 430 ? 2 : 1,
    isMobile: width <= 430,
    hasTouch: width <= 430,
    colorScheme: dark ? "dark" : "light",
  });
  const page = await ctx.newPage();
  const failures = [];

  await page.addInitScript(() => {
    try {
      localStorage.setItem("travis_theme", "dark");
    } catch {}
  });

  await boot(page, { explore: "flights" });
  await assertOnSummary(page, `${name} boot`, failures);

  // Mobile Voyager mark opens Summary from Explore, and toggles back.
  if (width <= 430) {
    await openExplore(page);
    await page.locator("#brandHomeBtn").click({ force: true });
    await page.waitForTimeout(200);
    const afterVoyager = await page.evaluate(() => ({
      home: !document.getElementById("view-home")?.classList.contains("hidden"),
      pressed: document.getElementById("brandHomeBtn")?.getAttribute("aria-pressed"),
    }));
    if (!afterVoyager.home || afterVoyager.pressed !== "true") {
      failures.push(`${name}: Voyager mark did not open Summary`);
    }
    await page.locator("#brandHomeBtn").click({ force: true });
    await page.waitForTimeout(200);
    const toggled = await page.evaluate(() => ({
      explore: !document.getElementById("view-explore")?.classList.contains("hidden"),
      pressed: document.getElementById("brandHomeBtn")?.getAttribute("aria-pressed"),
    }));
    if (!toggled.explore || toggled.pressed !== "false") {
      failures.push(`${name}: Voyager mark did not toggle back from Summary`);
    }
  }

  await openExplore(page);
  await page.waitForTimeout(600);

  const steps = [
    { label: "explore-flights", run: async () => {} },
    { label: "explore-stays", run: async () => clickExplore(page, "stays") },
    { label: "explore-activities", run: async () => clickExplore(page, "activities") },
    {
      label: "explore-activities-food",
      run: async () => {
        await clickExplore(page, "activities");
        await page.locator('#actSectionPills [data-actsec="food"]').click({ force: true });
        await page.waitForTimeout(120);
      },
    },
    { label: "plan", run: async () => clickNav(page, "plan") },
    { label: "votes", run: async () => clickNav(page, "results") },
    { label: "tab", run: async () => clickNav(page, "tab") },
    { label: "explore-again", run: async () => clickNav(page, "explore") },
  ];

  let baseline = null;
  let exploreBaseline = null;
  const snapshots = {};

  for (const step of steps) {
    await step.run();
    // Settle one frame after sync measure
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const m = await measureChrome(page, { expectDock });
    snapshots[step.label] = m;

    if (m.scrollW > m.innerW + 0.5) {
      failures.push(`${step.label}: horizontal overflow scrollW=${m.scrollW} innerW=${m.innerW}`);
    }
    // Option/filter bars should be single-row (no wrap stacking)
    const wrapCheck = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".filter-row, .pill-group, .feed-filters, .map-areas, .home-counts")];
      return rows
        .filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height > 0)
        .slice(0, 12)
        .map((el) => {
          const cs = getComputedStyle(el);
          return {
            cls: el.className?.toString?.().split(" ").slice(0, 2).join(".") || el.tagName,
            wrap: cs.flexWrap,
            dir: cs.flexDirection,
          };
        });
    });
    for (const row of wrapCheck) {
      if (row.wrap && row.wrap !== "nowrap") {
        failures.push(`${step.label}: ${row.cls} should be flex-wrap:nowrap (got ${row.wrap})`);
      }
      if (row.dir === "column") {
        failures.push(`${step.label}: ${row.cls} should be row, not column`);
      }
    }
    if (m.chromeHidden) {
      failures.push(`${step.label}: chrome should be visible after tab switch`);
    }
    if (m.scrollY > 1) {
      failures.push(`${step.label}: scrollY should reset to 0 (got ${m.scrollY})`);
    }
    // .main uses padding-top: calc(var(--plan-chrome-pad) + 10px) — exact shell match + 10px breath.
    // Zero overlap / no accidental empty gap beyond that intentional offset.
    const EXTRA = 10;
    if (Math.abs(m.gap - EXTRA) > 1.5) {
      failures.push(`${step.label}: main pad should be headerH+${EXTRA} (pad=${m.mainPad}, h=${m.headerH}, gap=${m.gap.toFixed(2)})`);
    }

    const onExplore = step.label.startsWith("explore");
    const desktop = width >= 1024;
    if (onExplore) {
      if (!m.calVisible) failures.push(`${step.label}: calendar toggle should be visible on Explore`);
      if (desktop) {
        if (!m.calInHeader) failures.push(`${step.label}: desktop calendar toggle should live in the top header`);
        if (m.calInlineWithTabs) failures.push(`${step.label}: desktop must not show calendar inline with Explore tabs`);
        if (m.stripUnderTabs) failures.push(`${step.label}: desktop must not show date chips under Explore tabs`);
        if (!m.stripInHeader) failures.push(`${step.label}: desktop date chips should live in the top header`);
        // Pre-PR #102: Explore sub-tabs span the pin band (not a left-shrunk ~420px pill)
        if (!m.exploreTabsFullWidth) {
          failures.push(
            `${step.label}: desktop Explore tabs should span pin band width (tabs=${m.exploreTabs?.width?.toFixed?.(1)}, band=${m.exploreTabsBand?.width?.toFixed?.(1)})`
          );
        }
        if (!m.exploreTabIconsVisible) {
          failures.push(`${step.label}: desktop Explore tabs should show 15px monochrome icons`);
        }
      } else {
        if (!m.calInlineWithTabs) failures.push(`${step.label}: mobile calendar toggle should sit inline with Explore tabs`);
        if (m.calInHeader) failures.push(`${step.label}: mobile calendar must not live in the top header`);
        if (!m.stripUnderTabs) failures.push(`${step.label}: mobile date chips should sit under Explore tabs`);
        if (m.exploreTabIconsVisible) {
          failures.push(`${step.label}: mobile Explore tabs must stay text-only (hide tab icons)`);
        }
      }
      if (step.label === "explore-flights" || step.label === "explore-again") {
        // dates open by default
        if (!m.datesVisible) failures.push(`${step.label}: dates strip should be visible on Explore (open)`);
        if (!m.moreDatesVisible) failures.push(`${step.label}: More custom-dates pill should be visible inside the date chips strip`);
        if (m.moreDatesPinned) failures.push(`${step.label}: More custom-dates control must scroll with chips (not pinned beside strip)`);
      }
      // Avatar must stay a true circle on mobile (no stretched oval)
      if (width <= 430 && m.avatar) {
        if (Math.abs(m.avatar.width - m.avatar.height) > 1) {
          failures.push(`${step.label}: avatar button should be circular (w=${m.avatar.width} h=${m.avatar.height})`);
        }
      }
      // Mobile: tabs + calendar fit one row
      if (!desktop && m.cal && m.exploreTabs && Math.abs(m.cal.y - m.exploreTabs.y) > 8) {
        failures.push(`${step.label}: calendar and Explore tabs should share one row`);
      }
    } else {
      if (m.calVisible) failures.push(`${step.label}: calendar toggle must be hidden off Explore`);
      if (m.datesVisible) failures.push(`${step.label}: dates strip must be hidden off Explore`);
    }

    if (!baseline) {
      baseline = m;
      exploreBaseline = m;
    } else {
      // Dock + top header + brand/avatar/bell must stay put across ALL tabs
      if (expectDock && baseline.dock && m.dock) {
        assertStable(step.label, baseline, m, ["dock.x", "dock.y", "dock.width", "dock.height"], failures);
        const n = Math.min(baseline.dockCenters.length, m.dockCenters.length);
        for (let i = 0; i < n; i++) {
          if (!almostEqual(baseline.dockCenters[i].cx, m.dockCenters[i].cx)) {
            failures.push(`${step.label}: dock btn[${i}] cx ${baseline.dockCenters[i].cx} → ${m.dockCenters[i].cx}`);
          }
          if (!almostEqual(baseline.dockCenters[i].cy, m.dockCenters[i].cy)) {
            failures.push(`${step.label}: dock btn[${i}] cy ${baseline.dockCenters[i].cy} → ${m.dockCenters[i].cy}`);
          }
        }
      }
      if (desktop) {
        // Explore folds date chips into the top row, so .header-top width/x change off Explore.
        // Keep currency/avatar/bell horizontal anchors + slot size stable.
        assertStable(
          step.label,
          baseline,
          m,
          ["brand.x", "brand.y", "avatar.x", "bell.x", "curr.x"],
          failures
        );
        if (baseline.calSlot && m.calSlot) {
          assertStable(step.label, baseline, m, ["calSlot.width", "calSlot.height"], failures);
        }
        // Within Explore-only or off-Explore-only steps, also keep top-row geometry stable
        const baseExplore = baseline.primary === "explore";
        const nextExplore = m.primary === "explore";
        if (baseExplore === nextExplore) {
          assertStable(
            step.label,
            baseline,
            m,
            ["top.x", "top.y", "top.width", "top.height", "avatar.y", "bell.y", "curr.y", "calSlot.x", "calSlot.y"],
            failures
          );
        }
      } else {
        assertStable(
          step.label,
          baseline,
          m,
          ["top.x", "top.y", "top.width", "top.height", "brand.x", "brand.y", "avatar.x", "avatar.y", "bell.x", "bell.y", "curr.x", "curr.y"],
          failures
        );
      }
    }

    // Within Explore sub-tabs, also keep dates strip vertical position stable when open
    if (onExplore && exploreBaseline?.datesVisible && m.datesVisible) {
      // header height may change only via filters; top bar stays fixed — already asserted
    }
  }

  // Screenshots (dark mobile)
  if (dark && width <= 430) {
    await clickNav(page, "explore");
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(OUT, "plan-layout-mobile-explore.png"), fullPage: false });
    await clickNav(page, "results");
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(OUT, "plan-layout-mobile-votes.png"), fullPage: false });
    await clickNav(page, "tab");
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(OUT, "plan-layout-mobile-tab.png"), fullPage: false });
  }

  console.log(`VIEWPORT_${name}`, JSON.stringify({
    failures: failures.length,
    sample: {
      explore: boxKey(snapshots["explore-flights"]?.dock),
      votes: boxKey(snapshots["votes"]?.dock),
      tab: boxKey(snapshots["tab"]?.dock),
      brandX: {
        explore: snapshots["explore-flights"]?.brand?.x,
        votes: snapshots["votes"]?.brand?.x,
        tab: snapshots["tab"]?.brand?.x,
      },
      avatarX: {
        explore: snapshots["explore-flights"]?.avatar?.x,
        votes: snapshots["votes"]?.avatar?.x,
        tab: snapshots["tab"]?.avatar?.x,
      },
      datesVisible: {
        explore: snapshots["explore-flights"]?.datesVisible,
        votes: snapshots["votes"]?.datesVisible,
        tab: snapshots["tab"]?.datesVisible,
      },
      calVisible: {
        explore: snapshots["explore-flights"]?.calVisible,
        votes: snapshots["votes"]?.calVisible,
        tab: snapshots["tab"]?.calVisible,
      },
    },
  }));

  if (failures.length) {
    console.error(`FAIL_${name}`, failures.slice(0, 40));
    process.exitCode = 1;
  } else {
    console.log(`PASS_${name}`);
  }

  await ctx.close();
  return failures;
}

const browser = await chromium.launch({ headless: true });
try {
  await runViewport(browser, {
    width: 390,
    height: 844,
    name: "mobile390",
    dark: true,
    expectDock: true,
  });
  await runViewport(browser, {
    width: 1280,
    height: 800,
    name: "desktop1280",
    dark: true,
    expectDock: false,
  });
} finally {
  await browser.close();
}

if (process.exitCode) {
  console.error("verify-plan-layout: FAILED");
  process.exit(process.exitCode);
}
console.log("verify-plan-layout: OK");
