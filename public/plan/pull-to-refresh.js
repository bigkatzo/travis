/**
 * Lightweight pull-to-refresh for /plan (window scroll).
 * Touch + gentle wheel-overscroll; skips overlays, maps, and horizontal rows.
 */

const DEFAULT_THRESHOLD = 60;
const DEFAULT_MAX_PULL = 88;
const RESISTANCE = 0.42;
const WHEEL_DECAY_MS = 180;

const IGNORE_CLOSEST =
  [
    ".pill-group",
    ".date-strip",
    ".date-strip-wrap",
    ".hood-row",
    ".gal-track",
    ".currency-row",
    ".card-grid",
    ".home-people",
    ".home-picks",
    ".part-strip",
    "#tripMap",
    ".leaflet-container",
    ".sheet",
    ".choices-sheet",
    ".share-sheet",
    ".curr-replace-sheet",
    ".trip-sw-panel",
    ".travis-msgs",
    ".travis-chips",
    ".noti-panel",
    ".picker-overlay",
    ".bottom-nav",
    ".header",
    "[data-ptr-ignore]",
  ].join(",");

/**
 * @param {{
 *   onRefresh: () => void | Promise<void>,
 *   isBlocked?: () => boolean,
 *   getScrollTop?: () => number,
 *   getTopInset?: () => number,
 *   threshold?: number,
 *   maxPull?: number,
 * }} opts
 */
