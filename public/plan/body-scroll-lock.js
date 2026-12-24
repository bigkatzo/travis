/**
 * iOS Safari-safe background scroll lock for /plan.
 * Ref-counted manual locks + MutationObserver for any open sheet/modal/drawer.
 */

const SCROLLABLE =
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

const OPEN_SELECTOR = [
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

let lockCount = 0;
let observerWantsLock = false;
let applied = false;
let savedY = 0;
let savedStyles = null;
let touchGuardBound = false;
/** True while restoring scroll after unlock — header chrome must ignore the jump. */
let scrollLockRestoring = false;

export function isBodyScrollLockRestoring() {
  return scrollLockRestoring;
}
let observer = null;
let observerRaf = 0;

function isScrollableTarget(target) {
  const node = target instanceof Element ? target : target?.parentElement;
  if (!node) return false;
  return Boolean(node.closest(SCROLLABLE));
}

function onTouchMove(e) {
  if (!applied) return;
  if (isScrollableTarget(e.target)) return;
  if (e.cancelable) e.preventDefault();
}

function bindTouchGuard() {
  if (touchGuardBound) return;
  document.addEventListener("touchmove", onTouchMove, { passive: false });
  touchGuardBound = true;
}

function unbindTouchGuard() {
  if (!touchGuardBound) return;
  document.removeEventListener("touchmove", onTouchMove);
  touchGuardBound = false;
}

function applyLock() {
  if (applied) return;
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
  if (!applied) return;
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
  scrollLockRestoring = true;
  window.scrollTo(0, y);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      scrollLockRestoring = false;
    });
  });
}

function reconcile() {
  const want = lockCount > 0 || observerWantsLock;
  if (want) applyLock();
  else releaseLock();
}

export function lockBodyScroll() {
  lockCount += 1;
  reconcile();
}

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

export function anyBodyScrollLockOverlayOpen(root = document) {
  try {
    return Boolean(root.querySelector(OPEN_SELECTOR));
  } catch {
    return false;
  }
}

function syncObserverLock() {
  observerWantsLock = anyBodyScrollLockOverlayOpen();
  reconcile();
}

function scheduleObserverSync() {
  if (observerRaf) return;
  observerRaf = requestAnimationFrame(() => {
    observerRaf = 0;
    syncObserverLock();
  });
}

export function startBodyScrollLockObserver(root = document) {
  if (observer) {
    syncObserverLock();
    return stopBodyScrollLockObserver;
  }
  observer = new MutationObserver(() => scheduleObserverSync());
  const target = root instanceof Document ? root.documentElement : root;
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
  if (observerRaf) {
    cancelAnimationFrame(observerRaf);
    observerRaf = 0;
  }
  observer?.disconnect();
  observer = null;
  observerWantsLock = false;
  reconcile();
}
