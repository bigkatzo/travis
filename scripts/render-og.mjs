/**
 * Render Travis OG images (1200×630).
 *
 * Active default: light cream brand card → public/og-image.png
 * Alternate: flat #19C76B green → public/og-image-green.png
 *
 * Switch later by swapping which SVG feeds opengraph-image / public/og-image.png.
 */
import { chromium } from "playwright";
import { writeFileSync, mkdirSync, readFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const socialDir = join(root, "public", "brand", "social");
const artifactOut = "/opt/cursor/artifacts/travis-og-preview-v3.png";

const variants = [
  {
    name: "light",
    svg: join(socialDir, "og-image.svg"),
    outs: [
      join(root, "public", "og-image.png"),
      join(socialDir, "og-image.png"),
      artifactOut,
    ],
    bg: "#F6F5EF",
  },
  {
    name: "green",
    svg: join(socialDir, "og-image-green.svg"),
    outs: [join(root, "public", "og-image-green.png"), join(socialDir, "og-image-green.png")],
    bg: "#19C76B",
  },
];

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROME || "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

for (const variant of variants) {
  const svg = readFileSync(variant.svg, "utf8");
  const html = `<!doctype html>
<html><head>
<meta charset="utf-8"/>
<style>
  html, body { margin: 0; padding: 0; width: 1200px; height: 630px; overflow: hidden; background: ${variant.bg}; }
</style>
</head><body>${svg}</body></html>`;

  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
  });
  await page.setContent(html, { waitUntil: "load" });
  const buf = await page.screenshot({ type: "png", omitBackground: false });
  await page.close();

  for (const out of variant.outs) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, buf);
    console.log("Wrote", out, buf.length, "bytes");
  }
}

await browser.close();
