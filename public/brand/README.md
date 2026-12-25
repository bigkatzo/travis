# Travis brand assets

Vector brand kit for the Travis Voyager identity. All artwork is hand-structured SVG (no embedded rasters).

## Colors

| Name | Hex |
|------|-----|
| Travis Green | `#19C76B` |
| Deep Forest | `#073B30` |
| Sunshine | `#FFDA55` |
| Lavender | `#A58BF6` |
| Sky | `#65B8F5` |
| Tangerine | `#FF9B62` |
| Canvas | `#F6F5EF` |

## Directory index

### `logos/`

| File | Description |
|------|-------------|
| `travis-wordmark.svg` | Deep Forest wordmark only |
| `travis-wordmark-light.svg` | White wordmark for dark backgrounds |
| `travis-lockup.svg` | Voyager mascot + Travis wordmark |
| `travis-lockup-mono.svg` | Single-color lockup (Deep Forest) |
| `travis-lockup-on-dark.svg` | Lockup on Deep Forest background |
| `travis-lockup-on-light.svg` | Lockup on Canvas background |

### `mascot/`

| File | Description |
|------|-------------|
| `voyager-body.svg` | Hull + orbital ring only (`currentColor`, no eyes) |
| `expressions/idle.svg` | Default attentive eyes |
| `expressions/thinking.svg` | Asymmetric angled eyes |
| `expressions/searching.svg` | Wide focused eyes |
| `expressions/found.svg` | Wink + smile |
| `expressions/concerned.svg` | Worried angled eyes |
| `expressions/waiting.svg` | Small neutral eyes |
| `expressions/celebrating.svg` | Happy arcs |
| `expressions/sleeping.svg` | Closed horizontal eyes |
| `poses/cruise.svg` | Idle eyes, −9° tilt |
| `poses/bank.svg` | Searching eyes, +12° bank |
| `poses/lift-off.svg` | Celebrating eyes, −18° lift |

Mascot SVGs use `#hull`, `#orbital-ring`, `#left-eye`, and `#right-eye` groups for animation.

### `icons/product/`

`trips.svg`, `discover.svg`, `lists.svg`, `match.svg`, `plan.svg`, `book.svg`, `tab.svg`

### `icons/ui/`

`vote-yes.svg`, `vote-maybe.svg`, `vote-no.svg`, `share.svg`, `copy.svg`, `pin.svg`, `lock.svg`, `users.svg`, `chat.svg`, `plus.svg`, `close.svg`, `chevron-left.svg`, `chevron-right.svg`, `check.svg`, `currency.svg`

### `app-icons/`

| File | Description |
|------|-------------|
| `icon-primary.svg` | Travis Green tile, white Voyager |
| `icon-dark.svg` | Deep Forest tile, green Voyager |
| `icon-accent.svg` | Sky tile, forest Voyager |
| `favicon.svg` | 32×32 favicon source |
| `favicon-16.png` | 16×16 PNG |
| `favicon-32.png` | 32×32 PNG |
| `apple-touch-icon-180.png` | 180×180 PNG |
| `icon-192.png` | 192×192 PWA icon |
| `icon-512.png` | 512×512 PWA icon |
| `maskable-512.png` | Maskable safe-zone icon |

### `social/`

| File | Description |
|------|-------------|
| `og-image.svg` | 1200×630 light cream Open Graph (active default) |
| `og-image.png` | Raster of the active cream OG card |
| `og-image-green.svg` | 1200×630 flat `#19C76B` alternate |
| `og-image-green.png` | Raster of the flat green alternate |

### `appstore/`

| File | Description |
|------|-------------|
| `appstore-preview-grid.png` | 5-up overview banner for App Store screenshots |
| `01-multiplayer.png` | 1290×2796 · Travel, made multiplayer. |
| `02-group-chat.png` | 1290×2796 · Drop Travis in the chat. |
| `03-explore-vote.png` | 1290×2796 · Vote on flights & stays. |
| `04-live-plan.png` | 1290×2796 · One live group plan. |
| `05-clear-tabs.png` | 1290×2796 · Settle payments. |

### `animations/`

| File | Description |
|------|-------------|
| `voyager-motion.css` | Bob, cruise, bank, lift-off, blink; respects `prefers-reduced-motion` |

### `preview/`

| File | Description |
|------|-------------|
| `index.html` | Static gallery of assets with motion demos |

## Related public files

- `/public/favicon.svg`: copy of `app-icons/favicon.svg`
- `/public/site.webmanifest`: PWA manifest (theme Deep Forest / Canvas)

## Regenerating

```bash
node scripts/build-brand-assets.mjs   # SVG kit from /tmp/travis-assets/travis-brand
npm install --no-save sharp to-ico    # one-off for favicon raster exports
node scripts/generate-favicons.mjs    # ICO + PNG set from public/icon.svg
node scripts/generate-apple-touch.mjs # white Voyager on #19C76B squircle
```

Open `public/brand/preview/index.html` in a browser to review the kit.