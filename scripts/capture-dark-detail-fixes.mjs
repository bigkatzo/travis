/**
 * Mobile dark screenshot of NH Collection stay detail sheet —
 * Group pick pill + Notes textarea visible together.
 */
import { chromium } from "playwright";
import { mkdir } from "fs/promises";

const BASE = process.env.TRAVIS_BASE || "http://127.0.0.1:3000";
const OUT = "/opt/cursor/artifacts";
const STAY_ID = "stay-nh-abascal";

async function dismissChrome(page) {
  await page.evaluate(() => {
    document.getElementById("splash")?.classList.add("hidden");
    document.getElementById("splash")?.remove();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
  });
  await page.waitForTimeout(300);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("travis_theme", "dark");
      localStorage.setItem("travis_profile", "Arik");
      localStorage.removeItem("travis_ui_state");
    } catch {}
    document.documentElement.setAttribute("data-theme", "dark");
  });

  const page = await context.newPage();
  await page.goto(`${BASE}/plan/?profile=Arik&tab=explore&explore=stays`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.waitForTimeout(800);
  await dismissChrome(page);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));

  await page.locator('#exploreTabs [data-explore="stays"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);

  const card = page.locator(`[data-open-stay="${STAY_ID}"]`).locator("visible=true").first();
  await card.waitFor({ state: "visible", timeout: 15000 });
  await card.click({ position: { x: 40, y: 40 } });

  await page.locator("#sheetContent .sheet-body").waitFor({ state: "visible", timeout: 10000 });
  await page.waitForTimeout(900);

  const badge = page.locator("#sheetContent .pick-badge.wedding").first();
  await badge.waitFor({ state: "visible", timeout: 5000 });
  const badgeStyles = await badge.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { color: cs.color, background: cs.backgroundColor, border: cs.borderColor };
  });
  const badgeText = (await badge.innerText()).replace(/\s+/g, " ").trim();
  if (!/Group pick/i.test(badgeText)) {
    throw new Error(`Expected Group pick badge, got: ${badgeText}`);
  }
  const rgb = badgeStyles.color.match(/\d+/g)?.map(Number) || [];
  if (rgb[0] < 180 || rgb[1] < 150) {
    throw new Error(`Group pick text not warm/light enough: ${badgeStyles.color}`);
  }

  const ta = page.locator("#sheetComment, #sheetContent textarea.comment-box").first();
  await ta.waitFor({ state: "attached", timeout: 5000 });

  // Compact the sheet so title/Group pick + Notes fit in one 390×844 frame:
  // collapse hero gallery + map (screenshot-only; does not change product CSS).
  await page.evaluate(() => {
    const hide = (sel) => {
      document.querySelectorAll(sel).forEach((el) => {
        el.style.setProperty("display", "none", "important");
      });
    };
    hide("#sheetContent .sheet-hero, #sheetContent .gal, #sheetContent .stay-modal-map");
    const scrollRoot =
      document.querySelector("#sheetContent") ||
      document.querySelector(".sheet") ||
      document.scrollingElement;
    const title = document.querySelector("#sheetContent .sheet-title");
    if (title && scrollRoot) {
      const top = title.getBoundingClientRect().top + (scrollRoot.scrollTop || 0) - 12;
      if (scrollRoot === document.scrollingElement) window.scrollTo(0, Math.max(0, top));
      else scrollRoot.scrollTop = Math.max(0, title.offsetTop - 8);
    }
  });
  await page.waitForTimeout(400);

  // Ensure both nodes are in the viewport
  const visibility = await page.evaluate(() => {
    const inView = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight && r.height > 0;
    };
    const badge = document.querySelector("#sheetContent .pick-badge.wedding");
    const notes = document.querySelector("#sheetComment");
    return {
      badgeInView: inView(badge),
      notesInView: inView(notes),
      badgeTop: badge?.getBoundingClientRect().top ?? null,
      notesBottom: notes?.getBoundingClientRect().bottom ?? null,
      noteBg: notes ? getComputedStyle(notes).backgroundColor : null,
      noteColor: notes ? getComputedStyle(notes).color : null,
    };
  });

  const bgRgb = (visibility.noteBg || "").match(/\d+/g)?.map(Number) || [];
  if (bgRgb.length >= 3 && bgRgb[0] <= 8 && bgRgb[1] <= 8 && bgRgb[2] <= 8) {
    throw new Error(`Notes textarea still pure black: ${visibility.noteBg}`);
  }
  if (!visibility.badgeInView || !visibility.notesInView) {
    // Last resort: scroll to midpoint between them
    await page.evaluate(() => {
      const badge = document.querySelector("#sheetContent .pick-badge.wedding");
      const notes = document.querySelector("#sheetComment");
      const scrollRoot =
        document.querySelector("#sheetContent") ||
        document.querySelector(".sheet") ||
        document.scrollingElement;
      if (!badge || !notes || !scrollRoot) return;
      const mid =
        (badge.getBoundingClientRect().top + notes.getBoundingClientRect().bottom) / 2 -
        window.innerHeight / 2;
      if (scrollRoot === document.scrollingElement) window.scrollBy(0, mid);
      else scrollRoot.scrollTop += mid;
    });
    await page.waitForTimeout(250);
  }

  const finalVis = await page.evaluate(() => {
    const inView = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.top >= -4 && r.bottom <= window.innerHeight + 4 && r.height > 0;
    };
    return {
      badgeInView: inView(document.querySelector("#sheetContent .pick-badge.wedding")),
      notesInView: inView(document.querySelector("#sheetComment")),
    };
  });
  if (!finalVis.badgeInView || !finalVis.notesInView) {
    throw new Error(`Could not frame both elements: ${JSON.stringify(finalVis)}`);
  }

  await page.screenshot({ path: `${OUT}/dark-detail-fixes.png`, fullPage: false });

  console.log("badge", badgeStyles, badgeText);
  console.log("notes", visibility.noteBg, visibility.noteColor);
  console.log("visibility", finalVis);
  console.log("Wrote", `${OUT}/dark-detail-fixes.png`);
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
