"use client";

/**
 * iOS Safari-safe background scroll lock.
 * Ref-counted manual locks + optional MutationObserver for any open sheet/modal/drawer.
 */
import { useEffect } from "react";

type SavedStyles = {
  htmlOverscroll: string;
  bodyOverscroll: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
  bodyOverflow: string;
};

let lockCount = 0;
let observerWantsLock = false;
let applied = false;
let savedY = 0;
let savedStyles: SavedStyles | null = null;
let touchGuardBound = false;
let restoring = false;
let observer: MutationObserver | null = null;
let observerRaf = 0;

/** Selectors for scrollable regions inside open overlays (native scroll allowed). */
export const BODY_SCROLL_LOCK_SCROLLABLE =
  [
    "[data-scroll-lock-scroll]",
    "[data-assistant-scroll]",
    ".sheet",
    ".curr-replace-sheet",
    ".curr-replace-list",
    ".choices-sheet",
    ".noti-panel",
    ".picker-overlay",
    "#travisMsgs",
    "#travisChips",
    ".travis-msgs",
    ".travis-chips",
  ].join(",");

/**
 * Open overlay markers. Any match means the page behind should not scroll.
 * Includes future sheets that use role=dialog + aria-modal, or data-body-scroll-lock.
 */
export const BODY_SCROLL_LOCK_OPEN_SELECTOR = [
  '[role="dialog"][aria-modal="true"]:not(.hidden)',
  "[data-body-scroll-lock]:not(.hidden):not([hidden])",
  "#sheetBackdrop:not(.hidden)",
  "#currReplaceBackdrop:not(.hidden)",
  "#choicesBackdrop:not(.hidden)",
  "#travisSheet:not(.hidden)",
  "#travisBackdrop:not(.hidden)",
  "#notiPanel:not(.hidden)",
  "#notiBackdrop:not(.hidden)",
  "#pickerOverlay:not(.hidden)",
  ".splash:not(.hidden)",
  ".sheet-backdrop:not(.hidden)",
  ".choices-backdrop:not(.hidden)",
  ".travis-backdrop:not(.hidden)",
  ".noti-backdrop:not(.hidden)",
  ".picker-overlay:not(.hidden)",
].join(",");

function isScrollableTarget(target: EventTarget | null): boolean {
  const node =
    target instanceof Element
      ? target
      : target && "parentElement" in target
        ? (target as Node).parentElement
        : null;
  if (!node) return false;
  return Boolean(node.closest(BODY_SCROLL_LOCK_SCROLLABLE));
}

function onTouchMove(e: TouchEvent) {
  if (!applied) return;
  if (isScrollableTarget(e.target)) return;
  if (e.cancelable) e.preventDefault();
}

function bindTouchGuard() {
  if (touchGuardBound || typeof document === "undefined") return;
  document.addEventListener("touchmove", onTouchMove, { passive: false });
  touchGuardBound = true;
}

function unbindTouchGuard() {
  if (!touchGuardBound || typeof document === "undefined") return;
  document.removeEventListener("touchmove", onTouchMove);
  touchGuardBound = false;
}

