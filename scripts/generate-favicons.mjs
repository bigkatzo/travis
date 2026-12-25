#!/usr/bin/env node
/**
 * Regenerate every production favicon / app icon from the canonical Voyager mark.
 *
 * Source: public/icon.svg (green #19C76B Voyager, #073B30 eyes, transparent bg)
 * Apple-touch: scripts/generate-apple-touch.mjs (white Voyager on #19C76B squircle)
 *
 * Usage: node scripts/generate-favicons.mjs
 * Requires: sharp, to-ico (npm install --no-save sharp to-ico)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const srcSvg = path.join(root, "public/icon.svg");
const brandDir = path.join(root, "public/brand/app-icons");
const publicDir = path.join(root, "public");
const planDir = path.join(root, "public/plan");

async function loadSharp() {
  try {
    return (await import("sharp")).default;
  } catch {
    console.error("sharp is not installed. Run: npm install --no-save sharp to-ico");
    process.exit(1);
  }
}

async function loadToIco() {
  try {
    return (await import("to-ico")).default;
  } catch {
    console.error("to-ico is not installed. Run: npm install --no-save sharp to-ico");
    process.exit(1);
  }
}

async function renderPng(sharp, svgBuf, size) {
  return sharp(svgBuf, { density: Math.max(72, size * 4) })
    .resize(size, size, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      kernel: sharp.kernel.lanczos3,
    })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
}

async function writePng(sharp, svgBuf, size, dest) {
  const buf = await renderPng(sharp, svgBuf, size);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  console.log("Wrote", path.relative(root, dest));
  return buf;
}

async function writeIco(toIco, frames, dest) {
  const ico = await toIco(frames, { resize: false, sizes: [16, 32, 48] });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, ico);
  console.log("Wrote", path.relative(root, dest));
}

async function main() {
  const sharp = await loadSharp();
  const toIco = await loadToIco();

  if (!fs.existsSync(srcSvg)) {
    console.error("Missing canonical mark:", srcSvg);
    process.exit(1);
  }

  const svgBuf = fs.readFileSync(srcSvg);

  // Keep public SVG copies in sync with the brand kit source of truth.
  for (const dest of [
    path.join(publicDir, "favicon.svg"),
    path.join(brandDir, "favicon.svg"),
  ]) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(srcSvg, dest);
    console.log("Synced", path.relative(root, dest));
  }

  const png16 = await writePng(
    sharp,
    svgBuf,
    16,
    path.join(publicDir, "favicon-16x16.png"),
  );
  const png32 = await writePng(
    sharp,
    svgBuf,
    32,
    path.join(publicDir, "favicon-32x32.png"),
  );
  const png48 = await renderPng(sharp, svgBuf, 48);

  await writePng(sharp, svgBuf, 192, path.join(publicDir, "icon-192.png"));
  await writePng(sharp, svgBuf, 512, path.join(publicDir, "icon-512.png"));

  await writeIco(toIco, [png16, png32, png48], path.join(publicDir, "favicon.ico"));

  // Brand kit mirrors
  await writePng(sharp, svgBuf, 16, path.join(brandDir, "favicon-16.png"));
  await writePng(sharp, svgBuf, 32, path.join(brandDir, "favicon-32.png"));
  await writePng(sharp, svgBuf, 192, path.join(brandDir, "icon-192.png"));
  await writePng(sharp, svgBuf, 512, path.join(brandDir, "icon-512.png"));

  // Maskable: #19C76B field with white Voyager inset in the safe zone
  // (green-on-green would hide the mark body; match apple-touch contrast)
  {
    const size = 512;
    const padRatio = 0.1;
    const inner = Math.round(size * (1 - padRatio * 2));
    const pad = Math.round((size - inner) / 2);
    const whiteSvg = svgBuf
      .toString("utf8")
      .replaceAll('fill="#19C76B"', 'fill="#FFFFFF"')
      .replaceAll('fill="#073B30"', 'fill="#19C76B"');
    const innerBuf = await renderPng(sharp, Buffer.from(whiteSvg), inner);
    const dest = path.join(brandDir, "maskable-512.png");
    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: { r: 25, g: 199, b: 107, alpha: 1 },
      },
    })
      .composite([{ input: innerBuf, left: pad, top: pad }])
      .png()
      .toFile(dest);
    console.log("Wrote", path.relative(root, dest));
  }

  // /plan static mirrors (same bytes as public/)
  const planCopies = [
    ["favicon.ico", "favicon.ico"],
    ["favicon-32x32.png", "favicon-32.png"],
    ["icon-192.png", "icon-192.png"],
    ["icon-512.png", "icon-512.png"],
  ];
  for (const [fromName, toName] of planCopies) {
    const from = path.join(publicDir, fromName);
    const to = path.join(planDir, toName);
    fs.copyFileSync(from, to);
    console.log("Synced", path.relative(root, to));
  }

  // Fail closed if a competing Next.js app favicon reappears.
  const appFavicon = path.join(root, "src/app/favicon.ico");
  if (fs.existsSync(appFavicon)) {
    fs.unlinkSync(appFavicon);
    console.log("Removed competing", path.relative(root, appFavicon));
  }

  console.log("\nDone. Run node scripts/generate-apple-touch.mjs for apple-touch icons.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
