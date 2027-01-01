// Shared basemap, fitting and lifecycle for every Travis map.
function mapDistance(a, b) {
  const r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r;
  let dLng = b[1] - a[1];
  while (dLng > 180) dLng -= 360;
  while (dLng < -180) dLng += 360;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng * r / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}
function localPoints(points, preferred) {
  if (!points.length) return preferred ? [preferred] : [];
  let focus = preferred;
  if (!focus || !points.some((p) => mapDistance(p, focus) <= 30)) {
    const step = Math.max(1, Math.ceil(points.length / 120));
    let best = -1;
    for (let i = 0; i < points.length; i += step) {
      let score = 0;
      for (const p of points) {
        const d = mapDistance(points[i], p);
        if (d <= 12) score += 1;
        else if (d <= 30) score += 0.25;
      }
      if (score > best) {
        best = score;
        focus = points[i];
      }
    }
  }
  const center = focus;
  const sorted = points.map((p) => ({ p, d: mapDistance(p, center) })).sort((a, b) => a.d - b.d);
  const core = sorted.filter((x) => x.d <= 12).map((x) => x.p);
  if (core.length >= 3) {
    const extra = sorted.filter((x) => x.d > 12 && x.d <= 18).map((x) => x.p);
    return [...core, ...extra];
  }
  const wider = sorted.filter((x) => x.d <= 30).map((x) => x.p);
  if (wider.length) return wider;
  return [sorted[0].p];
}
function openingPoints(points, preferred) {
  const local = localPoints(points, preferred);
  if (local.length < 8) return local;
  // Focus the opening view on the main group, leaving isolated places available by panning.
  let center = preferred;
  if (!center || !local.some(p => mapDistance(p, center) <= 12)) {
    center = [
      local.map(p => p[0]).sort((a, b) => a - b)[Math.floor(local.length / 2)],
      local.map(p => p[1]).sort((a, b) => a - b)[Math.floor(local.length / 2)],
    ];
  }
  const sorted = local.map(p => ({ p, d: mapDistance(p, center) })).sort((a, b) => a.d - b.d);
  const median = sorted[Math.floor(sorted.length / 2)].d;
  const percentile = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.9) - 1)].d;
  const cutoff = Math.max(2, median * 2.5, percentile);
  return sorted.filter(x => x.d <= cutoff).map(x => x.p);
}

