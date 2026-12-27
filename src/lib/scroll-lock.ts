"use client";

/**
 * iOS Safari-safe body scroll lock.
 * Ref-counted so nested sheets/modals/drawers unlock only when the last one closes.
 * Optional MutationObserver keeps lock in sync with open overlay DOM signals.
 */

import { useEffect, useRef } from "react";

type SavedStyles = {
  htmlOverflow: string;
  htmlOverscroll: string;
  bodyOverflow: string;
  bodyOverscroll: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
  bodyPaddingRight: string;
  htmlPadComp: string;
};

let lockCount = 0;
let savedScrollY = 0;
let savedStyles: SavedStyles | null = null;
let restoring = false;
let touchGuardAttached = false;

const SCROLLABLE_INSIDE =
  ".sheet, .choices-sheet, .curr-replace-sheet, .travis-msgs, .travis-chips, .noti-panel, .picker-overlay, [data-scroll-lock-scroll]";

/** Plan + Next overlay roots that mean "background must not scroll". */
export const OVERLAY_OPEN_SELECTOR = [
  "#splash:not(.hidden)",
  "#pickerOverlay:not(.hidden)",
  "#sheetBackdrop:not(.hidden)",
  "#currReplaceBackdrop:not(.hidden)",
  "#travisSheet:not(.hidden)",
  "#notiPanel:not(.hidden)",
  "#choicesBackdrop:not(.hidden)",
  '[data-scroll-lock="open"]',
  '[aria-modal="true"]:not(.hidden)',
].join(", ");

export function getBodyScrollLockCount() {
  return lockCount;
}

export function isBodyScrollLocked() {
  return lockCount > 0;
}

export function isScrollLockRestoring() {
  return restoring;
}

function allowsTouchScroll(target: EventTarget | null): boolean {
  let el: Element | null =
    target instanceof Element ? target : (target as Node | null)?.parentElement ?? null;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.matches?.(SCROLLABLE_INSIDE)) return true;
    if (el.hasAttribute?.("data-scroll-lock-scroll")) return true;
    try {
      const style = window.getComputedStyle(el);
      const oy = style.overflowY;
      const ox = style.overflowX;
      const yScrollable =
        (oy === "auto" || oy === "scroll" || oy === "overlay") &&
        el.scrollHeight > el.clientHeight + 1;
      const xScrollable =
        (ox === "auto" || ox === "scroll" || ox === "overlay") &&
        el.scrollWidth > el.clientWidth + 1;
      if (yScrollable || xScrollable) return true;
    } catch {
      /* ignore */
    }
    el = el.parentElement;
  }
  return false;
}

function onTouchMove(e: TouchEvent) {
  if (lockCount <= 0) return;
  if (allowsTouchScroll(e.target)) return;
  if (e.cancelable) e.preventDefault();
}

function attachTouchGuard() {
  if (touchGuardAttached) return;
  document.addEventListener("touchmove", onTouchMove, { passive: false });
  touchGuardAttached = true;
}

function detachTouchGuard() {
  if (!touchGuardAttached) return;
  document.removeEventListener("touchmove", onTouchMove);
  touchGuardAttached = false;
}

function scrollbarWidth() {
  return Math.max(0, window.innerWidth - document.documentElement.clientWidth);
}

