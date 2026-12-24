"use client";

import { useEffect } from "react";
import { applyTheme, readThemePreference } from "@/lib/theme";

/** Keeps data-theme in sync with travis_theme + system preference changes. */
export function ThemeSync() {
  useEffect(() => {
    applyTheme();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (readThemePreference() === "system") applyTheme("system");
    };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", onChange);
      else mq.removeListener(onChange);
    };
  }, []);
  return null;
}