function tripViewPoints(input) {
  const { places, cities, center, city } = input;
  const local = places.filter((p) => p.layer !== "flights");
  if (city != null) {
    const c = cities.find((x) => x.index === city);
    const cc = c && c.lat != null && c.lng != null ? [c.lat, c.lng] : null;
    const pts2 = local.filter((p) => p.cityIndex === city || p.cityIndex == null && cc && mapDistance([p.lat, p.lng], cc) <= 18).map((p) => [p.lat, p.lng]);
    const fitted2 = openingPoints(pts2, cc);
    return fitted2.length ? fitted2 : cc ? [cc] : [];
  }
  if (cities.length > 1) {
    const out = [];
    for (const c of cities) {
      const pts2 = tripViewPoints({ places, cities, center, city: c.index });
      out.push(...pts2);
    }
    if (out.length) return normalizeLongitudes(out);
  }
  const pts = local.map((p) => [p.lat, p.lng]);
  const fitted = openingPoints(pts, center);
  if (center && fitted.length && fitted.length < 8 && fitted.every((p) => mapDistance(p, center) > 3) && fitted.every((p) => mapDistance(p, center) <= 30)) fitted.push(center);
  return normalizeLongitudes(fitted);
}
function normalizeLongitudes(points) {
  if (!points.length) return points;
  const ref = points[0][1];
  return points.map(([lat, lng]) => {
    let x = lng;
    while (x - ref > 180) x -= 360;
    while (x - ref < -180) x += 360;
    return [lat, x];
  });
}
function measureMapPadding(el) {
  const rect = el.getBoundingClientRect();
  const width = el.clientWidth;
  const height = el.clientHeight;
  if (!el.closest(".lm-stage")) {
    const compact = height < 260;
    const side = Math.min(width * 0.18, compact ? 36 : 48);
    const p = { top: compact ? 28 : 36, bottom: compact ? 44 : 56, left: side, right: side };
    const venue = el.querySelector(".stay-map-venue-btn");
    if (venue && venue.getBoundingClientRect().height) p.bottom = Math.max(p.bottom, 64);
    const nav = document.querySelector(".bottom-nav");
    if (nav && el.id === "tripMap") {
      const nr = nav.getBoundingClientRect();
      if (nr.height && nr.top < rect.bottom && nr.bottom > rect.top && nr.top > rect.top + height / 2) {
        p.bottom = Math.max(p.bottom, rect.bottom - nr.top + 28);
      }
    }
    const container = el.parentElement || el;
    const preview = container.querySelector(".map-preview:not([hidden])");
    if (preview) {
      const pr = preview.getBoundingClientRect();
      if (pr.height) p.bottom = Math.max(p.bottom, rect.bottom - pr.top + 18);
    }
    const maxV = height * 0.6;
    if (p.top + p.bottom > maxV) {
      const k = maxV / (p.top + p.bottom);
      p.top *= k; p.bottom *= k;
    }
    return p;
  }
  const stage = el.closest(".lm-stage");
  const narrow = window.innerWidth <= 700;
  let top = 56;
  let bottom = 20;
  for (const selector of [".lm-toolbar", ".lm-cities"]) {
    const node = stage.querySelector(selector);
    if (!node) continue;
    const items = selector === ".lm-toolbar" ? Array.from(node.children) : [node];
    for (const item of items) {
      if (item.classList.contains("lm-map-controls") && narrow) continue;
      const r = item.getBoundingClientRect();
      if (r.width && r.height && r.top < rect.top + height / 2) top = Math.max(top, r.bottom - rect.top);
    }
  }
  const controls = stage.querySelector(".lm-map-controls");
  if (controls && narrow) {
    const r = controls.getBoundingClientRect();
    if (r.height) bottom = Math.max(bottom, rect.bottom - r.top);
  }
  const attribution = stage.querySelector(".leaflet-control-attribution");
  if (attribution) {
    const r = attribution.getBoundingClientRect();
    if (r.height && r.top > rect.top + height / 2) bottom = Math.max(bottom, rect.bottom - r.top);
  }
  const side = narrow ? 48 : 88;
  const p = {
    top: top + 30,
    bottom: bottom + (narrow ? 44 : 48),
    left: side,
    right: narrow ? side : side + 24
  };
  const maxV = height * 0.62;
  if (p.top + p.bottom > maxV) {
    const scale = maxV / (p.top + p.bottom);
    p.top *= scale;
    p.bottom *= scale;
  }
  const maxH = width * 0.5;
  if (p.left + p.right > maxH) {
    const scale = maxH / (p.left + p.right);
    p.left *= scale;
    p.right *= scale;
  }
  return p;
}
function fitMapPoints(map, points, el, animate = false, maxZoom = 14, minZoom = -Infinity) {
  if (!points.length || !map || !el.clientWidth || !el.clientHeight) return;
  const pts = normalizeLongitudes(points);
  const p = measureMapPadding(el);
  const minLat = Math.min(...pts.map((x) => x[0]));
  const maxLat = Math.max(...pts.map((x) => x[0]));
  const minLng = Math.min(...pts.map((x) => x[1]));
  const maxLng = Math.max(...pts.map((x) => x[1]));
  const single = mapDistance([minLat, minLng], [maxLat, maxLng]) < 0.15;
  const limit = single ? Math.min(maxZoom, 13) : maxZoom;
  const nw = map.project([maxLat, minLng], 0);
  const se = map.project([minLat, maxLng], 0);
  const dx = Math.abs(se.x - nw.x);
  const dy = Math.abs(se.y - nw.y);
  const availableW = Math.max(40, el.clientWidth - p.left - p.right);
  const availableH = Math.max(40, el.clientHeight - p.top - p.bottom);
  let zoom = limit;
  if (!single) {
    const scale = Math.min(dx > 0 ? availableW / dx : Infinity, dy > 0 ? availableH / dy : Infinity);
    zoom = Math.min(limit, Math.log2(scale));
    const snap = map.options?.zoomSnap || 0.5;
    zoom = Math.floor(zoom / snap) * snap;
  }
  zoom = Math.max(zoom, Math.min(minZoom, maxZoom));
  zoom = Math.max(map.getMinZoom?.() ?? -Infinity, Math.min(map.getMaxZoom?.() ?? Infinity, zoom));
  const a = map.project([maxLat, minLng], zoom);
  const b = map.project([minLat, maxLng], zoom);
  const cx = (a.x + b.x) / 2 + (p.right - p.left) / 2;
  const cy = (a.y + b.y) / 2 + (p.bottom - p.top) / 2;
  const center = map.unproject([cx, cy], zoom);
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  map.setView(center, zoom, { animate: animate && !reduced });
}
export {
  fitMapPoints,
  mapDistance,
  measureMapPadding,
  normalizeLongitudes,
  tripViewPoints
};


let libraryLoader = null;
let libraryPromise = null;
export function setMapboxLoader(loader) { libraryLoader = loader; }

function loadAsset(kind, href, key) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector("[" + key + "]");
    if (existing) {
      if (existing.dataset.loaded === "1" || (kind === "link" && existing.sheet)) return resolve();
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Map asset unavailable")), { once: true });
      return;
    }
    const el = document.createElement(kind);
    if (kind === "link") { el.rel = "stylesheet"; el.href = href; }
    else { el.src = href; el.async = true; }
    el.setAttribute(key, "1");
    el.addEventListener("load", () => { el.dataset.loaded = "1"; resolve(); }, { once: true });
    el.addEventListener("error", () => { el.remove(); reject(new Error("Map asset unavailable")); }, { once: true });
    document.head.appendChild(el);
  });
}

export function loadSharedMapStyles() {
  if (typeof document === "undefined") return Promise.resolve();
  return loadAsset("link", "/plan/shared-map.css", "data-travis-map-style").catch(() => {});
}

export function loadLeafletMap() {
  if (typeof window === "undefined") return Promise.reject(new Error("Map requires a browser"));
  const existingLeaflet = document.querySelector('link[href="/plan/vendor/leaflet.css"]');
  const styles = Promise.all([
    existingLeaflet ? Promise.resolve() : loadAsset("link", "/plan/vendor/leaflet.css", "data-leaflet-css").catch(() => {}),
    loadSharedMapStyles(),
  ]);
  const lib = window.L ? Promise.resolve(window.L) :
    loadAsset("script", "/plan/vendor/leaflet.js", "data-leaflet").then(() => {
      if (!window.L) throw new Error("Leaflet failed");
      return window.L;
    });
  return Promise.all([lib, styles]).then(([L]) => L);
}

