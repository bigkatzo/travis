"use client";

import { useBodyScrollLockObserver } from "@/lib/body-scroll-lock";

/** Mount once so any open dialog/sheet/drawer inherits iOS-safe background scroll lock. */
export function BodyScrollLock() {
  useBodyScrollLockObserver(true);
  return null;
}
