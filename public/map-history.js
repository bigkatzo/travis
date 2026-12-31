/* Remember where the map was opened from in browsers without the Navigation API. */
(function () {
  if (window.navigation || window.__travisMapHistory) return;
  window.__travisMapHistory = true;
  window.addEventListener("click", function (e) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var el = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!el || el.target === "_blank") return;
    try {
      var url = new URL(el.href, location.href);
      var top = window;
      try {
        if (window.top && window.top.location.origin === location.origin) top = window.top;
      } catch (err) {}
      if (url.origin !== location.origin) return;
      if (/(^|\/)map$/.test(url.pathname.replace(/\/+$/, ""))) {
        sessionStorage.setItem("travis_map_entry", JSON.stringify({
          from: top.location.href,
          to: url.pathname + url.search,
          time: Date.now()
        }));
      }
    } catch (err) {}
  }, true);
})();