function applyLock() {
  if (applied || typeof document === "undefined") return;
  const html = document.documentElement;
  const body = document.body;
  savedY = window.scrollY || html.scrollTop || 0;
  savedStyles = {
    htmlOverscroll: html.style.overscrollBehavior,
    bodyOverscroll: body.style.overscrollBehavior,
    bodyPosition: body.style.position,
    bodyTop: body.style.top,
    bodyLeft: body.style.left,
    bodyRight: body.style.right,
    bodyWidth: body.style.width,
    bodyOverflow: body.style.overflow,
  };
  html.style.overscrollBehavior = "none";
  body.style.overscrollBehavior = "none";
  body.style.position = "fixed";
  body.style.top = `-${savedY}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "100%";
  body.style.overflow = "hidden";
  body.dataset.bodyScrollLocked = "true";
  html.dataset.bodyScrollLocked = "true";
  applied = true;
  bindTouchGuard();
}

function releaseLock() {
  if (!applied || typeof document === "undefined") return;
  const html = document.documentElement;
  const body = document.body;
  const y = savedY;
  const saved = savedStyles;
  if (saved) {
    html.style.overscrollBehavior = saved.htmlOverscroll;
    body.style.overscrollBehavior = saved.bodyOverscroll;
    body.style.position = saved.bodyPosition;
    body.style.top = saved.bodyTop;
    body.style.left = saved.bodyLeft;
    body.style.right = saved.bodyRight;
    body.style.width = saved.bodyWidth;
    body.style.overflow = saved.bodyOverflow;
  }
  delete body.dataset.bodyScrollLocked;
  delete html.dataset.bodyScrollLocked;
  savedStyles = null;
  savedY = 0;
  applied = false;
  unbindTouchGuard();
  restoring = true;
  window.scrollTo(0, y);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      restoring = false;
    });
  });
}

function reconcile() {
  const want = lockCount > 0 || observerWantsLock;
  if (want) applyLock();
  else releaseLock();
}

/** Acquire one ref-counted lock. Pair with unlockBodyScroll. */
export function lockBodyScroll() {
  lockCount += 1;
  reconcile();
}

/** Release one ref-counted lock. Restores scroll only when nothing else holds the lock. */
export function unlockBodyScroll() {
  if (lockCount === 0) return;
  lockCount -= 1;
  reconcile();
}

export function getBodyScrollLockCount() {
  return lockCount;
}

export function isBodyScrollLocked() {
  return applied || lockCount > 0 || observerWantsLock;
}

export function isBodyScrollLockRestoring() {
  return restoring;
}

export function anyBodyScrollLockOverlayOpen(
  root: ParentNode = typeof document !== "undefined" ? document : (null as unknown as ParentNode),
) {
  if (!root || typeof document === "undefined") return false;
  try {
    return Boolean(root.querySelector(BODY_SCROLL_LOCK_OPEN_SELECTOR));
  } catch {
    return false;
  }
}

function syncObserverLock() {
  observerWantsLock = anyBodyScrollLockOverlayOpen();
  reconcile();
}

function scheduleObserverSync() {
  if (typeof window === "undefined") return;
  if (observerRaf) return;
  observerRaf = window.requestAnimationFrame(() => {
    observerRaf = 0;
    syncObserverLock();
  });
}

/**
 * Watch the DOM for open sheets/modals/drawers and keep the lock in sync.
 * Safe to call multiple times (idempotent). Returns a stop function.
 */
export function startBodyScrollLockObserver(root: ParentNode = document): () => void {
  if (typeof MutationObserver === "undefined") {
    syncObserverLock();
    return () => {
      observerWantsLock = false;
      reconcile();
    };
  }
  if (observer) {
    syncObserverLock();
    return stopBodyScrollLockObserver;
  }
  observer = new MutationObserver(() => scheduleObserverSync());
  const target = root instanceof Document ? root.documentElement : (root as Node);
  observer.observe(target, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "hidden", "aria-hidden", "aria-modal", "data-body-scroll-lock", "style"],
  });
  syncObserverLock();
  return stopBodyScrollLockObserver;
}

export function stopBodyScrollLockObserver() {
  if (observerRaf && typeof window !== "undefined") {
    window.cancelAnimationFrame(observerRaf);
    observerRaf = 0;
  }
  observer?.disconnect();
  observer = null;
  observerWantsLock = false;
  reconcile();
}

/** React helper: lock while `locked` is true. */
export function useBodyScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [locked]);
}

/** Mount once (e.g. root layout) so dynamically added dialogs inherit the lock. */
export function useBodyScrollLockObserver(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    return startBodyScrollLockObserver(document);
  }, [enabled]);
}
