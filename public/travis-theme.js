/**
 * Travis appearance: System · Light · Dark
 * Preference key: localStorage.travis_theme = "system" | "light" | "dark"
 * Applies resolved data-theme="light"|"dark" on <html> for zero-flash theming.
 */
(function (global) {
  var KEY = "travis_theme";
  var LIGHT_COLOR = "#073B30";
  var DARK_COLOR = "#171921";
  var LANDING_COLOR = "#CFE4FF";

  function readPref() {
    try {
      var v = localStorage.getItem(KEY);
      if (v === "light" || v === "dark" || v === "system") return v;
    } catch (e) {}
    return "system";
  }

  function systemDark() {
    try {
      return global.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch (e) {
      return false;
    }
  }

  function resolve(pref) {
    var p = pref || readPref();
    if (p === "light") return "light";
    if (p === "dark") return "dark";
    return systemDark() ? "dark" : "light";
  }

  function isMarketingHome() {
    try {
      var path = global.location && global.location.pathname;
      return path === "/" || path === "";
    } catch (e) {
      return false;
    }
  }

  function syncThemeColor(resolved) {
    var color = isMarketingHome()
      ? LANDING_COLOR
      : resolved === "dark"
        ? DARK_COLOR
        : LIGHT_COLOR;
    var nodes = document.querySelectorAll('meta[name="theme-color"]');
    if (!nodes.length) {
      var m = document.createElement("meta");
      m.setAttribute("name", "theme-color");
      m.setAttribute("content", color);
      document.head.appendChild(m);
      return;
    }
    nodes.forEach(function (el) {
      el.setAttribute("content", color);
      el.removeAttribute("media");
    });
  }

  function apply(pref) {
    var preference = pref || readPref();
    if (pref) {
      try {
        localStorage.setItem(KEY, preference);
      } catch (e) {}
    }
    var resolved = resolve(preference);
    var root = document.documentElement;
    var landing = isMarketingHome();
    root.setAttribute("data-theme", resolved);
    root.style.colorScheme = landing ? "light" : resolved;
    if (landing) {
      root.style.backgroundColor = "#F6F5EF";
      if (document.body) document.body.style.backgroundColor = "#F6F5EF";
    }
    syncThemeColor(resolved);
    try {
      global.dispatchEvent(
        new CustomEvent("travis:theme", {
          detail: { preference: preference, resolved: resolved },
        })
      );
    } catch (e) {}
    return { preference: preference, resolved: resolved };
  }

  function bindSystemListener() {
    try {
      var mq = global.matchMedia("(prefers-color-scheme: dark)");
      var onChange = function () {
        if (readPref() === "system") apply("system");
      };
      if (mq.addEventListener) mq.addEventListener("change", onChange);
      else if (mq.addListener) mq.addListener(onChange);
    } catch (e) {}
  }

  // Apply immediately when this file runs (also safe if inlined early)
  apply(readPref());
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindSystemListener);
  } else {
    bindSystemListener();
  }

  global.TravisTheme = {
    KEY: KEY,
    read: readPref,
    resolve: resolve,
    apply: apply,
  };
})(typeof window !== "undefined" ? window : globalThis);