function loadMapbox() {
  const styles = loadSharedMapStyles();
  if (libraryLoader) return Promise.all([libraryLoader(), styles]).then(([m]) => [m]);
  if (!libraryPromise) {
    const css = loadAsset("link", "/api/maps/library/mapbox-gl.css", "data-mapbox-css");
    const js = window.mapboxgl ? Promise.resolve() :
      loadAsset("script", "/api/maps/library/mapbox-gl.js", "data-mapbox-js");
    libraryPromise = Promise.all([css, js]).then(() => {
      if (!window.mapboxgl) throw new Error("Mapbox unavailable");
      return window.mapboxgl;
    }).catch(e => { libraryPromise = null; throw e; });
  }
  return Promise.all([libraryPromise, styles]).then(([m]) => [m]);
}

export function preloadMapbox() {
  if (typeof window !== "undefined") void loadMapbox().catch(() => {});
}

let configPromise = null;
export function loadMapToken() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (!configPromise) {
    configPromise = fetch("/api/maps/config")
      .then(r => r.ok ? r.json() : null)
      .then(j => typeof j?.token === "string" && j.token.startsWith("pk.") ? j.token : null)
      .catch(() => { configPromise = null; return null; });
  }
  return configPromise;
}

/** Wait until a map is visible. Reject if its element is removed before it appears. */
export function whenMapVisible(el, { margin = 80 } = {}) {
  return new Promise((resolve, reject) => {
    if (!el) { reject(new Error("Missing map")); return; }
    let done = false, io = null, mo = null;
    const finish = (error) => {
      if (done) return;
      done = true;
      io?.disconnect(); mo?.disconnect();
      if (error) reject(error); else resolve();
    };
    if (!("IntersectionObserver" in window)) { finish(); return; }
    io = new IntersectionObserver(entries => {
      if (!el.isConnected) { finish(new Error("Map removed")); return; }
      if (entries.some(e => e.isIntersecting) && el.clientWidth > 0 && el.clientHeight > 0) finish();
    }, { rootMargin: margin + "px" });
    io.observe(el);
    mo = new MutationObserver(() => { if (!el.isConnected) finish(new Error("Map removed")); });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  });
}

