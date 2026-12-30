"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  DEMO_SELF_PIN,
  FRIENDS,
  LIVE_FRIEND_PRESENCE,
  LIVE_MAP_FILTERS,
  LIVE_PLAN_POIS,
  LIVE_SHARE_DURATIONS,
  friendById,
  freshnessLabel,
} from "@/lib/trip-companion/data";
import {
  expiryForDuration,
  loadLiveShare,
  saveLiveShare,
  type LiveShareState,
} from "@/lib/trip-companion/storage";
import { CloseIcon } from "./CompanionChrome";
import "./companion.css";

/** Minimal Leaflet surface for the vendored `/plan/vendor/leaflet.js` script. */
type LeafletMap = {
  setView: (latlng: [number, number], zoom: number) => LeafletMap;
  on: (type: string, fn: (e: { originalEvent?: Event }) => void) => void;
  remove: () => void;
  invalidateSize: () => void;
  fitBounds: (bounds: [number, number][], opts?: { padding?: [number, number]; maxZoom?: number }) => void;
};
type LeafletLayer = { addTo: (map: LeafletMap) => LeafletLayer; clearLayers: () => void; addLayer: (layer: unknown) => void };
type LeafletNS = {
  map: (el: HTMLElement, opts?: { zoomControl?: boolean; attributionControl?: boolean }) => LeafletMap;
  tileLayer: (url: string, opts?: { maxZoom?: number; attribution?: string }) => { addTo: (map: LeafletMap) => unknown };
  layerGroup: () => LeafletLayer;
  divIcon: (opts: { className?: string; html?: string; iconSize?: [number, number]; iconAnchor?: [number, number] }) => unknown;
  marker: (
    latlng: [number, number],
    opts?: { icon?: unknown; zIndexOffset?: number },
  ) => { on: (type: string, fn: (e: { originalEvent?: Event }) => void) => void };
  DomEvent: { stopPropagation: (e: unknown) => void };
};

declare global {
  interface Window {
    L?: LeafletNS;
  }
}

function loadLeaflet(): Promise<LeafletNS> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.L) return Promise.resolve(window.L);
  return new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-leaflet]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "/plan/vendor/leaflet.css";
      link.setAttribute("data-leaflet", "1");
      document.head.appendChild(link);
    }
    const existing = document.querySelector('script[data-leaflet]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => resolve(window.L!));
      existing.addEventListener("error", reject);
      return;
    }
    const script = document.createElement("script");
    script.src = "/plan/vendor/leaflet.js";
    script.setAttribute("data-leaflet", "1");
    script.onload = () => resolve(window.L!);
    script.onerror = () => reject(new Error("Leaflet failed"));
    document.head.appendChild(script);
  });
}

function friendIconHtml(profile: { label: string; initials: string; color: string; avatar: string }, freshness: string) {
  return (
    `<button type="button" class="tc-friend-pin" style="--friend-ring:${profile.color}" aria-label="${profile.label} · ${freshness}">` +
      `<span class="tc-friend-av">` +
        `<span>${profile.initials}</span>` +
        `<img src="${profile.avatar}" alt="" onerror="this.remove()" />` +
      `</span>` +
      `<span class="tc-friend-name">${profile.label}</span>` +
    `</button>`
  );
}

type MeetFriend = {
  id: string;
  lat: number;
  lng: number;
  area: string;
  freshness: string;
  profile: (typeof FRIENDS)[number];
};

type TripPlace = { id: string; name: string; kind: string; lat: number; lng: number; area: string };
type TripMapData = { places: TripPlace[]; center: [number, number] | null };

const escHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function readTripMapData(): TripMapData | null {
  try {
    const host = window.parent as Window & { __travisMapPlaces?: () => TripMapData };
    return host !== window && host.__travisMapPlaces ? host.__travisMapPlaces() : null;
  } catch {
    return null;
  }
}

