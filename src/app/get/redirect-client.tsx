"use client";

import { useEffect } from "react";
import { TravisBrandSplash } from "@/components/app/AppSplash";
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
  }, []);

  return <TravisBrandSplash className="min-h-dvh w-full" />;
}
