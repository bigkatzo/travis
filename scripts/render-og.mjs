/**
 * Render Travis OG image (1200×630) from inline brand SVG via Playwright.
 */
import { chromium } from "playwright";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const outPng = join(root, "public", "og-image.png");

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="glow" cx="72%" cy="38%" r="45%">
      <stop offset="0%" stop-color="#19C76B" stop-opacity="0.42"/>
      <stop offset="55%" stop-color="#19C76B" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#073B30" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="sky" cx="12%" cy="85%" r="40%">
      <stop offset="0%" stop-color="#65B8F5" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#073B30" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="sun" cx="88%" cy="82%" r="30%">
      <stop offset="0%" stop-color="#FFDA55" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#073B30" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="card" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.06"/>
    </linearGradient>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="8" stdDeviation="16" flood-color="#031612" flood-opacity="0.35"/>
    </filter>
  </defs>

  <rect width="1200" height="630" fill="#073B30"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <rect width="1200" height="630" fill="url(#sky)"/>
  <rect width="1200" height="630" fill="url(#sun)"/>

  <!-- subtle grid dots -->
  <g fill="#F6F5EF" opacity="0.05">
    ${Array.from({ length: 12 }, (_, row) =>
      Array.from({ length: 22 }, (_, col) =>
        `<circle cx="${40 + col * 52}" cy="${40 + row * 52}" r="1.5"/>`
      ).join("")
    ).join("")}
  </g>

  <!-- frosted mini preview card -->
  <g filter="url(#soft)">
    <rect x="760" y="145" width="340" height="340" rx="36" fill="url(#card)" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="1.5"/>
    <rect x="788" y="178" width="284" height="36" rx="18" fill="#19C76B" fill-opacity="0.22"/>
    <rect x="788" y="232" width="210" height="14" rx="7" fill="#F6F5EF" fill-opacity="0.35"/>
    <rect x="788" y="260" width="164" height="14" rx="7" fill="#F6F5EF" fill-opacity="0.22"/>
    <rect x="788" y="310" width="284" height="72" rx="18" fill="#F6F5EF" fill-opacity="0.1"/>
    <rect x="788" y="400" width="132" height="40" rx="20" fill="#19C76B"/>
    <rect x="936" y="400" width="136" height="40" rx="20" fill="#F6F5EF" fill-opacity="0.14" stroke="#F6F5EF" stroke-opacity="0.25"/>
  </g>

  <!-- Voyager mascot -->
  <g transform="translate(96 150) scale(2.35)" filter="url(#soft)">
    <g transform="rotate(-9 64 64)">
      <path d="M64 19 C84.3 19 100.2 32.8 104.5 52.6 Q105 54.5 107.2 55.2 C117 58.8 123 64 123 70 C123 76.2 115.9 82.3 103.7 86 Q101.6 86.6 100.6 88.5 C93.4 102.5 80.6 110 64 110 C47.4 110 34.6 102.5 27.4 88.5 Q26.4 86.6 24.3 86 C12.1 82.3 5 76.2 5 70 C5 64 11 58.8 20.8 55.2 Q23 54.5 23.5 52.6 C27.8 32.8 43.7 19 64 19 Z M22.2 63 C16.1 65.5 13 68 13 70 C13 72.1 16.5 74.9 23.3 77.4 Q22 70 22.2 63 Z M105.8 63 C111.9 65.5 115 68 115 70 C115 72.1 111.5 74.9 104.7 77.4 Q106 70 105.8 63 Z" fill="#19C76B" fill-rule="evenodd"/>
      <path d="M50 47 A6 6 0 0 1 56 53 V65 A6 6 0 0 1 44 65 V53 A6 6 0 0 1 50 47 Z" fill="#073B30"/>
      <path d="M78 47 A6 6 0 0 1 84 53 V65 A6 6 0 0 1 72 65 V53 A6 6 0 0 1 78 47 Z" fill="#073B30"/>
    </g>
  </g>

  <text x="96" y="470" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="72" font-weight="800" letter-spacing="-2.2" fill="#F6F5EF">Travis</text>
  <text x="96" y="530" font-family="Inter, Plus Jakarta Sans, system-ui, sans-serif" font-size="30" font-weight="500" fill="#F6F5EF" fill-opacity="0.82">Travel, made multiplayer.</text>
</svg>`;

const html = `<!doctype html>
<html><head>
<meta charset="utf-8"/>
<style>
  html, body { margin: 0; padding: 0; width: 1200px; height: 630px; overflow: hidden; background: #073B30; }
</style>
</head><body>${svg}</body></html>`;

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: "load" });
const buf = await page.screenshot({ type: "png", omitBackground: false });
await browser.close();
mkdirSync(dirname(outPng), { recursive: true });
writeFileSync(outPng, buf);
console.log("Wrote", outPng, buf.length, "bytes");
