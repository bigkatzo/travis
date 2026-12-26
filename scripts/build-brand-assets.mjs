#!/usr/bin/env node
/**
 * Generates Travis brand assets under public/brand/
 * Source: /tmp/travis-assets/travis-brand/
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(process.cwd(), "public/brand");
const SRC = "/tmp/travis-assets/travis-brand";

const COLORS = {
  green: "#19C76B",
  forest: "#073B30",
  sunshine: "#FFDA55",
  lavender: "#A58BF6",
  sky: "#65B8F5",
  tangerine: "#FF9B62",
  canvas: "#F6F5EF",
  white: "#FFFFFF",
};

const HULL =
  "M64 19 C84.3 19 100.2 32.8 104.5 52.6 Q105 54.5 107.2 55.2 C117 58.8 123 64 123 70 C123 76.2 115.9 82.3 103.7 86 Q101.6 86.6 100.6 88.5 C93.4 102.5 80.6 110 64 110 C47.4 110 34.6 102.5 27.4 88.5 Q26.4 86.6 24.3 86 C12.1 82.3 5 76.2 5 70 C5 64 11 58.8 20.8 55.2 Q23 54.5 23.5 52.6 C27.8 32.8 43.7 19 64 19 Z";
const RING_LEFT =
  "M22.2 63 C16.1 65.5 13 68 13 70 C13 72.1 16.5 74.9 23.3 77.4 Q22 70 22.2 63 Z";
const RING_RIGHT =
  "M105.8 63 C111.9 65.5 115 68 115 70 C115 72.1 111.5 74.9 104.7 77.4 Q106 70 105.8 63 Z";

const WORDMARK_PATH = fs
  // External brand-kit layout still uses voyager/ for the wordmark source SVG.
  .readFileSync(path.join(SRC, "voyager/logo.svg"), "utf8")
  .match(/<path d="(M177\.[^"]+)"/)[1];

const EXPRESSIONS = {
  idle: {
    rotate: -9,
    leftEye:
      "M50.0 47 A6.0 6.0 0 0 1 56 53.0 V65.0 A6.0 6.0 0 0 1 44 65.0 V53.0 A6.0 6.0 0 0 1 50.0 47 Z",
    rightEye:
      "M78.0 47 A6.0 6.0 0 0 1 84 53.0 V65.0 A6.0 6.0 0 0 1 72 65.0 V53.0 A6.0 6.0 0 0 1 78.0 47 Z",
  },
  thinking: {
    rotate: -13,
    leftEye:
      "M48.867 44.049 C52.168 43.761 55.078 46.203 55.367 49.504 L56.587 63.45 C56.876 66.752 54.434 69.662 51.133 69.951 C47.832 70.239 44.922 67.797 44.633 64.496 L43.413 50.55 C43.124 47.248 45.566 44.338 48.867 44.049 Z",
    rightEye:
      "M79.169 51.682 C82.451 52.143 84.737 55.177 84.276 58.458 L83.608 63.212 C83.146 66.493 80.112 68.779 76.831 68.318 C73.549 67.857 71.263 64.823 71.724 61.542 L72.392 56.788 C72.854 53.507 75.888 51.221 79.169 51.682 Z",
  },
  searching: {
    rotate: -7,
    leftEye:
      "M57 45 C60.314 45 63 47.686 63 51 L63 63 C63 66.314 60.314 69 57 69 C53.686 69 51 66.314 51 63 L51 51 C51 47.686 53.686 45 57 45 Z",
    rightEye:
      "M85 45 C88.314 45 91 47.686 91 51 L91 63 C91 66.314 88.314 69 85 69 C81.686 69 79 66.314 79 63 L79 51 C79 47.686 81.686 45 85 45 Z",
  },
  found: {
    rotate: -9,
    leftEye:
      "M42.5 63 Q42.5 55 48 52 Q50 51 52 52 Q57.5 55 57.5 63 Q55.5 66 52.5 63 Q50 55 47.5 63 Q44.5 66 42.5 63 Z",
    rightEye:
      "M78 47 C81.314 47 84 49.686 84 53 L84 65 C84 68.314 81.314 71 78 71 C74.686 71 72 68.314 72 65 L72 53 C72 49.686 74.686 47 78 47 Z",
  },
  concerned: {
    rotate: -5,
    leftEye:
      "M53.158 49.672 C56.327 50.641 58.11 53.995 57.141 57.164 L54.334 66.344 C53.366 69.513 50.011 71.297 46.842 70.328 C43.673 69.359 41.89 66.005 42.859 62.836 L45.666 53.656 C46.634 50.487 49.989 48.703 53.158 49.672 Z",
    rightEye:
      "M74.842 49.672 C78.011 48.703 81.366 50.487 82.334 53.656 L85.141 62.836 C86.11 66.005 84.327 69.359 81.158 70.328 C77.989 71.297 74.634 69.513 73.666 66.344 L70.859 57.164 C69.89 53.995 71.673 50.641 74.842 49.672 Z",
  },
  waiting: {
    rotate: -9,
    leftEye:
      "M50 55.76 C53.314 55.76 56 58.446 56 61.76 L56 62.24 C56 65.554 53.314 68.24 50 68.24 C46.686 68.24 44 65.554 44 62.24 L44 61.76 C44 58.446 46.686 55.76 50 55.76 Z",
    rightEye:
      "M78 55.76 C81.314 55.76 84 58.446 84 61.76 L84 62.24 C84 65.554 81.314 68.24 78 68.24 C74.686 68.24 72 65.554 72 62.24 L72 61.76 C72 58.446 74.686 55.76 78 55.76 Z",
  },
  celebrating: {
    rotate: -14,
    leftEye:
      "M41 63 Q41 55 48 52 Q50 51 52 52 Q59 55 59 63 Q57 66 54 63 Q50 55 46 63 Q43 66 41 63 Z",
    rightEye:
      "M69 63 Q69 55 76 52 Q78 51 80 52 Q87 55 87 63 Q85 66 82 63 Q78 55 74 63 Q71 66 69 63 Z",
  },
  sleeping: {
    rotate: -6,
    leftEye:
      "M59 63 C59 64.381 57.881 65.5 56.5 65.5 L43.5 65.5 C42.119 65.5 41 64.381 41 63 C41 61.619 42.119 60.5 43.5 60.5 L56.5 60.5 C57.881 60.5 59 61.619 59 63 Z",
    rightEye:
      "M87 63 C87 64.381 85.881 65.5 84.5 65.5 L71.5 65.5 C70.119 65.5 69 64.381 69 63 C69 61.619 70.119 60.5 71.5 60.5 L84.5 60.5 C85.881 60.5 87 61.619 87 63 Z",
  },
};

const POSES = {
  cruise: { rotate: -9, expression: "idle" },
  bank: { rotate: 12, expression: "searching" },
  "lift-off": { rotate: -18, expression: "celebrating" },
};

function write(rel, content) {
  const full = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content.trim() + "\n");
}

function mascotSvg({
  rotate,
  leftEye,
  rightEye,
  fill = COLORS.green,
  includeEyes = true,
  hullOnly = false,
}) {
  const rot = `rotate(${rotate} 64 64)`;
  const hullGroup = `<g id="hull" transform="${rot}">
    <path d="${HULL}" fill="${fill}" fill-rule="evenodd"/>
  </g>
  <g id="orbital-ring" transform="${rot}">
    <path d="${RING_LEFT}" fill="${fill}" fill-rule="evenodd"/>
    <path d="${RING_RIGHT}" fill="${fill}" fill-rule="evenodd"/>
  </g>`;
  const eyesGroup = includeEyes
    ? `
  <g id="eyes" transform="${rot}">
    <g id="left-eye"><path d="${leftEye}" fill="${fill}" fill-rule="evenodd"/></g>
    <g id="right-eye"><path d="${rightEye}" fill="${fill}" fill-rule="evenodd"/></g>
  </g>`
    : "";
  if (hullOnly) {
    const color = "currentColor";
    const hullOnlyGroup = `<g id="hull" transform="${rot}">
    <path d="${HULL}" fill="${color}" fill-rule="evenodd"/>
  </g>
  <g id="orbital-ring" transform="${rot}">
    <path d="${RING_LEFT}" fill="${color}" fill-rule="evenodd"/>
    <path d="${RING_RIGHT}" fill="${color}" fill-rule="evenodd"/>
  </g>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" fill="none" role="img" aria-label="Travis hull">
  <title>Travis hull</title>
  ${hullOnlyGroup}
</svg>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" fill="none" role="img" aria-label="Travis">
  <title>Travis</title>
  <g id="travis">
  ${hullGroup}
  ${eyesGroup}
  </g>
</svg>`;
}

function travisIcon(fill, rotate = -9) {
  const e = EXPRESSIONS.idle;
  return mascotSvg({ rotate, leftEye: e.leftEye, rightEye: e.rightEye, fill });
}

function lockupSvg({
  mascotFill,
  wordmarkFill,
  width = 500,
  height = 160,
  bg = null,
}) {
  const mascotScale = 1.031;
  const mascotX = 26.844;
  const mascotY = 14;
  const rot = -9;
  const e = EXPRESSIONS.idle;
  const bgRect = bg
    ? `<rect width="${width}" height="${height}" fill="${bg}"/>`
    : "";
  const mascot = `<g transform="translate(${mascotX} ${mascotY}) scale(${mascotScale})">
    <g id="hull" transform="rotate(${rot} 64 64)"><path d="${HULL}" fill="${mascotFill}" fill-rule="evenodd"/></g>
    <g id="orbital-ring" transform="rotate(${rot} 64 64)">
      <path d="${RING_LEFT}" fill="${mascotFill}" fill-rule="evenodd"/>
      <path d="${RING_RIGHT}" fill="${mascotFill}" fill-rule="evenodd"/>
    </g>
    <g id="eyes" transform="rotate(${rot} 64 64)">
      <g id="left-eye"><path d="${e.leftEye}" fill="${mascotFill}" fill-rule="evenodd"/></g>
      <g id="right-eye"><path d="${e.rightEye}" fill="${mascotFill}" fill-rule="evenodd"/></g>
    </g>
  </g>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Travis">
  <title>Travis</title>
  ${bgRect}
  ${mascot}
  <path id="wordmark" d="${WORDMARK_PATH}" fill="${wordmarkFill}"/>
</svg>`;
}

function wordmarkOnly(fill) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="88" viewBox="172 36 302 86" role="img" aria-label="Travis wordmark">
  <title>Travis</title>
  <path d="${WORDMARK_PATH}" fill="${fill}"/>
</svg>`;
}

function refineProductIcon(name) {
  const raw = fs.readFileSync(path.join(SRC, `product-icons/${name}.svg`), "utf8");
  const inner = raw.replace(/^<svg[^>]*>|<\/svg>$/g, "").trim();
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" role="img" aria-hidden="true">
  <g stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    ${inner
      .replace(/<g[^>]*>|<\/g>/g, "")
      .replace(/stroke="#073B30"/g, 'stroke="currentColor"')
      .replace(/fill="none"/g, "")}
  </g>
</svg>`;
}

function uiIcon(name, paths) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" role="img" aria-hidden="true">
  <g stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    ${paths}
  </g>
</svg>`;
}

function appIcon(bg, mascotFill) {
  const inner = travisIcon(mascotFill)
    .replace(/.*?<g id="travis">/s, "")
    .replace(/<\/g>\s*<\/svg>/, "");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 128 128" role="img" aria-label="Travis app icon">
  <title>Travis</title>
  <rect width="128" height="128" rx="30" fill="${bg}"/>
  <g transform="translate(14 14) scale(0.781)">
    <g id="travis">${inner}
  </g>
  </g>
</svg>`;
}

// ——— Logos ———
write("logos/travis-wordmark.svg", wordmarkOnly(COLORS.forest));
write("logos/travis-wordmark-light.svg", wordmarkOnly(COLORS.white));
write(
  "logos/travis-lockup.svg",
  lockupSvg({ mascotFill: COLORS.green, wordmarkFill: COLORS.forest })
);
write(
  "logos/travis-lockup-mono.svg",
  lockupSvg({ mascotFill: COLORS.forest, wordmarkFill: COLORS.forest })
);
write(
  "logos/travis-lockup-on-dark.svg",
  lockupSvg({
    mascotFill: COLORS.green,
    wordmarkFill: COLORS.white,
    bg: COLORS.forest,
  })
);
write(
  "logos/travis-lockup-on-light.svg",
  lockupSvg({
    mascotFill: COLORS.green,
    wordmarkFill: COLORS.forest,
    bg: COLORS.canvas,
  })
);

// ——— Mascot ———
write(
  "mascot/travis-body.svg",
  mascotSvg({
    rotate: -9,
    hullOnly: true,
    includeEyes: false,
    leftEye: "",
    rightEye: "",
  })
);

for (const [name, spec] of Object.entries(EXPRESSIONS)) {
  write(
    `mascot/expressions/${name}.svg`,
    mascotSvg({
      rotate: spec.rotate,
      leftEye: spec.leftEye,
      rightEye: spec.rightEye,
    })
  );
}

for (const [name, spec] of Object.entries(POSES)) {
  const exp = EXPRESSIONS[spec.expression];
  write(
    `mascot/poses/${name}.svg`,
    mascotSvg({
      rotate: spec.rotate,
      leftEye: exp.leftEye,
      rightEye: exp.rightEye,
    })
  );
}

// ——— Product icons ———
for (const name of [
  "trips",
  "discover",
  "lists",
  "match",
  "plan",
  "book",
  "tab",
]) {
  write(`icons/product/${name}.svg`, refineProductIcon(name));
}

// ——— UI icons ———
const ui = {
  "vote-yes": '<path d="m4 12 4 4 12-14"/>',
  "vote-maybe":
    '<path d="M5 12h14"/><path d="M12 5v14"/><circle cx="12" cy="12" r="9"/>',
  "vote-no": '<path d="M6 6l12 12M18 6 6 18"/>',
  share:
    '<path d="M16 8l-8 4 8 4V8z"/><path d="M6 6v12a2 2 0 0 0 2 2h8"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  pin: '<path d="M12 22V8"/><path d="M5 8h14l-2 5v4H7v-4L5 8z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  users:
    '<path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1"/><circle cx="9" cy="7" r="3"/><path d="M22 19v-1a3 3 0 0 0-2-2.83"/><path d="M16 4.18a3 3 0 0 1 0 5.64"/>',
  chat:
    '<path d="M21 14a4 4 0 0 1-4 4H8l-5 3V6a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  "chevron-left": '<path d="M14 6l-6 6 6 6"/>',
  "chevron-right": '<path d="M10 6l6 6-6 6"/>',
  check: '<path d="m5 12 4 4 10-10"/>',
  currency:
    '<circle cx="12" cy="12" r="9"/><path d="M9 8.5h4.5a2 2 0 1 1 0 4H9"/><path d="M12 6.5v11"/>',
};
for (const [name, paths] of Object.entries(ui)) {
  write(`icons/ui/${name}.svg`, uiIcon(name, paths));
}

// ——— App icons ———
write("app-icons/icon-primary.svg", appIcon(COLORS.green, COLORS.white));
write("app-icons/icon-dark.svg", appIcon(COLORS.forest, COLORS.green));
write("app-icons/icon-accent.svg", appIcon(COLORS.sky, COLORS.forest));
write(
  "app-icons/favicon.svg",
  `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 128 128" role="img" aria-label="Travis">
  <rect width="128" height="128" rx="28" fill="${COLORS.green}"/>
  <g transform="translate(14 14) scale(0.781)">
    ${travisIcon(COLORS.white).match(/<g id="travis">([\s\S]*)<\/g>\s*<\/svg>/)[1]}
  </g>
</svg>`
);

// ——— OG image ———
const ogMascot = mascotSvg({
  rotate: -14,
  leftEye: EXPRESSIONS.celebrating.leftEye,
  rightEye: EXPRESSIONS.celebrating.rightEye,
  fill: COLORS.green,
})
  .replace('width="128" height="128" viewBox="0 0 128 128"', 'width="280" height="280" viewBox="0 0 128 128"')
  .replace("<title>Travis</title>", "");

write(
  "social/og-image.svg",
  `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="Travis — Travel, made multiplayer.">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${COLORS.canvas}"/>
      <stop offset="100%" stop-color="#E8F5EE"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <circle cx="1050" cy="120" r="180" fill="${COLORS.sunshine}" opacity="0.35"/>
  <circle cx="150" cy="520" r="140" fill="${COLORS.sky}" opacity="0.25"/>
  <circle cx="900" cy="500" r="100" fill="${COLORS.lavender}" opacity="0.3"/>
  <g transform="translate(80 165)">
    ${lockupSvg({ mascotFill: COLORS.green, wordmarkFill: COLORS.forest }).replace(/^[\s\S]*?<title>[^<]*<\/title>/, "").replace(/<\/svg>$/, "")}
  </g>
  <text x="80" y="340" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="42" font-weight="600" fill="${COLORS.forest}">Travel, made multiplayer.</text>
  <text x="80" y="395" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="28" font-weight="500" fill="#557066">Your group's travel agent.</text>
  <g transform="translate(880 175) scale(2.2)">
    ${ogMascot.replace(/^[\s\S]*?<g id="travis">/, '<g id="travis">').replace(/<\/svg>\s*$/, "")}
  </g>
</svg>`
);

console.log("Brand assets written to", ROOT);