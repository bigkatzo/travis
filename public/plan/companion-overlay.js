/* Keep the trip alive while Keys or Wallet is open above it. */
(function () {
  "use strict";
  var overlay = null;
  var frame = null;
  var returnFocus = null;
  var top = window;
  try {
    if (window.top && window.top.location.origin === location.origin) top = window.top;
  } catch (e) {}

  function key(code) {
    code = String(code || "").toLowerCase();
    return /^(mad-?9k4x7p2q|madr27|rafa-maia-madrid-2027|demo-madrid)$/.test(code)
      ? "rafa-maia-madrid-2027" : code;
  }
  function route(raw) {
    try {
      var u = new URL(raw, location.href);
      if (u.origin !== location.origin) return null;
      var p = u.pathname.replace(/\/+$/, "") || "/";
      var m = p.match(/^\/(?:demo\/madrid|t\/([A-Za-z0-9_-]+))(?:\/(explore|plan|tab|votes|map|keys|wallet))?$/);
      if (m) {
        var demo = p.indexOf("/demo/madrid") === 0;
        return { url: u, trip: demo ? "rafa-maia-madrid-2027" : key(m[1]), section: m[2] || "home" };
      }
      if (p === "/keys" || p === "/wallet" || p === "/map") {
        return { url: u, trip: key(u.searchParams.get("trip") || "rafa-maia-madrid-2027"), section: p.slice(1) };
      }
      return null;
    } catch (e) { return null; }
  }
  function plain(e) {
    return !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  }
  function anchor(e, doc) {
    var el = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement;
    return el ? el.closest("a[href]") : null;
  }
  function close() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    frame = null;
    delete window.__travisCompanionOverlay;
    var focus = returnFocus;
    returnFocus = null;
    if (focus && (!focus.isConnected || !focus.getClientRects().length)) {
      focus = document.getElementById("brandHomeBtn");
    }
    if (focus && focus.focus) focus.focus({ preventScroll: true });
  }
  function hostRoute(url) {
    var target = route(url);
    if (!overlay || !target) return false;
    var hostTrip = window.__travisTripNavigation ? key(window.__travisTripNavigation.context()) : null;
    var shown = null;
    try { shown = route(frame.contentWindow.location.href); } catch (e) {}
    var element = null;
    if (target.section === "keys" || target.section === "wallet") return false;
    if (target.trip !== hostTrip && !(shown && target.trip === shown.trip)) return false;
    var menu = target.url.searchParams.get("tripMenu");
    if (menu && /^(invite|settings|help)$/.test(menu)) {
      element = document.querySelector('#deskRail [data-rail-action="' + menu + '"]');
    } else if (target.section === "map") {
      element = document.getElementById("deskRailMap");
    } else {
      var nav = target.section === "votes" ? "results" : target.section;
      element = document.querySelector('#deskRail [data-nav="' + nav + '"]');
    }
    if (!element) return false;
    var mapOverlay = document.getElementById("homeMapOverlay");
    close();
    if (target.section === "map" && mapOverlay && !mapOverlay.hidden) return true;
    if (mapOverlay && !mapOverlay.hidden) document.getElementById("homeMapClose").click();
    if (target.section !== "map" && !menu) {
      var current = route(top.location.href);
      if (current && current.section === target.section) return true;
    }
    element.click();
    return true;
  }
  function bindFrame() {
    if (!frame) return;
    try {
      var doc = frame.contentDocument;
      if (!doc || doc.URL === "about:blank") return;
      doc.addEventListener("click", function (e) {
        if (!plain(e)) return;
        var a = anchor(e, doc);
        if (!a || a.target === "_blank" || a.hasAttribute("download") || a.classList.contains("tc-back")) return;
        var target = route(a.href);
        // Menu links between Keys and Wallet stay inside the overlay.
        if (target && (target.section === "keys" || target.section === "wallet")) {
          var current = route(doc.defaultView.location.href);
          if (current && current.trip === target.trip) a.target = "_self";
        }
        if (hostRoute(a.href)) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }, true);
      doc.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && !e.defaultPrevented && !doc.querySelector("[data-trip-menu]")) {
          e.preventDefault();
          close();
        }
      });
    } catch (e) {}
  }
  function open(url, trigger) {
    if (overlay) {
      frame.src = url;
      return true;
    }
    try { sessionStorage.removeItem("travis_companion_entry"); } catch (e) {}
    returnFocus = trigger || document.activeElement;
    overlay = document.createElement("div");
    overlay.id = "tripCompanionOverlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    var r = route(url);
    var title = r && r.section === "wallet" ? "Wallet" : "Booking codes";
    overlay.setAttribute("aria-label", title);
    overlay.style.cssText = "position:fixed;inset:0;z-index:1100;background:var(--bg,#f6f5ef);";
    frame = document.createElement("iframe");
    frame.id = "tripCompanionFrame";
    frame.title = title;
    frame.setAttribute("allow", "clipboard-write; payment; geolocation");
    frame.style.cssText = "display:block;width:100%;height:100%;border:0;";
    frame.addEventListener("load", bindFrame);
    frame.src = url;
    overlay.appendChild(frame);
    document.body.appendChild(overlay);
    window.__travisCompanionOverlay = { frame: frame, close: close, navigate: hostRoute };
    frame.focus({ preventScroll: true });
    return true;
  }

  window.addEventListener("click", function (e) {
    if (!plain(e)) return;
    var a = anchor(e, document);
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    var r = route(a.href);
    if (!r || (r.section !== "keys" && r.section !== "wallet")) return;
    e.preventDefault();
    open(r.url.href, a);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && overlay) {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    }
  }, true);
})();
