"use client";

import { useEffect, useRef } from "react";

const THRESHOLD = 60;
const MAX_PULL = 88;
const RESISTANCE = 0.42;
const WHEEL_DECAY_MS = 180;

const IGNORE_CLOSEST = [
  "[data-ptr-ignore]",
  '[role="dialog"]',
  "[aria-modal='true']",
].join(",");

export type UsePullToRefreshOptions = {
  onRefresh: () => void | Promise<void>;
  /** When true, gestures are ignored. */
  disabled?: boolean;
  threshold?: number;
  maxPull?: number;
  /** Extra top inset for the indicator (px). */
  topInset?: number;
};

/**
 * Window-scroll pull-to-refresh with a minimal Travis-green spinner.
 * Skips when overlays/dialogs are open or the gesture starts on horizontal rows.
 */
export function usePullToRefresh({
  onRefresh,
  disabled = false,
  threshold = THRESHOLD,
  maxPull = MAX_PULL,
  topInset = 12,
}: UsePullToRefreshOptions) {
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    if (disabled || typeof window === "undefined") return;

    const el = document.createElement("div");
    el.className = "travis-ptr";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = '<div class="travis-ptr-spinner"></div>';
    document.body.appendChild(el);

    let pulling = false;
    let refreshing = false;
    let startY = 0;
    let startX = 0;
    let pull = 0;
    let armed = false;
    let ignored = false;
    let trackingTouchId: number | null = null;
    let wheelPull = 0;
    let wheelTimer = 0;

    function atTop() {
      return (window.scrollY || document.documentElement.scrollTop || 0) <= 0;
    }

    function isBlocked() {
      if (disabled) return true;
      if (document.body.getAttribute("data-body-scroll-locked") === "true") return true;
      if (document.querySelector("[aria-modal='true']:not([hidden])")) return true;
      return false;
    }

    function shouldIgnoreTarget(target: EventTarget | null) {
      const node =
        target instanceof Element ? target : (target as Node | null)?.parentElement;
      if (!node) return false;
      if (node.closest?.(IGNORE_CLOSEST)) return true;
      let cur: Element | null = node;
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
      const y = topInset + Math.round(pull * 0.55);
      const progress = Math.min(1, pull / threshold);
      el.style.setProperty("--ptr-y", `${y}px`);
      el.style.setProperty("--ptr-progress", String(progress));
      el.classList.toggle("travis-ptr-visible", pull > 6 || refreshing);
      el.classList.toggle("travis-ptr-ready", !refreshing && pull >= threshold);
      el.classList.toggle("travis-ptr-busy", refreshing);
    }

    function setPull(px: number) {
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
        el.classList.remove("travis-ptr-visible", "travis-ptr-ready");
      }
    }

    async function trigger() {
      if (refreshing) return;
      refreshing = true;
      setPull(Math.max(pull, threshold * 0.85));
      el.classList.add("travis-ptr-busy", "travis-ptr-visible");
      el.classList.remove("travis-ptr-ready");
      try {
        await onRefreshRef.current();
      } finally {
        refreshing = false;
        setPull(0);
        el.classList.remove("travis-ptr-busy", "travis-ptr-visible", "travis-ptr-ready");
        softReset();
      }
    }

    function onTouchStart(e: TouchEvent) {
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

    function findTouch(list: TouchList | undefined) {
      if (!list?.length) return null;
      if (trackingTouchId == null) return list[0];
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === trackingTouchId) return list[i];
      }
      return null;
    }

    function onTouchMove(e: TouchEvent) {
      if (!pulling || refreshing || isBlocked()) return;
      const t = findTouch(e.touches);
      if (!t) return;
      const dy = t.clientY - startY;
      const dx = t.clientX - startX;

      if (!armed) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          ignored = true;
          softReset();
          return;
        }
        if (dy > 8 && atTop()) armed = true;
        else if (dy < -4) {
          softReset();
          return;
        }
      }

      if (ignored || !armed) return;
      if (!atTop() && dy <= 0) {
        softReset();
        return;
      }

      setPull(Math.max(0, dy * RESISTANCE));
      if (pull > 0 && e.cancelable) e.preventDefault();
    }

    function onTouchEnd(e: TouchEvent) {
      if (!pulling) return;
      const t = findTouch(e.changedTouches);
      if (trackingTouchId != null && (!t || t.identifier !== trackingTouchId)) return;
      const shouldRefresh =
        armed && !ignored && pull >= threshold && atTop() && !isBlocked();
      softReset();
      if (shouldRefresh) void trigger();
      else if (!refreshing) setPull(0);
    }

    function onTouchCancel() {
      softReset();
      if (!refreshing) setPull(0);
    }

    function onWheel(e: WheelEvent) {
      if (refreshing || isBlocked()) return;
      if (shouldIgnoreTarget(e.target)) return;
      if (!atTop()) {
        wheelPull = 0;
        return;
      }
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

    return () => {
      document.removeEventListener("touchstart", onTouchStart, true);
      document.removeEventListener("touchmove", onTouchMove, true);
      document.removeEventListener("touchend", onTouchEnd, true);
      document.removeEventListener("touchcancel", onTouchCancel, true);
      window.removeEventListener("wheel", onWheel, true);
      window.clearTimeout(wheelTimer);
      el.remove();
    };
  }, [disabled, threshold, maxPull, topInset]);
}