const LAND = "#171921";
const SURFACE = "#222531";
const WATER = "#163833";
const WATERWAY = "#1b443b";
const LABEL = "#b9b3a6";
const MAPBOX_ATTRIBUTION = '<a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noopener">Mapbox</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> <a href="https://www.mapbox.com/map-feedback/" target="_blank" rel="noopener">Improve this map</a>';
function brandMapboxStyle(map) {
  const gl = map;
  for (const layer of gl.getStyle()?.layers ?? []) {
    const id = layer.id;
    const source = layer["source-layer"] ?? "";
    const paint = (name, value) => gl.setPaintProperty(id, name, value);
    if (layer.type === "background") {
      paint("background-color", LAND);
    } else if (layer.type === "symbol") {
      if (id === "poi-label" || id === "airport-label" || id === "road-label-simple") {
        const minZoom = id === "airport-label" ? 12 : id === "poi-label" ? 14 : 13;
        gl.setLayerZoomRange(id, minZoom, layer.maxzoom ?? 24);
      }
      if (id === "poi-label") {
        gl.setFilter(id, ["all", ["<=", ["coalesce", ["get", "filterrank"], 99], 0], ["!=", ["get", "name"], ""]]);
        gl.setLayoutProperty(id, "text-padding", 12);
      }
      if (id === "natural-point-label" || id === "natural-line-label") {
        gl.setLayoutProperty(id, "visibility", "none");
        continue;
      }
      const major = id === "settlement-major-label" || id === "country-label";
      const water = /water/.test(id);
      paint("text-color", major ? "#c9c3b6" : water ? "#829d93" : LABEL);
      paint("text-halo-color", water ? WATER : LAND);
      paint("text-halo-width", 1.2);
      paint("text-opacity", major ? 0.95 : 0.82);
    } else if (layer.type === "fill") {
      if (source === "water") paint("fill-color", WATER);
      else if (id === "national-park") paint("fill-color", "#192b27");
      else if (id === "building") {
        paint("fill-color", SURFACE);
        paint("fill-outline-color", "#292c38");
      } else if (source === "aeroway") paint("fill-color", SURFACE);
      else if (id === "landuse") paint("fill-color", "#1b1e27");
      else paint("fill-color", LAND);
    } else if (layer.type === "line") {
      if (source === "waterway") paint("line-color", WATERWAY);
      else if (source === "admin") paint("line-color", id.endsWith("-bg") ? LAND : "#363844");
      else if (source === "structure") paint("line-color", LAND);
      else if (source === "road") {
        if (id.startsWith("tunnel-")) paint("line-color", "#20232d");
        else if (/motorway|trunk/.test(id)) paint("line-color", "#3b3e4b");
        else if (/major|secondary|tertiary/.test(id)) paint("line-color", "#343744");
        else if (/path|pedestrian|steps|cycleway/.test(id)) paint("line-color", "#252832");
        else paint("line-color", "#2d303c");
      } else if (source === "aeroway") paint("line-color", "#343744");
      else paint("line-color", "#2d303c");
    }
  }
}
function createMapboxLayer(L, token, callbacks) {
  const VectorLayer = L.Layer.extend({
    options: { attribution: MAPBOX_ATTRIBUTION },
    getAttribution() {
      return MAPBOX_ATTRIBUTION;
    },
    onAdd(map) {
      this._map = map;
      let removed = false;
      let loaded = false;
      let gl = null;
      let frame = 0;
      const host = map.getContainer();
      const container = document.createElement("div");
      container.className = "lm-vector";
      // Size the vector layer independently of when the shared stylesheet arrives.
      Object.assign(container.style, {
        position: "absolute", inset: "0", width: "100%", height: "100%",
        zIndex: "0", pointerEvents: "none", overflow: "hidden",
      });
      container.style.opacity = "0";
      host.insertBefore(container, host.firstChild);
      const sync = (center = map.getCenter(), zoom = map.getZoom()) => {
        if (!gl || removed) return;
        const targetZoom = Math.max(0, zoom - 1);
        const current = gl.getCenter();
        if (!gl.isMoving() && Math.abs(gl.getZoom() - targetZoom) < 1e-8 &&
            Math.abs(current.lat - center.lat) < 1e-9 && Math.abs(current.lng - center.lng) < 1e-9) return;
        gl.jumpTo({ center: [center.lng, center.lat], zoom: targetZoom });
      };
      const move = () => sync();
      const zoomAnimation = (e) => {
        if (!gl || removed) return;
        gl.easeTo({
          center: [e.center.lng, e.center.lat],
          zoom: Math.max(0, e.zoom - 1),
          duration: 250,
          easing: (t) => t
        });
      };
      let resizing = false;
      const resize = () => {
        if (!gl || removed || resizing) return;
        const w = host.clientWidth, h = host.clientHeight;
        if (!w || !h || !host.isConnected) return;
        resizing = true;
        try {
          // Compare with the actual canvas: Mapbox itself can resize while hidden,
          // even when the outer container later returns to its previous dimensions.
          const canvas = gl.getCanvas();
          if (Math.abs(parseFloat(canvas.style.width) - w) > 0.1 ||
              Math.abs(parseFloat(canvas.style.height) - h) > 0.1 ||
              !Number.isFinite(parseFloat(canvas.style.width)) ||
              !Number.isFinite(parseFloat(canvas.style.height)) ||
              canvas.width === 0 || canvas.height === 0) {
            gl.resize();
          }
          if (!map._animatingZoom) sync();
          gl.triggerRepaint();
        } finally {
          resizing = false;
        }
      };
      this._refresh = resize;
      const observer = new ResizeObserver(resize);
      observer.observe(host);
      observer.observe(container);
      map.on("move", move);
      map.on("moveend", move);
      map.on("resize", resize);
      map.on("zoomanim", zoomAnimation);
      const cleanup = () => {
        if (removed) return;
        removed = true;
        window.clearTimeout(timer);
        window.cancelAnimationFrame(frame);
        observer.disconnect();
        map.off("move", move);
        map.off("moveend", move);
        map.off("resize", resize);
        map.off("zoomanim", zoomAnimation);
        this._refresh = null;
        try {
          gl?.remove();
        } catch {
        }
        gl = null;
        container.remove();
      };
      const fail = () => {
        if (removed) return;
        cleanup();
        window.setTimeout(callbacks.onFailure, 0);
      };
      const timer = window.setTimeout(() => {
        if (!loaded) fail();
      }, 12e3);
      this._cleanup = cleanup;
      void loadMapbox().then(([module]) => {
        if (removed) return;
        const MapGL = module.default ?? module;
        const Ctor = MapGL.Map ?? MapGL.default?.Map;
        const center = map.getCenter();
        gl = new Ctor({
          container,
          accessToken: token,
          style: "mapbox://styles/mapbox/dark-v11",
          center: [center.lng, center.lat],
          zoom: Math.max(0, map.getZoom() - 1),
          interactive: false,
          attributionControl: false,
          logoPosition: "bottom-left",
          projection: "mercator",
          trackResize: false,
          fadeDuration: 150,
          pixelRatio: Math.min(window.devicePixelRatio || 1, 2)
        });
        const vector = gl;
        // Use layout dimensions, unaffected by opening animations or parent transforms.
        // Never replace a valid canvas with Mapbox's default 400 x 300 size while hidden.
        if (typeof vector._updateContainerDimensions === "function") {
          vector._updateContainerDimensions = () => {
            const w = host.clientWidth, h = host.clientHeight;
            if (w && h) {
              vector._containerWidth = w;
              vector._containerHeight = h;
            }
          };
        }
        resize();
        vector.on("style.load", () => {
          if (removed) return;
          try {
            brandMapboxStyle(vector);
          } catch {
            fail();
          }
        });
        vector.on("error", (event) => {
          if (removed) return;
          const status = event.error?.status;
          if (!loaded || status === 401 || status === 403) fail();
        });
        vector.on("webglcontextlost", fail);
        vector.on("load", () => {
          if (removed) return;
          loaded = true;
          window.clearTimeout(timer);
          refreshMapSize(map);
          resize();
          frame = window.requestAnimationFrame(() => {
            if (removed) return;
            resize();
            container.classList.add("is-ready");
            container.style.opacity = "";
            callbacks.onReady();
          });
        });
      }).catch(fail);
    },
    onRemove() {
      this._cleanup?.();
      this._map = null;
    }
  });
  return new VectorLayer();
}
export {
  MAPBOX_ATTRIBUTION,
  brandMapboxStyle,
  createMapboxLayer
};


const basemapRefreshers = new WeakMap();

export function refreshMapSize(map) {
  basemapRefreshers.get(map)?.();
}

