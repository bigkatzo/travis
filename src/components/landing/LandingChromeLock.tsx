"use client";

import { useEffect } from "react";
import { applyTheme, LANDING_CANVAS_COLOR, LANDING_THEME_COLOR } from "@/lib/theme";

function setThemeColor(color: string) {
  const nodes = document.querySelectorAll('meta[name="theme-color"]');
  if (!nodes.length) {
    const m = document.createElement("meta");
    m.setAttribute("name", "theme-color");
    m.setAttribute("content", color);
    document.head.appendChild(m);
    return;
  }
  nodes.forEach((el) => {
    el.setAttribute("content", color);
    el.removeAttribute("media");
  });
}

/**
 * Keeps Safari chrome + overscroll on the marketing homepage in the
 * art-directed light palette without changing app Appearance / data-theme.
 */
export function LandingChromeLock() {
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;

    const lock = () => {
      html.style.backgroundColor = LANDING_CANVAS_COLOR;
      body.style.backgroundColor = LANDING_CANVAS_COLOR;
      // Prefer light UA chrome while this route is mounted; data-theme stays
      // whatever ThemeSync resolved so /app and /plan keep working after nav.
      html.style.colorScheme = "light";
      setThemeColor(LANDING_THEME_COLOR);
    };

    lock();
    window.addEventListener("travis:theme", lock);
    return () => {
      window.removeEventListener("travis:theme", lock);
      html.style.backgroundColor = "";
      body.style.backgroundColor = "";
      applyTheme();
    };
  }, []);

  return null;
}
