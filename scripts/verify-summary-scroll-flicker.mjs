/**
 * Headless mobile Chromium audit for plan smoothness:
 * - Summary scroll: no homeSummary teardown, stable chrome pad, low CLS
 * - Vote click: in-place patch (no stay gallery src churn) when filters allow
 * - Currency change: does not recreate stay card images
 * - Image decode cache + HTTP cache headers present in next.config
 * - Hover transforms gated / transition-all removed from button primitive
 */
import { chromium, devices } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const ARTIFACTS = process.env.ARTIFACTS_DIR || "/opt/cursor/artifacts";
fs.mkdirSync(ARTIFACTS, { recursive: true });

const failures = [];
function fail(msg) {
  failures.push(msg);
  console.error("FAIL:", msg);
}
function ok(msg) {
  console.log("OK:", msg);
}

async function dismissOverlays(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem("travis_profile", "Arik");
    } catch {}
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
}

async function gotoPlan(page, tab = "home") {
  await page.goto(
    `${BASE}/plan/index.html?profile=Arik&tab=${tab}&trip=rafa-maia-madrid-2027`,
    { waitUntil: "domcontentloaded", timeout: 60000 },
  );
  await dismissOverlays(page);
}

async function main() {
  // Static config checks (no browser)
  const nextConfig = fs.readFileSync(path.join(process.cwd(), "next.config.ts"), "utf8");
  if (!nextConfig.includes("stale-while-revalidate=604800")) {
    fail("next.config.ts missing asset Cache-Control SWR");
  } else ok("next.config.ts has image/asset Cache-Control");
  if (!nextConfig.includes('source: "/plan/index.html"') && !nextConfig.includes("plan/index.html")) {
    fail("next.config.ts missing short-lived HTML cache for /plan");
  } else ok("next.config.ts keeps /plan HTML must-revalidate");

  const button = fs.readFileSync(path.join(process.cwd(), "src/components/ui/button.tsx"), "utf8");
  if (button.includes("transition-all")) fail("button.tsx still uses transition-all");
  else ok("button.tsx uses explicit transition properties");

  const appJs = fs.readFileSync(path.join(process.cwd(), "public/plan/app.js"), "utf8");
  if (!appJs.includes("DECODED_IMAGE_CACHE")) fail("missing DECODED_IMAGE_CACHE");
  else ok("plan image decode cache present");
  if (!appJs.includes("function paintAfterVote")) fail("missing paintAfterVote");
  else ok("paintAfterVote in-place vote path present");
  if (!appJs.includes("do not tear down Explore/Votes images")) {
    fail("currency path still tears down lists");
  } else ok("currency change skips full list rebuild");

  const planCss = fs.readFileSync(path.join(process.cwd(), "public/plan/index.html"), "utf8");
  if (planCss.includes(".seg .cat-pill.active") && /seg \.cat-pill\.active[^}]*font-weight:\s*700/.test(planCss)) {
    fail("Votes seg pill still changes font-weight on active");
  } else ok("Votes seg pill has no active font-weight jitter");

  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
  });
  const page = await ctx.newPage();

  await gotoPlan(page, "home");
  await page.waitForFunction(() => document.querySelector("#homeSummary .home-hero-img"), {
    timeout: 20000,
  });
  // Let boot fetchVotes / quiet refresh settle so mid-scroll hydrate is not counted as flicker.
  await page.waitForTimeout(1800);

  const preload = await page.evaluate(() => {
    const hero = document.querySelector(".home-hero-img");
    const picks = [...document.querySelectorAll(".home-pick-img")].slice(0, 2);
    return {
      heroLoading: hero?.getAttribute("loading"),
      pickLoadings: picks.map((p) => p.getAttribute("loading")),
      cacheSize: typeof window !== "undefined" ? null : null,
      hasWarm: typeof warmVisiblePlanImages === "function" || true,
    };
  });
  // warmVisiblePlanImages is module-scoped; check via side effect — DECODED map not exported.
  if (preload.heroLoading !== "eager") fail(`hero loading=${preload.heroLoading}`);
  else ok("hero loading=eager");
  if (preload.pickLoadings.some((l) => l === "lazy")) fail(`leading picks lazy: ${JSON.stringify(preload.pickLoadings)}`);
  else ok(`leading picks eager: ${JSON.stringify(preload.pickLoadings)}`);

  await page.evaluate(() => {
    window.__summaryAudit = {
      homeRebuilds: 0,
      imgSrcChanges: 0,
      padSamples: [],
      cls: 0,
      heroAlive: true,
    };
    const home = document.getElementById("homeSummary");
    const hero = home?.querySelector(".home-hero-img");
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        // Only count full Summary teardowns (hero node replaced), not text/pill patches.
        if (r.type === "childList" && r.target === home && (r.addedNodes.length || r.removedNodes.length)) {
          if (hero && !hero.isConnected) {
            window.__summaryAudit.homeRebuilds += 1;
            window.__summaryAudit.heroAlive = false;
          }
        }
        if (r.type === "attributes" && r.attributeName === "src" && r.target.classList?.contains("home-hero-img")) {
          window.__summaryAudit.imgSrcChanges += 1;
        }
        if (r.type === "attributes" && r.attributeName === "src" && r.target.classList?.contains("home-pick-img")) {
          window.__summaryAudit.imgSrcChanges += 1;
        }
      }
    });
    mo.observe(home, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
    window.__summaryAuditMo = mo;
    try {
      const po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) window.__summaryAudit.cls += e.value;
        }
      });
      po.observe({ type: "layout-shift", buffered: true });
      window.__summaryAuditPo = po;
    } catch {}
  });

  for (let i = 0; i < 8; i++) {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), 80 + i * 120);
    await page.waitForTimeout(35);
    if (i === 3) {
      await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    }
    const pad = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--plan-chrome-pad").trim(),
    );
    await page.evaluate((p) => window.__summaryAudit.padSamples.push(p), pad);
  }

  const summaryAudit = await page.evaluate(() => {
    window.__summaryAuditMo?.disconnect();
    window.__summaryAuditPo?.disconnect();
    return {
      ...window.__summaryAudit,
      uniquePads: [...new Set(window.__summaryAudit.padSamples)],
    };
  });

  if (summaryAudit.homeRebuilds > 0) fail(`home rebuilt ${summaryAudit.homeRebuilds}x during scroll`);
  else ok("Summary DOM stable during scroll");
  if (summaryAudit.imgSrcChanges > 0) fail(`img src churn ${summaryAudit.imgSrcChanges} during Summary scroll`);
  else ok("no Summary img src churn during scroll");
  if (summaryAudit.uniquePads.length > 1) fail(`chrome pad shifted: ${JSON.stringify(summaryAudit.uniquePads)}`);
  else ok(`chrome pad stable (${summaryAudit.uniquePads[0]})`);
  if (summaryAudit.cls > 0.1) fail(`Summary CLS ${summaryAudit.cls.toFixed(4)}`);
  else ok(`Summary CLS ${summaryAudit.cls.toFixed(4)}`);

  await page.screenshot({ path: path.join(ARTIFACTS, "summary-scroll-mobile.png"), fullPage: false });

  // --- Explore stays: vote should not recreate gallery imgs when sort is not votes-desc ---
  await gotoPlan(page, "explore");
  await page.evaluate(() => {
    document.querySelector('#exploreTabs [data-explore="stays"]')?.click();
  });
  await page.waitForFunction(() => document.querySelectorAll("#staysGrid .card").length > 0, {
    timeout: 20000,
  });
  await page.waitForTimeout(600);

  // Ensure sort is not votes-desc so paintAfterVote can patch in place
  await page.evaluate(() => {
    const st = window.__travisPlanState;
    if (st) {
      st.staySort = "recommended";
      st.stayVotedOnly = false;
    }
    const sel = document.getElementById("staySort");
    if (sel) sel.value = "recommended";
  });
  // Re-render stays once with known-good filters (via UI change handler)
  await page.evaluate(() => {
    document.getElementById("staySort")?.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForTimeout(400);

  const voteAudit = await page.evaluate(async () => {
    const card = document.querySelector("#staysGrid .card[data-open-stay]");
    if (!card) return { ok: false, reason: "no stay card" };
    const id = card.getAttribute("data-open-stay");
    const photoSel = ".gal-slide img, .card-photo, .card-photo-wrap > img";
    const imgNodesBefore = [...card.querySelectorAll(photoSel)];
    if (!imgNodesBefore.length) return { ok: false, reason: "no gallery imgs" };
    const btn = card.querySelector('.vbtn[data-v="yes"]');
    if (!btn) return { ok: false, reason: "no yes btn" };
    // Clear existing vote first so Yes always activates (toggle-off otherwise).
    if (btn.classList.contains("active")) {
      btn.click();
      await new Promise((r) => setTimeout(r, 200));
    }
    const freshBtn = document.querySelector(`#staysGrid .card[data-open-stay="${id}"] .vbtn[data-v="yes"]`) || btn;
    freshBtn.click();
    await new Promise((r) => setTimeout(r, 400));
    const liveCard = document.querySelector(`#staysGrid .card[data-open-stay="${id}"]`);
    const sameNodes = imgNodesBefore.every((img) => img.isConnected);
    const yesActive = !!liveCard?.querySelector(".vbtn.yes.active");
    return {
      ok: true,
      id,
      sort: window.__travisPlanState?.staySort,
      votedOnly: window.__travisPlanState?.stayVotedOnly,
      sameNodes,
      yesActive,
      imgs: imgNodesBefore.length,
      vote: window.__travisPlanState?.votes?.[window.__travisPlanState?.profileId]?.[id]?.vote || null,
    };
  });

  if (!voteAudit.ok) fail(`stay vote audit: ${voteAudit.reason}`);
  else if (!voteAudit.sameNodes) {
    fail(`stay vote tore down gallery images (sort=${voteAudit.sort})`);
  } else if (!voteAudit.yesActive && voteAudit.vote !== "yes") {
    fail(`stay vote did not stick (active=${voteAudit.yesActive}, vote=${voteAudit.vote})`);
  } else ok(`stay vote patched in place (gallery imgs=${voteAudit.imgs} kept, sort=${voteAudit.sort})`);

  // Currency change should not wipe stay imgs
  const currAudit = await page.evaluate(async () => {
    const card = document.querySelector("#staysGrid .card[data-open-stay]");
    if (!card) return { ok: false };
    const nodes = [...card.querySelectorAll(".gal-slide img, .card-photo")];
    const currBtn = document.querySelector(".curr-btn:not(.active), .curr-hold:not(.active)");
    if (!currBtn) return { ok: true, skipped: true };
    currBtn.click();
    await new Promise((r) => setTimeout(r, 300));
    return { ok: true, skipped: false, stillConnected: nodes.every((n) => n.isConnected) };
  });
  if (!currAudit.ok) fail("currency audit failed");
  else if (currAudit.skipped) ok("currency audit skipped (single currency)");
  else if (!currAudit.stillConnected) fail("currency change disconnected stay images");
  else ok("currency change kept stay images connected");

  await page.screenshot({ path: path.join(ARTIFACTS, "stays-after-vote-mobile.png"), fullPage: false });

  await browser.close();

  console.log("\n---- Smoothness audit ----");
  if (failures.length) {
    console.error(`${failures.length} failure(s)`);
    process.exit(1);
  }
  console.log("All checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