/** Keep both vector and raster basemaps aligned with the visible container on every surface. */
function bindBasemapResize(map, refresh) {
  const host = map.getContainer();
  let stopped = false, pending = 0;
  let timers = [];
  const listeners = [];
  const run = () => {
    if (stopped) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h || !host.isConnected) return;
    try {
      if (host.closest("[hidden]")) return;
    } catch {}
    const size = map.getSize();
    const changed = size.x !== w || size.y !== h;
    if (changed && !map._animatingZoom) map.invalidateSize({ pan: false });
    refresh();
    if (hidden) {
      hidden = false;
      if (!host.closest(".lm-stage")) layoutExistingMap(map);
    }
    if (changed) map.fire("travisresize");
  };
  basemapRefreshers.set(map, run);
  // Leaflet also listens for window resizes. Ignore those while the map is hidden
  // so its center and markers survive until the container is shown again.
  const invalidate = map.invalidateSize;
  const guardedInvalidate = function (options) {
    if (!host.clientWidth || !host.clientHeight) return map;
    return invalidate.call(map, options);
  };
  map.invalidateSize = guardedInvalidate;
  let hidden = false;
  const visibility = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
    if (!host.clientWidth || !host.clientHeight) hidden = true;
    else if (hidden) schedule();
  }) : null;
  visibility?.observe(host);
  const schedule = () => {
    if (stopped || pending) return;
    pending = window.requestAnimationFrame(() => {
      pending = 0;
      run();
    });
  };
  const viewport = () => {
    schedule();
    for (const timer of timers) window.clearTimeout(timer);
    timers = [150, 400].map(delay => window.setTimeout(() => {
      if (!stopped) run();
    }, delay));
  };
  const on = (target, event, fn, options) => {
    if (!target) return;
    target.addEventListener(event, fn, options);
    listeners.push(() => target.removeEventListener(event, fn, options));
  };
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
  observer?.observe(host);
  if (host.parentElement) observer?.observe(host.parentElement);

  const windows = [window];
  let parentFrame = null;
  try {
    if (window.parent !== window && window.parent.location.origin === window.location.origin) {
      windows.push(window.parent);
      parentFrame = window.frameElement;
      if (parentFrame) observer?.observe(parentFrame);
    }
  } catch { /* Cross-origin embeds still observe their own viewport. */ }

  for (const win of windows) {
    on(win, "resize", viewport);
    on(win, "orientationchange", viewport);
    on(win, "pageshow", viewport);
    on(win.visualViewport, "resize", viewport);
    const ended = e => {
      const target = e.target;
      if (!target || typeof target.contains !== "function") return;
      const ownHost = win === window ? host : parentFrame;
      if (ownHost && target.contains(ownHost)) schedule();
    };
    on(win.document, "transitionend", ended, true);
    on(win.document, "animationend", ended, true);
  }
  on(document, "visibilitychange", () => { if (!document.hidden) viewport(); });
  on(window, "message", e => {
    if (e.origin !== window.location.origin || e.source !== window.parent) return;
    if (e.data?.type === "travis-map-open" || e.data?.type === "travis-map-resize") viewport();
  });

  const stop = () => {
    if (stopped) return;
    stopped = true;
    visibility?.disconnect();
    if (map.invalidateSize === guardedInvalidate) map.invalidateSize = invalidate;
    window.cancelAnimationFrame(pending);
    for (const timer of timers) window.clearTimeout(timer);
    observer?.disconnect();
    for (const off of listeners) off();
    map.off("unload", stop);
    if (basemapRefreshers.get(map) === run) basemapRefreshers.delete(map);
  };
  map.on("unload", stop);
  schedule();
  return { run, viewport, stop };
}

/** Install the same basemap and fallback chain on any Leaflet map. */
export function attachBasemap(L, map, options = {}) {
  const host = map.getContainer();
  host.classList.add("travis-map");
  map.attributionControl?.setPrefix(false);
  loadSharedMapStyles();
  let base = null, labels = null, removed = false;
  let loaded = 0, errors = 0;
  let mode = "pending";

  const clear = () => {
    if (base && map.hasLayer(base)) map.removeLayer(base);
    if (labels && map.hasLayer(labels)) map.removeLayer(labels);
    base = null; labels = null;
    loaded = 0; errors = 0;
  };
  const install = (token) => {
    if (removed) return;
    clear();
    if (mode === "mapbox" && token) {
      const vector = createMapboxLayer(L, token, {
        onReady: () => {
          if (removed || base !== vector) return;
          options.onRecover?.();
          options.onReady?.();
        },
        onFailure: () => {
          if (removed || base !== vector) return;
          mode = "esri";
          install(token);
        },
      });
      base = vector;
    } else if (mode === "esri") {
      base = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 19, maxNativeZoom: 16,
        attribution: "Esri, HERE, Garmin, &copy; OpenStreetMap",
      });
      labels = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 19, maxNativeZoom: 16, className: "lm-labels",
      });
    } else {
      mode = "osm";
      base = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, className: "lm-inverted",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      });
    }
    if (mode !== "mapbox") {
      const current = base;
      current.on("tileload", () => {
        if (removed || base !== current) return;
        loaded++;
        options.onRecover?.();
        options.onReady?.();
      });
      current.on("tileerror", () => {
        if (removed || base !== current) return;
        errors++;
        if (errors >= 3 && loaded === 0) {
          if (mode === "esri") { mode = "osm"; install(token); }
          else options.onError?.();
        }
      });
    }
    base.addTo(map);
    labels?.addTo(map);
    lifecycle?.run();
  };
  let lifecycle = null;
  const start = token => {
    if (removed) return;
    mode = typeof token === "string" && token.startsWith("pk.") ? "mapbox" : "esri";
    install(token);
  };
  lifecycle = bindBasemapResize(map, () => {
    if (removed || !base) return;
    if (mode === "mapbox") base._refresh?.();
    else {
      // Update raster coverage without discarding tiles that are already loaded.
      if (!map._animatingZoom) {
        base._update?.();
        labels?._update?.();
      }
    }
  });
  const detach = () => {
    if (removed) return;
    removed = true;
    lifecycle?.stop();
    map.off("unload", detach);
  };
  map.on("unload", detach);
  if ("token" in options) start(options.token);
  else void loadMapToken().then(start);
  return {
    remove() {
      if (removed) return;
      clear();
      detach();
    },
  };
}

