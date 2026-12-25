export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_KEY = "travis_theme";
export const THEME_LIGHT_COLOR = "#073B30";
export const THEME_DARK_COLOR = "#171921";
export const LANDING_CANVAS_COLOR = "#F6F5EF";
/** Safari / UA chrome on `/` — matches the airy Tuyo-style hero sky. */
export const LANDING_THEME_COLOR = "#CFE4FF";

/** Marketing homepage only — lock light chrome without affecting /app or /plan. */
export function isMarketingHomePath(
  pathname: string = typeof window !== "undefined" ? window.location.pathname : "",
): boolean {
  return pathname === "/" || pathname === "";
}

export function readThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    /* ignore */
  }
  return "system";
}

export function resolveTheme(pref: ThemePreference = readThemePreference()): ResolvedTheme {
  if (pref === "light") return "light";
  if (pref === "dark") return "dark";
  if (typeof window === "undefined") return "light";
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

function syncThemeColor(resolved: ResolvedTheme) {
  if (typeof document === "undefined") return;
  // Homepage keeps light-sky theme-color even when the app would resolve dark.
  const color = isMarketingHomePath()
    ? LANDING_THEME_COLOR
    : resolved === "dark"
      ? THEME_DARK_COLOR
      : THEME_LIGHT_COLOR;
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

export function applyTheme(pref?: ThemePreference): {
  preference: ThemePreference;
  resolved: ResolvedTheme;
} {
  const preference = pref ?? readThemePreference();
  if (typeof window !== "undefined" && pref) {
    try {
      localStorage.setItem(THEME_KEY, preference);
    } catch {
      /* ignore */
    }
  }
  const resolved = resolveTheme(preference);
  if (typeof document !== "undefined") {
    const landing = isMarketingHomePath();
    document.documentElement.setAttribute("data-theme", resolved);
    // Keep UA / Safari chrome light on the marketing homepage only.
    document.documentElement.style.colorScheme = landing ? "light" : resolved;
    if (landing) {
      document.documentElement.style.backgroundColor = LANDING_CANVAS_COLOR;
      document.body.style.backgroundColor = LANDING_CANVAS_COLOR;
    }
    syncThemeColor(resolved);
    window.dispatchEvent(
      new CustomEvent("travis:theme", { detail: { preference, resolved } }),
    );
  }
  return { preference, resolved };
}

/** Inline boot snippet for <head> — keep in sync with public/travis-theme.js */
export const THEME_BOOT_SCRIPT = `(function(){try{var k="travis_theme";var p=localStorage.getItem(k);if(p!=="light"&&p!=="dark"&&p!=="system")p="system";var d=window.matchMedia("(prefers-color-scheme: dark)").matches;var r=p==="dark"||(p==="system"&&d)?"dark":"light";var el=document.documentElement;var landing=location.pathname==="/"||location.pathname==="";el.setAttribute("data-theme",r);el.style.colorScheme=landing?"light":r;if(landing){el.style.backgroundColor="#F6F5EF";}var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",landing?"#CFE4FF":r!=="dark"?"#073B30":"#171921");}catch(e){}})();`;
