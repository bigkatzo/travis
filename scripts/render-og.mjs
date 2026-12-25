/**
 * Render Travis OG image (1200×630): flat #19C76B, white Voyager, bold wordmark.
 */
import { chromium } from "playwright";
import { writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const outPng = join(root, "public", "og-image.png");
const brandOut = join(root, "public", "brand", "social", "og-image.png");
const artifactOut = "/opt/cursor/artifacts/travis-og-preview.png";

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#19C76B"/>
  <g transform="translate(80 168) scale(2.05)">
    <g transform="rotate(-9 64 64)">
      <path d="M64 19 C84.3 19 100.2 32.8 104.5 52.6 Q105 54.5 107.2 55.2 C117 58.8 123 64 123 70 C123 76.2 115.9 82.3 103.7 86 Q101.6 86.6 100.6 88.5 C93.4 102.5 80.6 110 64 110 C47.4 110 34.6 102.5 27.4 88.5 Q26.4 86.6 24.3 86 C12.1 82.3 5 76.2 5 70 C5 64 11 58.8 20.8 55.2 Q23 54.5 23.5 52.6 C27.8 32.8 43.7 19 64 19 Z M22.2 63 C16.1 65.5 13 68 13 70 C13 72.1 16.5 74.9 23.3 77.4 Q22 70 22.2 63 Z M105.8 63 C111.9 65.5 115 68 115 70 C115 72.1 111.5 74.9 104.7 77.4 Q106 70 105.8 63 Z" fill="#FFFFFF" fill-rule="evenodd"/>
      <path d="M50 47 A6 6 0 0 1 56 53 V65 A6 6 0 0 1 44 65 V53 A6 6 0 0 1 50 47 Z" fill="#19C76B"/>
      <path d="M78 47 A6 6 0 0 1 84 53 V65 A6 6 0 0 1 72 65 V53 A6 6 0 0 1 78 47 Z" fill="#19C76B"/>
    </g>
  </g>
  <text x="360" y="278" font-family="Sora, Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="96" font-weight="800" letter-spacing="-3.2" fill="#FFFFFF">Travis</text>
  <text x="360" y="338" font-family="Sora, Inter, system-ui, sans-serif" font-size="34" font-weight="600" fill="#FFFFFF" fill-opacity="0.95">Travel, made multiplayer.</text>
  <text x="80" y="470" font-family="Sora, Inter, system-ui, sans-serif" font-size="28" font-weight="600" fill="#FFFFFF" fill-opacity="0.92">Group trip planner for flights, stays, itineraries,</text>
  <text x="80" y="512" font-family="Sora, Inter, system-ui, sans-serif" font-size="28" font-weight="600" fill="#FFFFFF" fill-opacity="0.92">and splitting expenses.</text>
</svg>`;

const html = `<!doctype html>
<html><head>
<meta charset="utf-8"/>
<style>
  html, body { margin: 0; padding: 0; width: 1200px; height: 630px; overflow: hidden; background: #19C76B; }
</style>
</head><body>${svg}</body></html>`;

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROME || "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: "load" });
const buf = await page.screenshot({ type: "png", omitBackground: false });
await browser.close();
mkdirSync(dirname(outPng), { recursive: true });
mkdirSync(dirname(brandOut), { recursive: true });
mkdirSync(dirname(artifactOut), { recursive: true });
writeFileSync(outPng, buf);
copyFileSync(outPng, brandOut);
copyFileSync(outPng, artifactOut);
console.log("Wrote", outPng, buf.length, "bytes");
console.log("Wrote", artifactOut);
