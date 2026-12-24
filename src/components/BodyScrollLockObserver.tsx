"use client";

import { useEffect } from "react";
import { installOverlayScrollLockObserver } from "@/lib/scroll-lock";

/** Keeps body scroll locked whenever any overlay with data-scroll-lock / aria-modal is open. */
export function BodyScrollLockObserver() {
  useEffect(() => installOverlayScrollLockObserver(), []);
  return null;
}