export function LiveMapApp() {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LeafletLayer | null>(null);
  const [filter, setFilter] = useState<string>("friends");
  const [share, setShare] = useState<LiveShareState>({ on: false, duration: "2h", expiresAt: null, demo: false });
  const [durOpen, setDurOpen] = useState(false);
  const [meet, setMeet] = useState<MeetFriend | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  /** Live (non-demo) trip opened from its Home map button: never show Madrid demo friends or places. */
  const [liveTrip, setLiveTrip] = useState(false);
  const [tripData, setTripData] = useState<TripMapData | null>(null);
  const [ready, setReady] = useState(false);
  const [place, setPlace] = useState<TripPlace | null>(null);

  useEffect(() => {
    setShare(loadLiveShare());
    try {
      const q = new URLSearchParams(window.location.search);
      const trip = q.get("trip");
      setLiveTrip(Boolean(trip) && !/^(mad-?9k4x7p2q|madr27|rafa-maia-madrid-2027)$/i.test(trip || ""));
      if (q.get("embed") === "1") {
        setTripData(readTripMapData());
        setFilter("all");
      }
    } catch {
      /* ignore */
    }
    setReady(true);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 1800);
  }, []);

  const paint = useCallback(async () => {
    if (!ready) return;
    const L = await loadLeaflet();
    if (!mapEl.current) return;
    if (!mapRef.current) {
      mapRef.current = L.map(mapEl.current, {
        zoomControl: true,
        attributionControl: true,
      }).setView(liveTrip ? tripData?.center || [20, 0] : [40.422, -3.695], liveTrip && !tripData?.center ? 2 : 13);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap",
      }).addTo(mapRef.current);
      layerRef.current = L.layerGroup().addTo(mapRef.current);
      mapRef.current.on("click", () => {
        setDurOpen(false);
        setMeet(null);
        setPlace(null);
      });
    }
    const layer = layerRef.current!;
    layer.clearLayers();
    const showFriends = filter === "all" || filter === "friends";
    const showPlan = filter === "all" || filter === "plan";
    const bounds: [number, number][] = [];

    if (showFriends && !liveTrip) {
      LIVE_FRIEND_PRESENCE.forEach((row) => {
        const profile = friendById(row.id);
        if (!profile) return;
        const freshness = freshnessLabel(row.agoMin, row.area);
        const icon = L.divIcon({
          className: "tc-pin-wrap",
          html: friendIconHtml(profile, freshness),
          iconAnchor: [28, 52],
        });
        const marker = L.marker([row.lat, row.lng], { icon });
        marker.on("click", (e: { originalEvent?: Event }) => {
          L.DomEvent.stopPropagation(e);
          setMeet({ id: row.id, lat: row.lat, lng: row.lng, area: row.area, freshness, profile });
        });
        layer.addLayer(marker);
        bounds.push([row.lat, row.lng]);
      });
    }
    if (showFriends && share.on && (!liveTrip || (!share.demo && share.lat != null && share.lng != null))) {
      {
        const lat = share.lat ?? DEMO_SELF_PIN.lat;
        const lng = share.lng ?? DEMO_SELF_PIN.lng;
        const selfHtml =
          `<div class="tc-friend-pin" style="--friend-ring:#19C76B" title="You">` +
            `<span class="tc-friend-av" style="width:22px;height:22px;border-width:2px"><span style="width:10px;height:10px;border-radius:50%;background:#19C76B"></span></span>` +
          `</div>`;
        layer.addLayer(
          L.marker([lat, lng], {
            icon: L.divIcon({ className: "tc-pin-wrap", html: selfHtml, iconAnchor: [11, 11] }),
            zIndexOffset: 400,
          }),
        );
        bounds.push([lat, lng]);
      }
    }
    if (tripData && (showPlan || filter === "stays")) {
      const list = tripData.places.filter((p) =>
        filter === "stays" ? p.kind === "Stay" : filter === "plan" ? p.kind !== "Stay" : true,
      );
      list.forEach((poi) => {
        const stay = poi.kind === "Stay";
        const planned = poi.kind === "Plan";
        const bg = stay ? "#19C76B" : planned ? "#b8892f" : "#fff";
        const fg = stay || planned ? "#fff" : "#171921";
        const html = `<div style="transform:translate(-50%,-50%);max-width:150px;overflow:hidden;text-overflow:ellipsis;background:${bg};color:${fg};border:1px solid #ddd;border-radius:999px;padding:5px 9px;font-size:11.5px;font-weight:800;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.18);cursor:pointer">${escHtml(poi.name)}</div>`;
        const marker = L.marker([poi.lat, poi.lng], { icon: L.divIcon({ className: "tc-pin-wrap", html }) });
        marker.on("click", (e: { originalEvent?: Event }) => {
          L.DomEvent.stopPropagation(e);
          setMeet(null);
          setPlace(poi);
        });
        layer.addLayer(marker);
        bounds.push([poi.lat, poi.lng]);
      });
    }
    if ((showPlan || (filter === "stays" && !tripData)) && !liveTrip) {
      const pois =
        filter === "stays"
          ? [{ id: "stay-salamanca", name: "Salamanca stay", kind: "Stay", lat: 40.4251, lng: -3.6832 }]
          : LIVE_PLAN_POIS;
      pois.forEach((poi) => {
        const wedding = /wedding|viñuelas|previa/i.test(poi.kind + " " + poi.name);
        const stay = /stay/i.test(poi.kind + " " + poi.name);
        const bg = wedding ? "#b8892f" : stay ? "#19C76B" : "var(--tc-card,#fff)";
        const fg = wedding || stay ? "#fff" : "inherit";
        const html = `<div style="transform:translate(-50%,-50%);background:${bg};color:${fg};border:1px solid #ddd;border-radius:999px;padding:5px 9px;font-size:11.5px;font-weight:800;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.18)">${poi.name}</div>`;
        layer.addLayer(
          L.marker([poi.lat, poi.lng], {
            icon: L.divIcon({ className: "tc-pin-wrap", html }),
          }),
        );
        bounds.push([poi.lat, poi.lng]);
      });
    }
    if (bounds.length && mapRef.current) {
      try {
        mapRef.current.fitBounds(bounds, { padding: [48, 48], maxZoom: 14 });
      } catch {
        /* ignore */
      }
      mapRef.current.invalidateSize();
    }
  }, [filter, share, liveTrip, tripData, ready]);

  useEffect(() => {
    void paint();
    return () => {
      /* keep map across filter changes; destroy on unmount */
    };
  }, [paint]);

  useEffect(() => {
    return () => {
      try {
        mapRef.current?.remove();
      } catch {
        /* ignore */
      }
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  function applyShare(next: LiveShareState) {
    setShare(next);
    saveLiveShare(next);
    setDurOpen(false);
  }

  function startShare(duration: "2h" | "today" | "trip") {
    const base: LiveShareState = {
      on: true,
      duration,
      expiresAt: expiryForDuration(duration),
      demo: false,
      lat: DEMO_SELF_PIN.lat,
      lng: DEMO_SELF_PIN.lng,
      area: DEMO_SELF_PIN.area,
    };
    if (!navigator.geolocation) {
      if (liveTrip) {
        showToast("Location isn't available");
        return;
      }
      applyShare({ ...base, demo: true });
      showToast("Live on (demo pin)");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        applyShare({
          ...base,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          area: "Near you",
          demo: false,
        });
        showToast("Location sharing on");
      },
      () => {
        if (liveTrip) {
          showToast("Allow location access to share");
          return;
        }
        applyShare({ ...base, demo: true });
        showToast("Live on (demo pin)");
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  function stopShare() {
    applyShare({ on: false, duration: share.duration || "2h", expiresAt: null, demo: false });
    showToast("Sharing off");
  }

  function openDirections() {
    if (!meet) return;
    const q = encodeURIComponent(meet.profile.label);
    window.open(
      `https://www.google.com/maps/dir/?api=1&destination=${meet.lat},${meet.lng}&travelmode=walking&destination_name=${q}`,
      "_blank",
      "noopener,noreferrer",
    );
  }

  return (
    <div className="tc-map-page tc-shell" style={{ padding: 0 }}>
      <div className="tc-map-stage">
        <div className="tc-map-float">
          <button
            type="button"
            className={`tc-pill${share.on ? " live" : ""}`}
            aria-pressed={share.on}
            onClick={() => setDurOpen((v) => !v)}
          >
            <span className="tc-dot" aria-hidden="true" />
            {share.on ? "Live" : "Share"}
          </button>
          <div className="tc-filters" role="tablist" aria-label="Map filters">
            {LIVE_MAP_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`tc-pill${filter === f.id ? " active" : ""}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          {liveTrip ? null : (
            <Link href="/keys" className="tc-pill" style={{ marginLeft: "auto", textDecoration: "none" }}>
              Keys
            </Link>
          )}
          {durOpen ? (
            <div className="tc-dur-pop" role="menu">
              <button type="button" className={`tc-pill${!share.on ? " active" : ""}`} onClick={stopShare}>
                Off
              </button>
              {LIVE_SHARE_DURATIONS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={`tc-pill${share.on && share.duration === d.id ? " active" : ""}`}
                  onClick={() => startShare(d.id)}
                >
                  {d.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div ref={mapEl} className="tc-map-el" />
        {place ? (
          <div className="tc-meet">
            <button type="button" className="tc-close" aria-label="Close" onClick={() => setPlace(null)}>
              <CloseIcon />
            </button>
            <div className="tc-meet-name">{place.name}</div>
            <div className="tc-meet-sub">{[place.kind, place.area].filter(Boolean).join(" · ")}</div>
            <div className="tc-meet-actions">
              <button
                type="button"
                className="tc-btn primary"
                onClick={() =>
                  window.open(
                    `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`,
                    "_blank",
                    "noopener,noreferrer",
                  )
                }
              >
                Directions
              </button>
            </div>
          </div>
        ) : null}
        {meet ? (
          <div className="tc-meet">
            <button type="button" className="tc-close" aria-label="Close" onClick={() => setMeet(null)}>
              <CloseIcon />
            </button>
            <div className="tc-meet-row">
              <div className="tc-meet-av" style={{ background: meet.profile.color }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={meet.profile.avatar} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
              </div>
              <div>
                <div className="tc-meet-name">{meet.profile.label}</div>
                <div className="tc-meet-sub">{meet.freshness}</div>
              </div>
            </div>
            <div className="tc-meet-actions">
              <button
                type="button"
                className="tc-btn primary"
                onClick={() => {
                  showToast(`Meet pin · ${meet.area}`);
                  setMeet(null);
                }}
              >
                Meet here
              </button>
              <button type="button" className="tc-btn" onClick={openDirections}>
                Directions
              </button>
            </div>
          </div>
        ) : null}
      </div>
      {toast ? <div className="tc-toast">{toast}</div> : null}
    </div>
  );
}
