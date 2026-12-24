#!/usr/bin/env node
/**
 * Export PNG favicons from public/brand/app-icons/favicon.svg
 * Usage: node scripts/generate-favicons.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const src = path.join(root, "public/brand/app-icons/favicon.svg");
const outDir = path.join(root, "public/brand/app-icons");

const exports = [
  { name: "favicon-16.png", size: 16 },
  { name: "favicon-32.png", size: 32 },
  { name: "apple-touch-icon-180.png", size: 180 },
  { name: "icon-192.png", size: 192 },
  { name: "icon-512.png", size: 512 },
  { name: "maskable-512.png", size: 512, padding: 0.1 },
];

async function main() {
  let sharp;
  try {
    sharp = (await import("sharp")).default;
  } catch {
    console.error("sharp is not installed. Run: npm install sharp");
    process.exit(1);
  }

  const input = fs.readFileSync(src);
  for (const job of exports) {
    const size = job.size;
    let pipeline = sharp(input).resize(size, size);
    if (job.padding) {
      const inner = Math.round(size * (1 - job.padding * 2));
      const pad = Math.round((size - inner) / 2);
      const innerBuf = await sharp(input).resize(inner, inner).png().toBuffer();
      pipeline = sharp({
        create: {
          width: size,
          height: size,
          channels: 4,
          background: { r: 25, g: 199, b: 107, alpha: 1 },
        },
      })
        .composite([{ input: innerBuf, left: pad, top: pad }]);
    }
    const dest = path.join(outDir, job.name);
    await pipeline.png().toFile(dest);
    console.log("Wrote", dest);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});