function applyLockStyles() {
  const html = document.documentElement;
  const body = document.body;
  savedScrollY = window.scrollY || html.scrollTop || 0;
  const sbw = scrollbarWidth();
  savedStyles = {
    htmlOverflow: html.style.overflow,
    htmlOverscroll: html.style.overscrollBehavior,
    bodyOverflow: body.style.overflow,
    bodyOverscroll: body.style.overscrollBehavior,
    bodyPosition: body.style.position,
    bodyTop: body.style.top,
    bodyLeft: body.style.left,
    bodyRight: body.style.right,
    bodyWidth: body.style.width,
    bodyPaddingRight: body.style.paddingRight,
    htmlPadComp: html.style.getPropertyValue("--scrollbar-compensation"),
  };
  html.style.overflow = "hidden";
  html.style.overscrollBehavior = "none";
  body.style.overflow = "hidden";
  body.style.overscrollBehavior = "none";
  body.style.position = "fixed";
  body.style.top = `-${savedScrollY}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "100%";
  // Compensate disappearing scrollbar so fixed chrome / content don't shift sideways.
  if (sbw > 0) {
    body.style.paddingRight = `${sbw}px`;
    html.style.setProperty("--scrollbar-compensation", `${sbw}px`);
  }
  body.setAttribute("data-body-scroll-locked", "true");
  attachTouchGuard();
}

function clearLockStyles() {
  const y = savedScrollY || 0;
  const html = document.documentElement;
  const body = document.body;
  const saved = savedStyles;
  if (saved) {
    html.style.overflow = saved.htmlOverflow;
    html.style.overscrollBehavior = saved.htmlOverscroll;
    body.style.overflow = saved.bodyOverflow;
    body.style.overscrollBehavior = saved.bodyOverscroll;
    body.style.position = saved.bodyPosition;
    body.style.top = saved.bodyTop;
    body.style.left = saved.bodyLeft;
    body.style.right = saved.bodyRight;
    body.style.width = saved.bodyWidth;
    body.style.paddingRight = saved.bodyPaddingRight;
    if (saved.htmlPadComp) html.style.setProperty("--scrollbar-compensation", saved.htmlPadComp);
    else html.style.removeProperty("--scrollbar-compensation");
  }
  body.removeAttribute("data-body-scroll-locked");
  savedStyles = null;
  savedScrollY = 0;
  detachTouchGuard();
  restoring = true;
  window.scrollTo(0, y);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      restoring = false;
    });
  });
}

/** Acquire one lock token. First acquire freezes the page at the current scrollY. */
export function lockBodyScroll() {
  if (typeof document === "undefined") return;
  if (lockCount === 0) applyLockStyles();
  lockCount += 1;
}

/** Release one lock token. Scroll restores only when the count hits zero. */
export function unlockBodyScroll() {
  if (typeof document === "undefined") return;
  if (lockCount <= 0) return;
  lockCount -= 1;
  if (lockCount > 0) return;
  clearLockStyles();
}

/** Force-clear every token (tests / emergency). Prefer balanced unlocks. */
export function resetBodyScrollLock() {
  if (typeof document === "undefined") return;
  if (lockCount <= 0) return;
  lockCount = 0;
  clearLockStyles();
}

export function countOpenOverlays(root: ParentNode = document): number {
  try {
    return root.querySelectorAll(OVERLAY_OPEN_SELECTOR).length;
  } catch {
    return 0;
  }
}

let observerHeld = false;
let observer: MutationObserver | null = null;
let observerRaf = 0;

function syncObserverLock() {
  if (typeof document === "undefined") return;
  const open = countOpenOverlays() > 0;
  if (open && !observerHeld) {
    lockBodyScroll();
    observerHeld = true;
  } else if (!open && observerHeld) {
    unlockBodyScroll();
    observerHeld = false;
  }
}

function scheduleObserverSync() {
  if (observerRaf) return;
  observerRaf = requestAnimationFrame(() => {
    observerRaf = 0;
    syncObserverLock();
  });
}

/**
 * Watch class/attribute changes so any open sheet/modal/drawer locks scroll
 * even if a call site forgets lockBodyScroll / unlockBodyScroll.
 * Holds a single ref-count token while ≥1 overlay matches.
 */
export function installOverlayScrollLockObserver(
  root: ParentNode = document,
): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return () => {};
  }
  if (observer) {
    syncObserverLock();
    return uninstallOverlayScrollLockObserver;
  }
  observer = new MutationObserver(scheduleObserverSync);
  const node = root === document ? document.documentElement : (root as Node);
  observer.observe(node, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "hidden", "aria-hidden", "aria-modal", "data-scroll-lock"],
  });
  syncObserverLock();
  return uninstallOverlayScrollLockObserver;
}

export function uninstallOverlayScrollLockObserver() {
  if (observerRaf) {
    cancelAnimationFrame(observerRaf);
    observerRaf = 0;
  }
  observer?.disconnect();
  observer = null;
  if (observerHeld) {
    unlockBodyScroll();
    observerHeld = false;
  }
}

/**
 * React helper: lock while `locked` is true. Safe with nested callers via ref-count.
 * Prefer also setting `data-scroll-lock="open"` on the overlay when the plan observer is mounted.
 */
export function useBodyScrollLock(locked: boolean) {
  const held = useRef(false);
  useEffect(() => {
    if (locked && !held.current) {
      lockBodyScroll();
      held.current = true;
    } else if (!locked && held.current) {
      unlockBodyScroll();
      held.current = false;
    }
    return () => {
      if (held.current) {
        unlockBodyScroll();
        held.current = false;
      }
    };
  }, [locked]);
}
