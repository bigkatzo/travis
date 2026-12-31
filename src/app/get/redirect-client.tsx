"use client";

import { useEffect } from "react";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { LoadingEscape } from "@/components/app/LoadingEscape";
import {
  WEB_APP_URL,
  detectGetPlatform,
  resolveStoreUrl,
} from "@/lib/get-app";

/** Client redirect so /get HTML still ships Travis title + favicons. */
export function GetAppRedirect() {
  useEffect(() => {
    const platform = detectGetPlatform(navigator.userAgent || "");
    const target =
      platform === "ios" || platform === "android"
        ? resolveStoreUrl(platform)
        : WEB_APP_URL;
    window.location.replace(target);
    if (target === WEB_APP_URL) return;
    // If the store link does not leave this page (missing app, blocked scheme),
    // continue into the web app instead of staying on the splash.
    const fallback = window.setTimeout(() => {
      if (document.visibilityState === "visible") window.location.replace(WEB_APP_URL);
    }, 2500);
    const cancel = () => window.clearTimeout(fallback);
    window.addEventListener("pagehide", cancel, { once: true });
    return () => {
      cancel();
      window.removeEventListener("pagehide", cancel);
    };
  }, []);

  return <><TravisBrandSplash className="min-h-dvh w-full" /><LoadingEscape /></>;
}