/** Refit only when the container changes size, preserving the user's later interactions unless requested. */
export function watchMapResize(map, refit, options = {}) {
  const el = map.getContainer();
  let width = el.clientWidth, height = el.clientHeight;
  let frame = 0, touched = false;
  const touch = () => { touched = true; };
  map.on("dragstart", touch);
  map.on("zoomstart", e => {
    if (!programmatic.has(map) && touchedPointer) touch();
  });
  let touchedPointer = false;
  const pointer = e => { if (e.target?.closest?.(".leaflet-control-zoom")) touch(); touchedPointer = true; };
  const endPointer = () => { setTimeout(() => { touchedPointer = false; }, 350); };
  el.addEventListener("pointerdown", pointer, { passive: true });
  el.addEventListener("keydown", pointer);
  window.addEventListener("pointerup", endPointer, { passive: true });
  const wheel = () => touch();
  el.addEventListener("wheel", wheel, { passive: true });
  const observer = new ResizeObserver(() => {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h || (w === width && h === height)) return;
    width = w; height = h;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const run = () => {
        map.invalidateSize({ pan: false });
        if (!touched || options.alwaysRefit) refit();
      };
      runProgrammatic(map, run);
    });
  });
  observer.observe(el);
  const stop = () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    el.removeEventListener("pointerdown", pointer);
    el.removeEventListener("keydown", pointer);
    el.removeEventListener("wheel", wheel);
    window.removeEventListener("pointerup", endPointer);
    map.off("dragstart", touch);
    map.off("unload", stop);
  };
  map.on("unload", stop);
  return { stop, reset() { touched = false; } };
}
const programmatic = new WeakSet();
function runProgrammatic(map, fn) {
  programmatic.add(map);
  try { fn(); } finally { setTimeout(() => programmatic.delete(map), 0); }
}

export const MAP_ICONS = {
  stays: '<path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6M3 15h18M5 10V6h14v4M3 18v2m18-2v2"/>',
  activities: '<path d="m12 3 2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.2 6-.9Z"/>',
  food: '<path d="M7 3v8m-3-8v5a3 3 0 0 0 6 0V3m-3 8v10M17 3c-2 3-2 7 0 9v9m0-18v9"/>',
  anchors: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11Z"/><circle cx="12" cy="10" r="2.5"/>',
};
export function mapIconSvg(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (MAP_ICONS[name] || MAP_ICONS.anchors) + "</svg>";
}

/** Coordinate all place layers in one projected clustering pass. */
export function clusterMapPlaces(input, options = {}) {
  const zoom = options.zoom ?? 12;
  const mobile = options.mobile !== false;
  const radius = zoom >= 17 ? 0 : zoom >= 16 ? 42 : zoom >= 14 ? (mobile ? 58 : 52) : (mobile ? 70 : 60);
  let groups = [];
  const describe = (g) => {
    if (g.items.length === 1) {
      const p = g.items[0];
      return { w: p.w, h: p.h };
    }
    return { w: g.items.length > 99 ? 70 : 58, h: 36 };
  };
  const conflict = (a, b) => {
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    if (radius && Math.hypot(dx, dy) < radius) return true;
    const as = describe(a), bs = describe(b);
    const gap = zoom >= 17 ? 6 : 12;
    return dx < (as.w + bs.w) / 2 + gap && dy < (as.h + bs.h) / 2 + gap;
  };
  const merge = (a, b) => {
    const n = a.items.length, m = b.items.length;
    a.x = (a.x * n + b.x * m) / (n + m);
    a.y = (a.y * n + b.y * m) / (n + m);
    a.items.push(...b.items);
  };
  for (const item of input) {
    const single = { items: [item], x: item.x, y: item.y };
    let best = null, bestDistance = Infinity;
    for (const g of groups) {
      if (!conflict(g, single)) continue;
      const d = Math.hypot(g.x - item.x, g.y - item.y);
      if (d < bestDistance) { best = g; bestDistance = d; }
    }
    if (best) merge(best, single);
    else groups.push(single);
  }

  // Recentering a merged group can bring it into contact with another group.
  let changed = true;
  while (changed) {
    changed = false;
    const next = [];
    for (const g of groups) {
      const hit = next.find(other => conflict(other, g));
      if (hit) { merge(hit, g); changed = true; }
      else next.push(g);
    }
    groups = next;
  }

  // Keep dense mobile views readable by consolidating the closest visible groups.
  if (zoom < 16 && options.width && options.height) {
    const limit = mobile ? 10 : 24;
    const inside = g => g.x >= 0 && g.y >= 0 && g.x <= options.width && g.y <= options.height;
    for (;;) {
      const visible = groups.filter(inside);
      if (visible.length <= limit) break;
      let first = null, second = null, distance = Infinity;
      for (let i = 0; i < visible.length; i++) {
        for (let j = i + 1; j < visible.length; j++) {
          const d = Math.hypot(visible[i].x - visible[j].x, visible[i].y - visible[j].y);
          if (d < distance) { first = visible[i]; second = visible[j]; distance = d; }
        }
      }
      if (!first || !second) break;
      merge(first, second);
      groups.splice(groups.indexOf(second), 1);
    }
  }
  return groups.map(g => ({ indices: g.items.map(p => p.index), x: g.x, y: g.y }));
}