export function installPullToRefresh(opts) {
  const onRefresh = opts.onRefresh;
  const isBlocked = opts.isBlocked || (() => false);
  const getScrollTop =
    opts.getScrollTop ||
    (() => window.scrollY || document.documentElement.scrollTop || 0);
  const getTopInset = opts.getTopInset || (() => 0);
  const threshold = opts.threshold ?? DEFAULT_THRESHOLD;
  const maxPull = opts.maxPull ?? DEFAULT_MAX_PULL;

  const el = document.createElement("div");
  el.className = "ptr-indicator";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = '<div class="ptr-spinner"></div>';
  document.body.appendChild(el);

  let pulling = false;
  let refreshing = false;
  let startY = 0;
  let startX = 0;
  let pull = 0;
  let armed = false;
  let ignored = false;
  let trackingTouchId = null;
  let wheelPull = 0;
  let wheelTimer = 0;

  function atTop() {
    return getScrollTop() <= 0;
  }

  function shouldIgnoreTarget(target) {
    const node = target instanceof Element ? target : target?.parentElement;
    if (!node) return false;
    if (node.closest?.(IGNORE_CLOSEST)) return true;
    let cur = node;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      try {
        const style = window.getComputedStyle(cur);
        const ox = style.overflowX;
        if (
          (ox === "auto" || ox === "scroll" || ox === "overlay") &&
          cur.scrollWidth > cur.clientWidth + 2
        ) {
          return true;
        }
      } catch {
        /* ignore */
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function paint() {
    const inset = getTopInset();
    const y = inset + Math.round(pull * 0.55);
    const progress = Math.min(1, pull / threshold);
    el.style.setProperty("--ptr-y", `${y}px`);
    el.style.setProperty("--ptr-progress", String(progress));
    el.classList.toggle("ptr-visible", pull > 6 || refreshing);
    el.classList.toggle("ptr-ready", !refreshing && pull >= threshold);
    el.classList.toggle("ptr-busy", refreshing);
  }

  function setPull(px) {
    pull = Math.max(0, Math.min(maxPull, px));
    paint();
  }

  function softReset() {
    pulling = false;
    armed = false;
    ignored = false;
    trackingTouchId = null;
    if (!refreshing) {
      setPull(0);
      el.classList.remove("ptr-visible", "ptr-ready");
    }
  }

  async function trigger() {
    if (refreshing) return;
    refreshing = true;
    setPull(Math.max(pull, threshold * 0.85));
    el.classList.add("ptr-busy", "ptr-visible");
    el.classList.remove("ptr-ready");
    try {
      await onRefresh();
    } finally {
      refreshing = false;
      setPull(0);
      el.classList.remove("ptr-busy", "ptr-visible", "ptr-ready");
      softReset();
    }
  }

  function onTouchStart(e) {
    if (refreshing || isBlocked() || !atTop()) return;
    if (shouldIgnoreTarget(e.target)) return;
    const t = e.changedTouches?.[0] || e.touches?.[0];
    if (!t) return;
    trackingTouchId = t.identifier;
    startY = t.clientY;
    startX = t.clientX;
    pulling = true;
    armed = false;
    ignored = false;
    pull = 0;
  }

  function findTouch(list) {
    if (trackingTouchId == null) return list?.[0] || null;
    for (let i = 0; i < list.length; i++) {
      if (list[i].identifier === trackingTouchId) return list[i];
    }
    return null;
  }

  function onTouchMove(e) {
    if (!pulling || refreshing || isBlocked()) return;
    const t = findTouch(e.touches);
    if (!t) return;
    const dy = t.clientY - startY;
    const dx = t.clientX - startX;

    // Never stall native vertical scroll (finger moving up → page scrolls down).
    if (dy < 0) {
      softReset();
      return;
    }

    if (!armed) {
      // Horizontal or ambiguous swipe → leave the gesture to the browser.
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 0.85) {
        ignored = true;
        softReset();
        return;
      }
      if (dy > 8 && atTop()) armed = true;
      else return;
    }

    if (ignored || !armed) return;
    if (!atTop()) {
      softReset();
      return;
    }

    const next = Math.max(0, dy * RESISTANCE);
    setPull(next);
    // Only claim the gesture once PTR intent is unambiguous (Airbnb/Kayak style).
    const engaged = dy > threshold && dy > Math.abs(dx) * 1.5;
    if (engaged && pull > 0 && e.cancelable) e.preventDefault();
  }

  function onTouchEnd(e) {
    if (!pulling) return;
    const t = findTouch(e.changedTouches);
    if (trackingTouchId != null && (!t || t.identifier !== trackingTouchId)) return;
    const shouldRefresh = armed && !ignored && pull >= threshold && atTop() && !isBlocked();
    softReset();
    if (shouldRefresh) void trigger();
    else if (!refreshing) setPull(0);
  }

  function onTouchCancel() {
    softReset();
    if (!refreshing) setPull(0);
  }

  function onWheel(e) {
    if (refreshing || isBlocked()) return;
    if (shouldIgnoreTarget(e.target)) return;
    if (!atTop()) {
      wheelPull = 0;
      return;
    }
    // Only accumulate upward overscroll (trackpad rubber feel).
    if (e.deltaY >= 0) {
      if (wheelPull > 0) {
        wheelPull = Math.max(0, wheelPull - e.deltaY * 0.35);
        setPull(wheelPull);
      }
      return;
    }

    wheelPull = Math.min(maxPull, wheelPull + Math.abs(e.deltaY) * 0.28);
    setPull(wheelPull);
    window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => {
      if (refreshing) return;
      if (wheelPull >= threshold && atTop() && !isBlocked()) {
        wheelPull = 0;
        void trigger();
      } else {
        wheelPull = 0;
        setPull(0);
      }
    }, WHEEL_DECAY_MS);
  }

  paint();

  document.addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
  document.addEventListener("touchmove", onTouchMove, { passive: false, capture: true });
  document.addEventListener("touchend", onTouchEnd, { passive: true, capture: true });
  document.addEventListener("touchcancel", onTouchCancel, { passive: true, capture: true });
  window.addEventListener("wheel", onWheel, { passive: true, capture: true });

  return function dispose() {
    document.removeEventListener("touchstart", onTouchStart, true);
    document.removeEventListener("touchmove", onTouchMove, true);
    document.removeEventListener("touchend", onTouchEnd, true);
    document.removeEventListener("touchcancel", onTouchCancel, true);
    window.removeEventListener("wheel", onWheel, true);
    window.clearTimeout(wheelTimer);
    el.remove();
  };
}