/** Place markers and their labels without covering each other or the map controls. */

export function layoutMapMarkers(host, items, options = {}) {
  if (!host || !host.clientWidth || !host.clientHeight) return;
  const bounds = host.getBoundingClientRect();
  const stage = host.closest(".lm-stage") || host.parentElement || host;
  const occupied = [];
  const overlap = (a, b) =>
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const box = (r, pad = 0) => ({ left: r.left - pad, top: r.top - pad, right: r.right + pad, bottom: r.bottom + pad });

  const obstacles = [...stage.querySelectorAll(".lm-toolbar > *, .lm-map-controls, .lm-cities button, .lm-zoom, .lm-detail, .map-preview:not([hidden]), .stay-map-venue-btn, .leaflet-control-zoom"),
      ...host.querySelectorAll(".leaflet-control-attribution, .mapboxgl-ctrl-logo")];
  if (!host.closest(".lm-stage")) obstacles.push(...document.querySelectorAll(".bottom-nav, #explore-stays.map-mode .view-fab"));
  for (const node of obstacles) {
    if (node.matches(".lm-map-controls") && window.innerWidth > 700) {
      // Desktop controls are still obstacles.
    }
    const r = node.getBoundingClientRect();
    if (r.width && r.height && getComputedStyle(node).visibility !== "hidden" && overlap(r, bounds) > 0) occupied.push(box(r, 3));
  }
  const controls = occupied.slice();
  const ordered = [...items].filter(it => it.marker?.getElement?.()).sort((a, b) => b.priority - a.priority);
  const measured = [];
  const unresolved = [];
  // Batch resets before measuring to reduce layout thrashing.
  for (const item of ordered) {
    const el = item.marker.getElement();
    if (options.strict) {
      el.style.visibility = "";
      el.style.pointerEvents = "";
      el.removeAttribute("data-map-hidden");
      if (el.getAttribute("data-map-aria") === "1") {
        el.removeAttribute("aria-hidden");
        el.removeAttribute("data-map-aria");
      }
    }
    for (const child of el.children) {
      child.style.translate = "";
      if (child.matches(".lm-anchor-label,.lm-friend-label")) {
        child.style.display = "";
        child.style.visibility = "";
      }
    }
  }
  for (const item of ordered) {
    const el = item.marker.getElement();
    const pin = el.firstElementChild;
    if (!pin) continue;
    const rect = pin.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    measured.push({ item, el, pin, base: box(rect, 2) });
  }

  const outside = (b) =>
    Math.max(0, bounds.left + 6 - b.left) + Math.max(0, b.right - (bounds.right - 6)) +
    Math.max(0, bounds.top + 6 - b.top) + Math.max(0, b.bottom - (bounds.bottom - 6));

  for (const m of measured) {
    const { item, el, base } = m;
    const origin = m.pin.getBoundingClientRect();
    const venueDetail = m.el.matches(".stay-map-area.venue");
    const centerX = (origin.left + origin.right) / 2, centerY = (origin.top + origin.bottom) / 2;
    if (venueDetail && (centerX < bounds.left + 8 || centerX > bounds.right - 8 || centerY < bounds.top + 8 || centerY > bounds.bottom - 8)) {
      m.pin.style.visibility = "hidden";
      continue;
    }
    m.pin.style.visibility = "";
    if (options.strict && (centerX < bounds.left || centerX > bounds.right || centerY < bounds.top || centerY > bounds.bottom)) {
      hideMapMarker(el);
      continue;
    }
    const completelyOutside = origin.right < bounds.left - 20 || origin.left > bounds.right + 20 ||
      origin.bottom < bounds.top - 20 || origin.top > bounds.bottom + 20;
    if (completelyOutside) continue;
    let chosen = base;
    let offset = [0, 0];
    let clear = false;
    if (outside(base) || occupied.some(b => overlap(base, b) > 0)) {
      const width = base.right - base.left, height = base.bottom - base.top;
      const candidates = [[0, 0]];
      // Try the smallest separation from obstacles before moving farther away.
      for (const o of occupied) {
        if (!overlap(base, o)) continue;
        candidates.push(
          [o.left - base.right, 0], [o.right - base.left, 0],
          [0, o.top - base.bottom], [0, o.bottom - base.top],
        );
      }
      const anchor = item.anchor || item.priority >= 1500 && item.priority === 1500 && !!el.querySelector(".lm-city");
      const rings = anchor ? [1, 2] : [1, 2, 3];
      for (const ring of rings) {
        for (let k = 0; k < 12; k++) {
          const angle = -Math.PI / 2 + (k / 12) * Math.PI * 2;
          candidates.push([
            Math.cos(angle) * (width / 2 + 22) * ring,
            Math.sin(angle) * (height / 2 + 20) * ring,
          ]);
        }
      }
      // Additional nearby positions help in dense areas where several markers meet.
      for (let gx = -3; gx <= 3; gx++) {
        for (let gy = -3; gy <= 3; gy++) {
          if (!gx && !gy) continue;
          candidates.push([gx * (width / 2 + 4), gy * (height / 2 + 4)]);
        }
      }
      let bestScore = Infinity;
      for (const [dx, dy] of candidates) {
        const b = { left: base.left + dx, top: base.top + dy, right: base.right + dx, bottom: base.bottom + dy };
        let collision = 0;
        for (const o of occupied) collision += overlap(b, o);
        const distanceMoved = Math.hypot(dx, dy);
        const score = collision * 20 + outside(b) * 1000 + distanceMoved * (anchor ? 3 : 1.5) + distanceMoved * distanceMoved * 0.025;
        if (options.strict) {
          if (collision === 0 && outside(b) === 0) {
            if (!clear || score < bestScore) {
              clear = true; bestScore = score; chosen = b; offset = [dx, dy];
            }
          } else if (!clear && score < bestScore) {
            bestScore = score; chosen = b; offset = [dx, dy];
          }
        } else if (score < bestScore) {
          bestScore = score; chosen = b; offset = [dx, dy];
        }
        if (score === 0) break;
      }
    }
    if (options.strict) {
      const free = b => outside(b) === 0 && !occupied.some(o => overlap(b, o) > 0);
      if (!free(chosen)) {
        // Search the available map area before combining lower-priority places.
        let nearest = Infinity;
        const width = base.right - base.left, height = base.bottom - base.top;
        const xs = new Set([bounds.left + 6, bounds.right - 6 - width, base.left]);
        const ys = new Set([bounds.top + 6, bounds.bottom - 6 - height, base.top]);
        for (const o of occupied) {
          xs.add(o.left - width); xs.add(o.right);
          ys.add(o.top - height); ys.add(o.bottom);
        }
        const maxDistance = item.priority >= 1200 ? Math.hypot(bounds.width, bounds.height) : 150;
        for (const left of xs) {
          for (const top of ys) {
            const dx = left - base.left, dy = top - base.top;
            const d = Math.hypot(dx, dy);
            if (d >= nearest || d > maxDistance) continue;
            const b = { left, top, right: left + width, bottom: top + height };
            if (free(b)) {
              nearest = d; chosen = b; offset = [dx, dy];
            }
          }
        }
        if (!free(chosen)) {
          hideMapMarker(el);
          unresolved.push(item);
          continue;
        }
      }
    }
    if (offset[0] || offset[1]) {
      for (const child of el.children) child.style.translate = offset[0].toFixed(1) + "px " + offset[1].toFixed(1) + "px";
    }
    m.chosen = chosen;
    m.offset = offset;
    occupied.push(chosen);
    // Reserve a label position for the most important markers before placing other pins.
    const label = el.querySelector(".lm-anchor-label,.lm-friend-label");
    if (label && (typeof host._travisZoom !== "number" || host._travisZoom >= 7)) {
      const r = label.getBoundingClientRect();
      const cx = (chosen.left + chosen.right) / 2, cy = (chosen.top + chosen.bottom) / 2;
      const w = r.width, h = r.height;
      for (const [left, top] of [
        [cx - w / 2, chosen.bottom + 2],
        [cx - w / 2, chosen.top - h - 2],
        [chosen.right + 3, cy - h / 2],
        [chosen.left - w - 3, cy - h / 2],
      ]) {
        const b = { left, top, right: left + w, bottom: top + h };
        if (outside(b) === 0 && !occupied.some(o => overlap(b, o) > 0)) {
          m.reservedLabel = b;
          occupied.push(b);
          break;
        }
      }
    }
  }

  const labels = measured.filter(m => m.chosen).map(m => ({
    m, label: m.el.querySelector(".lm-anchor-label,.lm-friend-label"),
  })).filter(x => x.label);
  const zooms = host._travisZoom;
  for (const { m, label } of labels) {
    if (typeof zooms === "number" && zooms < 7) { label.style.display = "none"; continue; }
    const r = label.getBoundingClientRect();
    const c = m.chosen;
    const cx = (c.left + c.right) / 2, cy = (c.top + c.bottom) / 2;
    const w = r.width, h = r.height;
    const positions = [
      [cx - w / 2, c.bottom + 2],
      [cx - w / 2, c.top - h - 2],
      [c.right + 3, cy - h / 2],
      [c.left - w - 3, cy - h / 2],
    ];
    let placed = m.reservedLabel || null;
    for (const [left, top] of (placed ? [] : positions)) {
      const b = { left, top, right: left + w, bottom: top + h };
      if (outside(b) === 0 && !occupied.some(o => overlap(b, o) > 0)) { placed = b; break; }
    }
    if (!placed) {
      label.style.display = "none";
      continue;
    }
    occupied.push(placed);
    label.style.translate = (m.offset[0] + placed.left - r.left).toFixed(1) + "px " +
      (m.offset[1] + placed.top - r.top).toFixed(1) + "px";
  }
  void controls;
  return unresolved;
}

function hideMapMarker(el) {
  el.style.visibility = "hidden";
  el.style.pointerEvents = "none";
  el.setAttribute("data-map-hidden", "1");
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("data-map-aria", "1");
}

/** Lay out markers already present on planner and detail maps. */
export function layoutExistingMap(map) {
  if (!map) return;
  const host = map.getContainer();
  host._travisZoom = map.getZoom();
  const items = [];
  const visit = layer => {
    if (layer.getElement && layer.getElement()) {
      const el = layer.getElement();
      const anchor = !!el.querySelector(".is-anchor,.pin.venue,.stay-map-pin,.stay-map-area.venue");
      items.push({ marker: layer, anchor, priority: anchor ? 1200 : (layer.options?.zIndexOffset || 0) });
    } else if (layer.eachLayer) layer.eachLayer(visit);
  };
  map.eachLayer(visit);
  layoutMapMarkers(host, items);
}
