"use client";

import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEMO_SELF_PIN,
  FRIENDS,
  LIVE_FRIEND_PRESENCE,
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
import { markCompanionReturn } from "@/lib/trip-companion/companion-back";
import { attachBasemap, clusterMapPlaces, layoutMapMarkers, loadLeafletMap, preloadMapbox, refreshMapSize } from "./mapbox-basemap";
import { fitMapPoints, tripViewPoints } from "@/lib/trip-companion/map-view";
import { TripSubpageMenu, useEmbeddedMapTrip } from "./TripSubpageNav";
import navStyles from "./TripSubpageNav.module.css";
import { MAP_ENTRY_KEY, MAP_HISTORY_KEY, currentMapTrip, mapBackFallback, previousMapTarget, tripForMapLocation } from "@/lib/trip-companion/map-back";
import "./companion.css";
import { tripHomePath } from "@/lib/trip-companion/trip-nav";
import "./live-map.css";
import "./desktop-map.css";

type LL = [number, number];
type LayerId = "stays" | "activities" | "anchors" | "flights" | "friends";
type TripPlace = {
  id: string;
  name: string;
  kind: string;
  lat: number;
  lng: number;
  area: string;
  image?: string;
  votes?: number;
  layer?: Exclude<LayerId, "friends">;
  price?: string;
  priceNote?: string;
  highlighted?: boolean;
  voted?: boolean;
  score?: number;
  cityIndex?: number | null;
  date?: string;
  wedding?: boolean;
};
type City = { index: number; name: string; lat: number | null; lng: number | null };
type Endpoint = { code: string; lat?: number | null; lng?: number | null; city?: string; fallback?: LL | null; airportCodes?: string[] };
type FlightRoute = {
  id: string; name: string; airline?: string; from: Endpoint; to: Endpoint;
  price?: string; priceNote?: string; highlighted?: boolean; date?: string;
};
type MapTraveler = {
  id: string; label: string; initials: string; color: string; avatar: string;
  lat?: number; lng?: number; code?: string; city?: string;
  area: string; positionKind: "location" | "origin" | "trip" | "demo";
  freshness?: string; cityIndex?: number | null; self?: boolean;
};
type LocatedTraveler = MapTraveler & { lat: number; lng: number };
type TripMapData = {
  live?: boolean;
  title?: string;
  subtitle?: string;
  travelers?: MapTraveler[];
  destination?: { code: string; name: string };
  cityCodes?: { index: number; code: string; name: string }[];
  places: TripPlace[];
  center: LL | null;
  tripId?: string;
  cities?: City[];
  flights?: FlightRoute[];
};
type AirportRow = [string, string, string, number, number];

/* The site vendors Leaflet 1.9.4; keep the adapter scoped to this component. */
/* eslint-disable @typescript-eslint/no-explicit-any */
type LeafletNS = any;
type LeafletMap = any;

declare global {
  interface Window {
    L?: LeafletNS;
  }
}

const loadLeaflet: () => Promise<LeafletNS> = loadLeafletMap;

let airportPromise: Promise<Map<string, AirportRow>> | null = null;
function loadAirports() {
  if (!airportPromise) {
    airportPromise = fetch("/plan/live-map-airports.json")
      .then((r) => {
        if (!r.ok) throw new Error("Airports unavailable");
        return r.json() as Promise<AirportRow[]>;
      })
      .then((rows) => new Map(rows.map((r) => [r[0], r])))
      .catch(() => {
        airportPromise = null;
        return new Map<string, AirportRow>();
      });
  }
  return airportPromise;
}

const ICONS: Record<string, string> = {
  stays: '<path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6M3 15h18M5 10V6h14v4M3 18v2m18-2v2"/>',
  activities: '<path d="m12 3 2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.2 6-.9Z"/>',
  food: '<path d="M7 3v8m-3-8v5a3 3 0 0 0 6 0V3m-3 8v10M17 3c-2 3-2 7 0 9v9m0-18v9"/>',
  anchors: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11Z"/><circle cx="12" cy="10" r="2.5"/>',
  wedding: '<circle cx="9" cy="14" r="5"/><circle cx="15" cy="14" r="5"/><path d="m10 5 2-2 2 2-2 3-2-3Z"/>',
  flights: '<path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2.5 1.5V22l4-1 4 1v-1.5L13 19v-5.5Z"/>',
  friends: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5"/>',
  share: '<circle cx="12" cy="12" r="3"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8M8.5 8.5a5 5 0 0 0 0 7m7-7a5 5 0 0 1 0 7"/>',
  fit: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  direction: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  map: '<path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2-6-2Z"/><path d="M9 4v14M15 6v14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
};
const iconSvg = (name: string) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  (ICONS[name] || ICONS.anchors) + "</svg>";
function Icon({ name }: { name: string }) {
  return <span className="lm-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconSvg(name) }} />;
}

const LAYERS: { id: LayerId; label: string }[] = [
  { id: "stays", label: "Stays" },
  { id: "activities", label: "Activities" },
  { id: "anchors", label: "Anchors" },
  { id: "flights", label: "Flights" },
];

const escHtml = (s: string) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clean = (s: string) => String(s || "").replace(/\s*—\s*/g, ", ");
const valid = (lat: unknown, lng: unknown): boolean =>
  typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) &&
  Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
const ll = (p: { lat: number; lng: number }): LL => [p.lat, p.lng];

function layerOf(p: TripPlace): Exclude<LayerId, "friends"> {
  if (p.layer) return p.layer;
  if (p.kind === "Stay") return "stays";
  if (p.kind === "Wedding" || p.kind === "Event" || p.kind === "Anchor") return "anchors";
  if (p.kind === "Flight") return "flights";
  return "activities";
}

function readTripMapData(): TripMapData | null {
  try {
    const host = window.parent as Window & { __travisMapPlaces?: () => TripMapData };
    return host !== window && host.__travisMapPlaces ? host.__travisMapPlaces() : null;
  } catch {
    return null;
  }
}

function notifyHost(type: string) {
  try {
    if (window.parent !== window) window.parent.postMessage({ type }, window.location.origin);
  } catch {
    /* ignore */
  }
}

type MeetFriend = {
  id: string;
  lat: number;
  lng: number;
  area: string;
  freshness: string;
  profile: (typeof FRIENDS)[number];
};

function personInk(color: string) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (!m) return "#fff";
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#171921" : "#fff";
}
function travelerPhoto(url: string) {
  return /^(https?:\/\/|\/(?!\/)|blob:|data:image\/(png|jpeg|jpg|webp|gif);)/i.test(url || "") ? url : "";
}
function travelerInner(t: { initials: string; avatar: string }) {
  const photo = travelerPhoto(t.avatar);
  return "<span>" + escHtml(t.initials) + "</span>" +
    (photo ? '<img src="' + escHtml(photo) + '" alt="" decoding="async" draggable="false" referrerpolicy="no-referrer" onerror="this.remove()">' : "");
}
function travelerStyle(color: string) {
  const c = /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(color || "") ? color : "#343846";
  return "--person:" + c + ";--person-ink:" + personInk(c);
}
function travelerAvatarHtml(t: MapTraveler, single: boolean) {
  return '<div class="lm-friend' + (single ? " single" : "") + '" data-traveler-ids="' + escHtml(JSON.stringify([t.id])) + '" style="' + travelerStyle(t.color) + '">' + travelerInner(t) + "</div>";
}

function arc(a: LL, b: LL): LL[] {
  let endLng = b[1];
  while (endLng - a[1] > 180) endLng -= 360;
  while (endLng - a[1] < -180) endLng += 360;
  const dx = endLng - a[1];
  const dy = b[0] - a[0];
  const cx = a[1] + dx / 2 - dy * 0.18;
  const cy = a[0] + dy / 2 + Math.abs(dx) * 0.12;
  const points: LL[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const u = 1 - t;
    points.push([
      Math.max(-85, Math.min(85, u * u * a[0] + 2 * u * t * cy + t * t * b[0])),
      u * u * a[1] + 2 * u * t * cx + t * t * endLng,
    ]);
  }
  return points;
}

function distance(a: LL, b: LL) {
  const r = Math.PI / 180;
  const x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) * r) / 2);
  const y = (b[0] - a[0]) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}

type DesktopMapItem = {
  id: string; name: string; subtitle: string; image?: string;
  price?: string; priceNote?: string; votes?: number;
  highlighted?: boolean; voted?: boolean; icon: string;
  points: LL[]; matches: string[]; person?: LocatedTraveler;
};

function DesktopThumb({ item }: { item: DesktopMapItem }) {
  const [failedImage, setFailedImage] = useState("");
  const image = item.person ? travelerPhoto(item.person.avatar) : item.image;
  const show = Boolean(image && image !== failedImage);
  return (
    <span className={"lm-desk-thumb" + (item.person ? " is-person" : "")}
      style={item.person ? { "--person": item.person.color, "--person-ink": personInk(item.person.color) } as React.CSSProperties : undefined}>
      {item.person ? <span>{item.person.initials}</span> : <Icon name={item.icon} />}
      {show ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
          onError={() => setFailedImage(image || "")} />
      ) : null}
    </span>
  );
}

const DEMO_DATA: TripMapData = {
  tripId: "madrid-demo",
  center: [40.4245, -3.7005],
  places: [
    ...LIVE_PLAN_POIS.map((p) => ({
      ...p,
      area: "",
      layer: (p.kind === "Wedding" || p.id === "poi-toledo" ? "anchors" : "activities") as TripPlace["layer"],
      wedding: p.kind === "Wedding",
    })),
    { id: "stay-salamanca", name: "Salamanca stay", kind: "Stay", lat: 40.4251, lng: -3.6832, area: "", layer: "stays" },
  ],
  flights: [{
    id: "demo-tlv-mad",
    name: "TLV ⇄ MAD",
    from: { code: "TLV" },
    to: { code: "MAD" },
  }],
};

function applySelection(host: HTMLElement, id: string | null) {
  host.querySelectorAll<HTMLElement>("[data-place-id]").forEach((el) => {
    el.classList.toggle("is-selected", id !== null && el.dataset.placeId === id);
  });
}

/** Trip from ?trip= or from a nested path (/t/<code>/map, /demo/madrid/map). */
function tripFromLocation(q: URLSearchParams): string | null {
  const fromQuery = q.get("trip");
  if (fromQuery) return fromQuery;
  const path = window.location.pathname;
  if (/^\/demo\/madrid\/map\/?$/.test(path)) return "rafa-maia-madrid-2027";
  const m = path.match(/^\/t\/([A-Za-z0-9_-]+)\/map\/?$/);
  return m ? m[1] : null;
}

export function LiveMapApp({ mapboxToken = null }: { mapboxToken?: string | null }) {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LeafletNS>(null);
  const lineRef = useRef<LeafletNS>(null);
  const fittedRef = useRef("");
  const snapshotRef = useRef("");
  const interactionCleanupRef = useRef<(() => void) | null>(null);
  const layoutRef = useRef<() => void>(() => {});
  const markerCacheRef = useRef(new Map<string, { marker: LeafletNS; html: string; click: () => void }>());
  const lineCacheRef = useRef("");
  const [share, setShare] = useState<LiveShareState>({ on: false, duration: "2h", expiresAt: null, demo: false });
  const [durOpen, setDurOpen] = useState(false);
  const [meet, setMeet] = useState<MeetFriend | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [liveTrip, setLiveTrip] = useState(false);
  const [embedded, setEmbedded] = useState(false);
  const [tripData, setTripData] = useState<TripMapData | null>(null);
  const [ready, setReady] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [tilesReady, setTilesReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tileFailed, setTileFailed] = useState(false);
  const [place, setPlace] = useState<TripPlace | null>(null);
  const [group, setGroup] = useState<TripPlace[] | null>(null);
  const [city, setCity] = useState<number | null>(null);
  const [zoomVersion, setZoomVersion] = useState(0);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [airports, setAirports] = useState<Map<string, AirportRow>>(new Map());
  const [layers, setLayers] = useState<Record<LayerId, boolean>>({
    stays: true, activities: true, anchors: true, flights: true, friends: true,
  });
  const [tripLoading, setTripLoading] = useState(false);
  const [crewGroup, setCrewGroup] = useState<LocatedTraveler[] | null>(null);
  const [desktop, setDesktop] = useState(false);
  const [desktopTab, setDesktopTab] = useState<LayerId>("stays");
  const [desktopHover, setDesktopHover] = useState<string | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const desktopList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let host: Window = window;
    try {
      const overlay = window.parent !== window ? window.parent.document.getElementById("homeMapOverlay") : null;
      if (overlay && window.frameElement && overlay.contains(window.frameElement)) host = window.parent;
    } catch {}
    const mq = host.matchMedia("(min-width: 1024px)");
    const update = () => {
      setDesktop(mq.matches);
      const q = new URLSearchParams(window.location.search);
      if (mq.matches && window.parent === window && q.get("embed") !== "1") {
        const trip = tripFromLocation(q);
        const demo = !trip || /^(mad-?9k4x7p2q|madr27|rafa-maia-madrid-2027|demo-madrid)$/i.test(trip);
        markCompanionReturn(demo ? "rafa-maia-madrid-2027" : trip);
        window.location.replace((demo ? "/demo/madrid" : tripHomePath(trip)) + "?openMap=1");
      }
    };
    update();
    mq.addEventListener("change", update);
    return () => {
      mq.removeEventListener("change", update);
      if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    };
  }, []);
  useEffect(() => {
    if (!desktop) return;
    try {
      if (window.parent !== window && window.parent.document.getElementById("homeMapOverlay")?.contains(window.frameElement)) {
        const parentRoot = window.parent.document.documentElement;
        const originalTheme = document.documentElement.getAttribute("data-theme");
        const syncTheme = () => {
          const theme = parentRoot.getAttribute("data-theme");
          if (theme) document.documentElement.setAttribute("data-theme", theme);
        };
        syncTheme();
        const observer = new MutationObserver(syncTheme);
        observer.observe(parentRoot, { attributes: true, attributeFilter: ["data-theme"] });
        return () => {
          observer.disconnect();
          if (originalTheme === null) document.documentElement.removeAttribute("data-theme");
          else document.documentElement.setAttribute("data-theme", originalTheme);
        };
      }
    } catch {}
  }, [desktop]);
  const viewLayers = useMemo<Record<LayerId, boolean>>(() => desktop
    ? { stays: desktopTab === "stays", activities: desktopTab === "activities", anchors: desktopTab === "anchors", flights: desktopTab === "flights", friends: desktopTab === "friends" }
    : layers, [desktop, desktopTab, layers]);

  const autoViewRef = useRef<"trip" | "flights" | "friends" | "manual">("trip");
  const selectedRef = useRef<string | null>(null);
  const fitRef = useRef<(mode?: "trip" | "flights" | "friends", animate?: boolean) => void>(() => {});
  useEffect(() => {
    let active = true;
    let embeddedNow = false;
    let abort: AbortController | null = null;
    void loadLeaflet().catch(() => {});
    if (mapboxToken) preloadMapbox();
    const previousTrip = { id: "" };
    const sync = () => {
      if (!active || !embeddedNow) return;
      const raw = readTripMapData();
      const q = new URLSearchParams(window.location.search);
      const requested = tripFromLocation(q);
      const wantsLive = Boolean(requested) && !/^(mad-?9k4x7p2q|madr27|rafa-maia-madrid-2027|demo-madrid)$/i.test(requested || "");
      const next = raw && ((wantsLive && raw.live === false) || (!wantsLive && raw.live === true)) ? null : raw;
      const json = JSON.stringify(next);
      if (json === snapshotRef.current) return;
      snapshotRef.current = json;
      const id = next?.tripId || "";
      if (id !== previousTrip.id) {
        previousTrip.id = id;
        fittedRef.current = "";
        setCity(null);
        setPlace(null);
        setGroup(null);
        setMeet(null);
        setCrewGroup(null);
      }
      setTripData(next);
    };
    // Read browser-only state after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShare(loadLiveShare());
    try {
      const q = new URLSearchParams(window.location.search);
      const trip = tripFromLocation(q);
      const isLive = Boolean(trip) && !/^(mad-?9k4x7p2q|madr27|rafa-maia-madrid-2027|demo-madrid)$/i.test(trip || "");
      embeddedNow = q.get("embed") === "1";
      setLiveTrip(isLive);
      setEmbedded(embeddedNow);
      if (embeddedNow) sync();
      else if (isLive && trip) {
        setTripLoading(true);
        const controller = new AbortController();
        abort = controller;
        void Promise.all([
          fetch("/api/trips/" + encodeURIComponent(trip), { credentials: "same-origin", signal: controller.signal })
            .then((r) => r.ok ? r.json() : null),
          import("../../../public/plan/live-map-data.js"),
        ]).then(([json, module]) => {
          if (!active) return;
          const built = module.buildStandaloneMapData(json);
          if (built) setTripData(built as TripMapData);
        }).catch(() => {
          /* The empty state below remains available with the back button. */
        }).finally(() => {
          if (active) setTripLoading(false);
        });
      }
    } catch {
      /* ignore */
    }
    setReady(true);
    loadAirports().then((a) => { if (active) setAirports(a); });

    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      if (e.data?.type === "travis-map-open") {
        sync();
        requestAnimationFrame(() => {
          const map = mapRef.current;
          if (map) {
            refreshMapSize(map);
            if (autoViewRef.current !== "manual") fitRef.current(autoViewRef.current, false);
            layoutRef.current();
          }
        });
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (embeddedNow) {
        e.preventDefault();
        e.stopPropagation();
        notifyHost("travis-map-close");
      } else {
        setPlace(null);
        setGroup(null);
        setMeet(null);
        setCrewGroup(null);
        setDurOpen(false);
      }
    };
    window.addEventListener("message", onMessage);
    document.addEventListener("keydown", onKey, true);
    const timer = window.setInterval(() => {
      try {
        const frame = window.frameElement?.closest("[hidden]");
        if (!frame && !document.hidden) sync();
      } catch {
        /* ignore */
      }
    }, 1500);
    return () => {
      active = false;
      abort?.abort();
      window.clearInterval(timer);
      window.removeEventListener("message", onMessage);
      document.removeEventListener("keydown", onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The public token is fixed for this page.
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 1800);
  }, []);

  const data = useMemo<TripMapData>(() => {
    if (tripData) return tripData;
    if (!liveTrip && !embedded) return DEMO_DATA;
    if (!liveTrip && embedded) return { places: [], center: null };
    return { places: [], center: null };
  }, [tripData, liveTrip, embedded]);

  const cityAirports = useMemo(() => {
    const index = new Map<string, AirportRow>();
    const key = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(",")[0].trim();
    for (const row of airports.values()) {
      const k = key(row[1]);
      if (!index.has(k)) index.set(k, row);
    }
    return (name?: string): AirportRow | undefined => {
      if (!name) return undefined;
      return index.get(key(name)) || (/^[A-Z]{3}$/.test(name) ? airports.get(name) : undefined);
    };
  }, [airports]);

  const resolved = useMemo(() => {
    const resolve = (e: Endpoint): (TripPlace & { code: string }) | null => {
      const a = airports.get(e.code);
      let point: LL | null = valid(e.lat, e.lng) ? [e.lat!, e.lng!] : a ? [a[3], a[4]] : null;
      let area = a ? a[1] : e.city || "";
      let name = a ? a[2] : e.code;
      if (!point) {
        const alternate = (e.airportCodes || []).map((c) => airports.get(c)).find(Boolean);
        if (alternate) point = [alternate[3], alternate[4]];
      }
      if (!point && e.fallback && valid(e.fallback[0], e.fallback[1])) {
        point = e.fallback;
        name = e.city || e.code;
        area = "";
      }
      if (!point) return null;
      return { id: "airport:" + e.code, code: e.code, name: clean(name), kind: "Flight", layer: "flights", lat: point[0], lng: point[1], area: clean(area) };
    };
    const flights = (data.flights || []).map((f) => ({ ...f, a: resolve(f.from), b: resolve(f.to) }));
    let cities = (data.cities || []).map((c) => ({ ...c }));
    if (cities.length > 1) {
      cities = cities.map((c) => {
        if (valid(c.lat, c.lng)) return c;
        const key = c.name.split(",")[0].trim().toLowerCase();
        const f = flights.flatMap((x) => [x.a, x.b]).find((p) => p && (p.area.toLowerCase() === key));
        if (f) return { ...c, lat: f.lat, lng: f.lng };
        const code = data.cityCodes?.find((x) => x.index === c.index)?.code;
        const a = (code && airports.get(code)) || cityAirports(c.name);
        return a ? { ...c, lat: a[3], lng: a[4] } : c;
      });
    }
    const places = (data.places || []).filter((p) => valid(p.lat, p.lng)).map((p) => ({ ...p, name: clean(p.name), area: clean(p.area), layer: layerOf(p) }));
    let center: LL | null = data.center && valid(data.center[0], data.center[1]) ? data.center : null;
    if (!center && liveTrip && data.destination) {
      const a = airports.get(data.destination.code) || cityAirports(data.destination.name);
      if (a) center = [a[3], a[4]];
    }

    let source: MapTraveler[] = [];
    if (ready && liveTrip) {
      source = data.live === false ? [] : data.travelers || [];
    } else if (ready && !liveTrip) {
      source = LIVE_FRIEND_PRESENCE.flatMap((row) => {
        const provided = embedded && data.travelers ? data.travelers.find((t) => t.id === row.id) : undefined;
        if (embedded && data.travelers && !provided) return [];
        const profile = friendById(row.id);
        if (!profile) return [];
        const t: MapTraveler = {
          id: row.id, label: provided?.label || profile.label,
          initials: provided?.initials || profile.initials,
          color: provided?.color || profile.color,
          avatar: provided ? provided.avatar : profile.avatar,
          lat: row.lat, lng: row.lng, area: row.area,
          positionKind: "demo", freshness: freshnessLabel(row.agoMin, row.area),
          self: provided?.self,
        };
        if (provided?.positionKind === "location" && valid(provided.lat, provided.lng)) {
          return [{ ...t, lat: provided.lat, lng: provided.lng, area: provided.area }];
        }
        return [t];
      });
    }
    const seen = new Set<string>();
    const travelers: LocatedTraveler[] = source.flatMap((t) => {
      if (seen.has(t.id)) return [];
      seen.add(t.id);
      let lat = t.lat, lng = t.lng;
      if (!valid(lat, lng)) {
        const a = (t.code && airports.get(t.code)) || cityAirports(t.city);
        if (a) { lat = a[3]; lng = a[4]; }
      }
      if (t.self && share.on && !share.demo && valid(share.lat, share.lng)) {
        return [{ ...t, lat: share.lat!, lng: share.lng!, area: share.area || "Near you", freshness: "You · " + (share.area || "Near you"), positionKind: "location" as const }];
      }
      if (!valid(lat, lng)) {
        if (t.positionKind === "trip" && center) { [lat, lng] = center; }
        else return [];
      }
      return [{ ...t, lat: lat!, lng: lng! }];
    });
    return { places, cities, flights, center, travelers };
  }, [data, airports, cityAirports, ready, liveTrip, embedded, share]);

  const hasData = Boolean(
    resolved.places.length || resolved.center || resolved.cities.some((c) => valid(c.lat, c.lng)) ||
    resolved.flights.some((f) => f.a || f.b),
  );
  const canShow = ready && (hasData || (!liveTrip && (desktop || layers.friends) && !embedded));

  const desktopItems = useMemo<DesktopMapItem[]>(() => {
    const places = resolved.places.filter(p => layerOf(p) === desktopTab && (city == null || p.cityIndex === city));
    const placeItems: DesktopMapItem[] = places.map(p => ({
      id: p.id, name: p.name,
      subtitle: [p.date, p.area && p.area !== p.name ? p.area : ""].filter(Boolean).join(" · ") || p.kind,
      image: p.image, price: p.price, priceNote: p.priceNote, votes: p.votes,
      highlighted: p.highlighted, voted: p.voted,
      icon: p.layer === "anchors" ? (p.wedding ? "wedding" : "anchors") : p.kind === "Food" ? "food" : layerOf(p),
      points: [ll(p)], matches: [p.id],
    }));
    if (desktopTab === "friends") {
      const selectedCity = city != null ? resolved.cities.find(c => c.index === city) : null;
      return resolved.travelers.filter(t => !selectedCity || !valid(selectedCity.lat, selectedCity.lng) ||
        distance(ll(t), [selectedCity.lat!, selectedCity.lng!]) <= 100).map(t => ({
          id: "person:" + t.id, name: clean(t.label),
          subtitle: clean(t.freshness || (t.positionKind === "origin" ? "From " + t.area : t.area)),
          icon: "friends", points: [ll(t)], matches: ["person:" + t.id], person: t,
        }));
    }
    if (desktopTab === "flights") {
      const selectedCity = city != null ? resolved.cities.find(c => c.index === city) : null;
      const flights: DesktopMapItem[] = resolved.flights.flatMap(f => {
        const ends = [f.a, f.b].filter((p): p is NonNullable<typeof p> => p !== null);
        if (selectedCity && valid(selectedCity.lat, selectedCity.lng) &&
            !ends.some(p => distance(ll(p), [selectedCity.lat!, selectedCity.lng!]) < 100)) return [];
        return [{
          id: "flight:" + f.id, name: clean(f.name),
          subtitle: clean([f.airline, f.date].filter(Boolean).join(" · ")) ||
            ends.map(p => p.name).filter(Boolean).join(" · "),
          price: f.price, priceNote: f.priceNote, highlighted: f.highlighted,
          icon: "flights", points: ends.map(ll), matches: ["flight:" + f.id, ...ends.map(p => p.id)],
        }];
      });
      return [...flights, ...placeItems];
    }
    return placeItems;
  }, [resolved, desktopTab, city]);

  const fitView = useCallback((mode: "trip" | "flights" | "friends" = "trip", animate = false) => {
    const map = mapRef.current;
    if (!map) return;
    const el = mapEl.current;
    if (!el || !el.clientWidth || !el.clientHeight) return;
    const size = map.getSize();
    if (size.x !== el.clientWidth || size.y !== el.clientHeight) map.invalidateSize({ pan: false });
    autoViewRef.current = mode;
    let pts: LL[] = [];
    if (mode === "flights") {
      for (const f of resolved.flights) {
        if (f.a) pts.push(ll(f.a));
        if (f.b) pts.push(ll(f.b));
      }
    } else if (mode === "friends") {
      const people = resolved.travelers;
      const base = city != null ? resolved.cities.find((c) => c.index === city) : null;
      const center: LL | null = base && valid(base.lat, base.lng) ? [base.lat!, base.lng!] : resolved.center;
      if (people.length) {
        pts = tripViewPoints({
          places: people.map((t) => ({ lat: t.lat, lng: t.lng })),
          cities: [], center: center && people.some((t) => distance(center, ll(t)) < 30) ? center : null, city: null,
        });
      }
    } else {
      pts = tripViewPoints({ places: resolved.places, cities: resolved.cities, center: resolved.center, city });
      if (!pts.length) {
        const base = city != null ? resolved.cities.find((c) => c.index === city) : null;
        if (base && valid(base.lat, base.lng)) pts = [[base.lat!, base.lng!]];
      }
      if (!pts.length && resolved.center) pts = [resolved.center];
      if (!pts.length) pts = tripViewPoints({ places: resolved.travelers, cities: [], center: null, city: null });
      if (!pts.length) {
        const f = resolved.flights[0];
        const p = f?.b || f?.a;
        if (p) pts = [ll(p)];
      }
    }
    if (desktop) {
      const selected: LL[] = desktopItems.flatMap(item => item.points);
      if (selected.length) {
        if (desktopTab === "flights" || desktopTab === "friends") pts = selected;
        else {
          const local = tripViewPoints({
            places: selected.map(p => ({ lat: p[0], lng: p[1] })),
            cities: resolved.cities, center: resolved.center, city,
          });
          pts = local.length ? local : selected;
        }
      }
    }
    if (!pts.length) return;
    fitMapPoints(map, pts, el, animate, (desktop ? desktopTab === "flights" : mode === "flights") ? 13 : 14);
  }, [resolved, city, desktop, desktopItems, desktopTab]);

  const initialFitRef = useRef<() => void>(() => {});
  useEffect(() => { initialFitRef.current = () => fitView("trip", false); }, [fitView]);
  useEffect(() => { fitRef.current = fitView; }, [fitView]);

  useEffect(() => {
    if (!canShow || mapRef.current) return;
    let cancelled = false;
    let timeout = 0;
    loadLeaflet().then((L) => {
      if (cancelled || !mapEl.current || mapRef.current) return;
      const map = L.map(mapEl.current, {
        zoomControl: false,
        attributionControl: true,
        zoomSnap: 0.5,
        worldCopyJump: true,
      });
      mapRef.current = map;
      map.attributionControl.setPrefix(false);
      const initial = resolved.center || (resolved.places[0] ? ll(resolved.places[0]) : null) ||
        (() => {
          const c = resolved.cities.find((x) => valid(x.lat, x.lng));
          if (c) return [c.lat, c.lng];
          const f = resolved.flights.find((x) => x.b || x.a);
          const p = f?.b || f?.a;
          return p ? ll(p) : null;
        })();
      if (!initial) return;
      map.setView(initial, 12, { animate: false });
      initialFitRef.current();
      lineRef.current = L.layerGroup().addTo(map);
      layerRef.current = L.layerGroup().addTo(map);

      const base = attachBasemap(L, map, {
        token: mapboxToken,
        onReady: () => { if (!cancelled) setTilesReady(true); },
        onRecover: () => { if (!cancelled) setTileFailed(false); },
        onError: () => { if (!cancelled) { setTileFailed(true); setTilesReady(true); } },
      });
      map.on("click", () => {
        setCrewGroup(null);
        setDurOpen(false);
        setMeet(null);
        setPlace(null);
        setGroup(null);
      });
      map.on("zoomend", () => setZoomVersion((v) => v + 1));
      const el = map.getContainer() as HTMLElement;
      const interacted = () => { autoViewRef.current = "manual"; };
      el.addEventListener("pointerdown", interacted, { passive: true });
      el.addEventListener("wheel", interacted, { passive: true });
      el.addEventListener("keydown", interacted);
      interactionCleanupRef.current = () => {
        el.removeEventListener("pointerdown", interacted);
        el.removeEventListener("wheel", interacted);
        el.removeEventListener("keydown", interacted);
        base.remove();
      };
      setMapReady(true);
      timeout = window.setTimeout(() => { if (!cancelled) setTilesReady(true); }, 10000);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      interactionCleanupRef.current?.();
      interactionCleanupRef.current = null;
      markerCacheRef.current.clear();
      lineCacheRef.current = "";
      try { mapRef.current?.remove(); } catch { /* ignore */ }
      mapRef.current = null;
      layerRef.current = null;
      lineRef.current = null;
      fittedRef.current = "";
      setMapReady(false);
      setTilesReady(false);
    };
    // The map instance lives for the lifetime of a trip with geographic data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canShow, mapboxToken]);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const key = JSON.stringify([
      data.tripId ?? null, city,
      tripViewPoints({ places: resolved.places, cities: resolved.cities, center: resolved.center, city }),
      resolved.center,
    ]);
    if (fittedRef.current !== key) {
      const previous = fittedRef.current;
      fittedRef.current = key;
      let sameScope = false;
      try {
        const old = JSON.parse(previous);
        sameScope = old[0] === (data.tripId ?? null) && old[1] === city;
      } catch { /* first fit */ }
      if (sameScope && autoViewRef.current !== "trip") return;
      fitRef.current("trip", false);
    }
  }, [mapReady, resolved, city, data.tripId]);

  useEffect(() => {
    if (!mapReady) return;
    const el = mapEl.current;
    if (!el) return;
    let width = el.clientWidth, height = el.clientHeight;
    let frame = 0;
    let timer = 0;
    const run = () => {
      const map = mapRef.current;
      if (!map || !el.clientWidth || !el.clientHeight) { width = 0; height = 0; return; }
      const changed = el.clientWidth !== width || el.clientHeight !== height;
      width = el.clientWidth; height = el.clientHeight;
      refreshMapSize(map);
      if (changed) {
        if (autoViewRef.current !== "manual") fitRef.current(autoViewRef.current, false);
        setLayoutVersion(v => v + 1);
      } else layoutRef.current();
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(run);
    };
    const viewport = () => {
      schedule();
      window.clearTimeout(timer);
      timer = window.setTimeout(schedule, 400);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    if (el.parentElement) observer.observe(el.parentElement);
    window.addEventListener("resize", viewport);
    window.addEventListener("orientationchange", viewport);
    window.addEventListener("pageshow", viewport);
    window.visualViewport?.addEventListener("resize", viewport);
    let parent: Window | null = null;
    try {
      if (window.parent !== window && window.parent.location.origin === window.location.origin) parent = window.parent;
    } catch { /* The embedded map can still use its own viewport. */ }
    parent?.addEventListener("resize", viewport);
    parent?.visualViewport?.addEventListener("resize", viewport);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener("resize", viewport);
      window.removeEventListener("orientationchange", viewport);
      window.removeEventListener("pageshow", viewport);
      window.visualViewport?.removeEventListener("resize", viewport);
      parent?.removeEventListener("resize", viewport);
      parent?.visualViewport?.removeEventListener("resize", viewport);
    };
  }, [mapReady]);

  useEffect(() => {
    const L = window.L;
    const map = mapRef.current;
    const layer = layerRef.current;
    const lines = lineRef.current;
    if (!mapReady || !L || !map || !layer || !lines || !canShow) return;
    const lineSignature = JSON.stringify([data.tripId, resolved.flights, resolved.cities, viewLayers.flights]);
    const rebuildLines = lineCacheRef.current !== lineSignature;
    if (rebuildLines) {
      lineRef.current.clearLayers();
      lineCacheRef.current = lineSignature;
    }
    const lineTarget = rebuildLines ? lines : { addLayer() {} };

    const clearSelection = () => {
      setPlace(null); setMeet(null); setGroup(null); setCrewGroup(null); setDurOpen(false);
    };
    const created: { marker: LeafletNS; anchor: boolean; priority: number }[] = [];
    const previousMarkers = markerCacheRef.current;
    const nextMarkers = new Map<string, { marker: LeafletNS; html: string; click: () => void }>();
    const registeredMarkers = new Map<LeafletNS, { marker: LeafletNS; html: string; click: () => void }>();
    const addMarker = (point: LL, html: string, title: string, onClick: () => void, zIndexOffset = 0, key = title) => {
      let id = key;
      let n = 1;
      while (nextMarkers.has(id)) id = key + "#" + n++;
      const old = previousMarkers.get(id);
      if (old) {
        previousMarkers.delete(id);
        if (old.html !== html) {
          old.marker.setIcon(L.divIcon({ className: "tc-pin-wrap", html, iconSize: [0, 0], iconAnchor: [0, 0] }));
          old.html = html;
        }
        const current = old.marker.getLatLng();
        if (current.lat !== point[0] || current.lng !== point[1]) old.marker.setLatLng(point);
        old.click = onClick;
        old.marker.setZIndexOffset(zIndexOffset);
        const el = old.marker.getElement() as HTMLElement | undefined;
        if (el) { el.title = title; el.setAttribute("aria-label", title); }
        nextMarkers.set(id, old);
        registeredMarkers.set(old.marker, old);
        created.push({ marker: old.marker, anchor: zIndexOffset === 1200, priority: zIndexOffset });
        return;
      }
      const marker = L.marker(point, {
        icon: L.divIcon({ className: "tc-pin-wrap", html, iconSize: [0, 0], iconAnchor: [0, 0] }),
        zIndexOffset, draggable: false, keyboard: true, title, alt: title,
      });
      const entry = { marker, html, click: onClick };
      marker.on("click", (e: { originalEvent?: Event }) => {
        L.DomEvent.stopPropagation(e);
        clearSelection();
        entry.click();
      });
      layer.addLayer(marker);
      nextMarkers.set(id, entry);
      registeredMarkers.set(marker, entry);
      created.push({ marker, anchor: zIndexOffset === 1200, priority: zIndexOffset });
    };
    const selectPlace = (p: TripPlace) => setPlace(p);
    const drawPlace = (p: TripPlace) => {
      const anchor = p.layer === "anchors";
      const icon = anchor ? (p.wedding ? "wedding" : "anchors") : p.kind === "Food" ? "food" : p.layer || "activities";
      const cls = "lm-pin" + (anchor ? " is-anchor" : p.highlighted ? " is-top" : p.layer === "stays" ? " is-stay" : "") +
        ((p.price && !anchor) || p.layer === "flights" ? " has-price" : "");
      const label = anchor ? clean(p.name) : "";
      const html = '<div class="' + cls + '" data-place-id="' + escHtml(p.id) + '" aria-label="' + escHtml(p.name) + '">' +
        iconSvg(icon) +
        (p.layer === "flights" ? "<span>" + escHtml(p.id.replace(/^airport:/, "")) + "</span>" : "") +
        (p.price && !anchor ? '<span class="lm-price">' + escHtml(p.price) + "</span>" : "") +
        "</div>" +
        (label ? '<span class="lm-anchor-label">' + escHtml(label) + "</span>" : "");
      addMarker(ll(p), html, p.name + (p.price ? " · " + p.price : ""), () => selectPlace(p), anchor ? 1200 : p.highlighted ? 600 : 100, "place:" + p.id);
    };

    const multi = resolved.cities.length > 1;
    if (multi) {
      // Connect consecutive cities only when both ends have known coordinates.
      for (let i = 1; i < resolved.cities.length; i++) {
        const a = resolved.cities[i - 1], b = resolved.cities[i];
        if (valid(a.lat, a.lng) && valid(b.lat, b.lng)) {
          L.polyline([[a.lat, a.lng], [b.lat, b.lng]], {
            color: "#171921", weight: 6, opacity: 0.7, interactive: false,
          }).addTo(lineTarget);
          L.polyline([[a.lat, a.lng], [b.lat, b.lng]], {
            color: "#e8eaf0", weight: 2.5, opacity: 0.85, interactive: false,
          }).addTo(lineTarget);
        }
      }
      if (city == null) {
        resolved.cities.forEach((c, i) => {
          if (!valid(c.lat, c.lng)) return;
          addMarker([c.lat!, c.lng!],
            '<div class="lm-city"><b>' + (i + 1) + "</b><span>" + escHtml(c.name) + "</span></div>",
            c.name,
            () => { setCity(c.index); },
            1500);
        });
      }
    }

    const flightPins = new Map<string, TripPlace>();
    if (viewLayers.flights) {
      for (const f of resolved.flights) {
        if (f.a && f.b) {
          const path = arc(ll(f.a), ll(f.b));
          const line = L.polyline(path, {
            color: f.highlighted ? "#19C76B" : "#f1f3f8",
            weight: f.highlighted ? 2.5 : 2,
            opacity: 0.85,
            dashArray: f.highlighted ? undefined : "6 7",
          }).addTo(lineTarget);
          line.on("click", () => {
            clearSelection();
            setPlace({
              ...f.b!, id: "flight:" + f.id, name: f.name, kind: "Flight",
              area: f.airline || "", price: f.price, priceNote: f.priceNote, date: f.date,
            });
          });
        }
        for (const [end, other] of [[f.a, f.b], [f.b, f.a]] as const) {
          if (!end) continue;
          const existing = flightPins.get(end.id);
          const destination = end === f.b;
          const candidate: TripPlace = {
            ...end,
            price: destination ? f.price : undefined,
            priceNote: destination ? f.priceNote : undefined,
            highlighted: f.highlighted,
          };
          if (destination && other) candidate.area = [f.name, end.area].filter(Boolean).join(" · ");
          if (!existing || (!existing.price && candidate.price) || (!existing.highlighted && candidate.highlighted)) {
            flightPins.set(end.id, candidate);
          }
        }
      }
    }

    const visible = resolved.places.filter((p) => viewLayers[layerOf(p)] && (city == null || p.cityIndex === city));
    const normal = visible.filter((p) => p.layer !== "anchors");
    // In the overview, city markers summarize each stop until the user zooms in.
    const zoom = map.getZoom();
    const overview = multi && city == null && zoom < 9;
    const placeGroups = new Map<LeafletNS, TripPlace[]>();
    normal.sort((a, b) => Number(Boolean(b.highlighted)) - Number(Boolean(a.highlighted)) || (b.score || 0) - (a.score || 0));
    const clusterable = normal.filter(p => !(overview && p.cityIndex != null));
    const clusters = clusterMapPlaces(clusterable.map((p, index) => {
      const pt = map.latLngToContainerPoint(ll(p));
      return { index, x: pt.x, y: pt.y, w: p.price ? Math.min(124, 46 + p.price.length * 7) : 34, h: 36 };
    }), { zoom, mobile: map.getSize().x <= 700, width: map.getSize().x, height: map.getSize().y });

    const clusterContent = (points: TripPlace[]) => {
      const stays = points.filter(p => layerOf(p) === "stays").length;
      const type = stays > 0 && stays >= points.length - stays ? "stays" : "activities";
      return '<div class="lm-cluster" data-layer="' + type + '" data-place-ids="' + escHtml(JSON.stringify(points.map(p => p.id))) + '">' +
        '<span class="lm-cluster-icon">' + iconSvg(type) + "</span><span>" + points.length + "</span></div>";
    };
    const openCluster = (points: TripPlace[]) => {
      const baseLng = points[0].lng;
      const center: LL = [
        points.reduce((sum, p) => sum + p.lat, 0) / points.length,
        baseLng + points.reduce((sum, p) => {
          let d = p.lng - baseLng;
          while (d > 180) d -= 360;
          while (d < -180) d += 360;
          return sum + d;
        }, 0) / points.length,
      ];
      const spread = points.some(p => distance(ll(p), center) > 0.08);
      if (!spread || map.getZoom() >= 17) {
        setGroup(points);
        return;
      }
      autoViewRef.current = "manual";
      if (mapEl.current) {
        fitMapPoints(map, points.map(ll), mapEl.current, true,
          Math.min(17, Math.max(map.getZoom() + 2, 14)), Math.min(17, map.getZoom() + 1));
      }
    };
    for (const c of clusters) {
      const points = c.indices.map((index: number) => clusterable[index]);
      if (points.length === 1) {
        drawPlace(points[0]);
      } else {
        const position = map.containerPointToLatLng([c.x, c.y]);
        addMarker([position.lat, position.lng], clusterContent(points), points.length + " places",
          () => openCluster(points), 100, "cluster:" + points.map((p: TripPlace) => p.id).join(","));
      }
      placeGroups.set(created[created.length - 1].marker, points);
    }

    let cityFlightPins = [...flightPins.values()];
    if (city != null) {
      const selectedCity = resolved.cities.find((c) => c.index === city);
      if (selectedCity && valid(selectedCity.lat, selectedCity.lng)) {
        cityFlightPins = cityFlightPins.filter((p) => distance(ll(p), [selectedCity.lat!, selectedCity.lng!]) < 100);
      }
    }
    cityFlightPins.forEach(drawPlace);
    visible.filter((p) => p.layer === "anchors").forEach(drawPlace);

    const openTraveler = (t: LocatedTraveler) => {
      const detail = t.freshness || (t.positionKind === "origin" ? "From " + t.area :
        t.positionKind === "trip" ? (t.area || "Trip destination") : t.area);
      setMeet({
        id: t.id, lat: t.lat, lng: t.lng, area: t.area, freshness: detail,
        profile: { id: t.id, label: t.label, initials: t.initials, color: t.color, avatar: t.avatar },
      });
    };
    if (viewLayers.friends) {
      const groups: { people: LocatedTraveler[]; x: number; y: number }[] = [];
      const travelerCity = city != null ? resolved.cities.find((c) => c.index === city) : null;
      for (const t of resolved.travelers) {
        if (travelerCity && valid(travelerCity.lat, travelerCity.lng) &&
            distance(ll(t), [travelerCity.lat!, travelerCity.lng!]) > 100) continue;
        const pt = map.latLngToLayerPoint(ll(t));
        const group = groups.find((g) => {
          const width = g.people.length > 1 ? 82 : 43;
          return Math.abs(g.x - pt.x) < width && Math.abs(g.y - pt.y) < 48;
        });
        if (group) group.people.push(t);
        else groups.push({ people: [t], x: pt.x, y: pt.y });
      }
      for (const g of groups) {
        const people = g.people;
        const first = people[0];
        if (people.length === 1) {
          addMarker(ll(first), travelerAvatarHtml(first, true) +
            '<span class="lm-friend-label">' + escHtml(clean(first.label)) + "</span>",
            first.label + " · " + (first.freshness || first.area),
            () => openTraveler(first), 1400, "traveler:" + first.id);
        } else {
          const shown = people.slice(0, 3);
          const rest = people.length - shown.length;
          const html = '<div class="lm-crew-stack" data-traveler-ids="' + escHtml(JSON.stringify(people.map(t => t.id))) + '">' + shown.map((t) => travelerAvatarHtml(t, false)).join("") +
            (rest > 0 ? '<span class="lm-crew-more">+' + rest + "</span>" : "") + "</div>" +
            '<span class="lm-friend-label">' + people.length + " travelers</span>";
          addMarker(ll(first), html, people.map((t) => t.label).join(", "),
            () => setCrewGroup(people), 1400, "travelers:" + people.map((t) => t.id).join(","));
        }
      }
    }
    const sharedTraveler = viewLayers.friends && !share.demo && resolved.travelers.some((t) => t.self);
    if (share.on && !sharedTraveler && (!liveTrip || (!share.demo && share.lat != null && share.lng != null))) {
      const lat = share.lat ?? (liveTrip ? null : DEMO_SELF_PIN.lat);
      const lng = share.lng ?? (liveTrip ? null : DEMO_SELF_PIN.lng);
      if (valid(lat, lng)) {
        addMarker([lat!, lng!], '<div class="lm-self" title="You"></div>', "You", () => {}, 1600, "self");
      }
    }
    for (const old of previousMarkers.values()) layer.removeLayer(old.marker);
    markerCacheRef.current = nextMarkers;
    const host = map.getContainer() as HTMLElement & { _travisZoom?: number };
    const snapshots = new Map([...placeGroups].map(([marker, points]) => {
      const entry = registeredMarkers.get(marker)!;
      const el = marker.getElement() as HTMLElement | undefined;
      return [marker, {
        points, html: entry.html, click: entry.click,
        title: el?.getAttribute("aria-label") || el?.title || "",
      }] as const;
    }));
    const changed = new Set<LeafletNS>();
    const layout = () => {
      if (!host.isConnected || !host.clientWidth || !host.clientHeight) return;
      for (const marker of changed) {
        const original = snapshots.get(marker)!;
        const entry = registeredMarkers.get(marker)!;
        entry.html = original.html;
        entry.click = original.click;
        placeGroups.set(marker, original.points);
        const el = marker.getElement() as HTMLElement | undefined;
        if (el) {
          el.innerHTML = original.html;
          el.title = original.title;
          el.setAttribute("aria-label", original.title);
        }
      }
      changed.clear();
      host._travisZoom = map.getZoom();
      const unresolved = layoutMapMarkers(host, created, { strict: true }) || [];
      const absorbed = new Set<LeafletNS>();
      for (const item of unresolved) {
        const source = placeGroups.get(item.marker);
        if (!source) continue;
        const pos = map.latLngToContainerPoint(item.marker.getLatLng());
        let nearest: LeafletNS = null;
        let best = Infinity;
        for (const marker of placeGroups.keys()) {
          const el = marker.getElement() as HTMLElement | undefined;
          if (marker === item.marker || !el || el.hasAttribute("data-map-hidden")) continue;
          const q = map.latLngToContainerPoint(marker.getLatLng());
          const d = Math.hypot(pos.x - q.x, pos.y - q.y);
          if (d < best) { nearest = marker; best = d; }
        }
        if (nearest) {
          const combined = [...placeGroups.get(nearest)!, ...source];
          placeGroups.set(nearest, combined);
          const entry = registeredMarkers.get(nearest)!;
          entry.html = clusterContent(combined);
          entry.click = () => openCluster(combined);
          const el = nearest.getElement() as HTMLElement;
          el.innerHTML = entry.html;
          el.title = combined.length + " places";
          el.setAttribute("aria-label", el.title);
          changed.add(nearest);
          absorbed.add(item.marker);
        }
      }
      if (absorbed.size) {
        const remaining = created.filter(item => !absorbed.has(item.marker));
        layoutMapMarkers(host, remaining, { strict: true });
        for (const item of unresolved) {
          const el = item.marker.getElement() as HTMLElement | undefined;
          if (el && !absorbed.has(item.marker)) {
            // The second layout pass retries these markers.
            continue;
          }
          if (el) {
            el.style.visibility = "hidden";
            el.style.pointerEvents = "none";
            el.setAttribute("data-map-hidden", "1");
            el.setAttribute("aria-hidden", "true");
            el.setAttribute("data-map-aria", "1");
          }
        }
      }
      applySelection(host, selectedRef.current);
    };
    layout();
    layoutRef.current = layout;
    return () => {
      if (layoutRef.current === layout) layoutRef.current = () => {};
    };
  }, [mapReady, resolved, viewLayers, city, zoomVersion, layoutVersion, share, liveTrip, canShow, data.tripId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => layoutRef.current());
    };
    map.on("moveend", schedule);
    map.on("travisresize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      map.off("moveend", schedule);
      map.off("travisresize", schedule);
    };
  }, [mapReady]);

  useEffect(() => {
    selectedRef.current = place?.id ?? null;
    if (mapEl.current) applySelection(mapEl.current, selectedRef.current);
  }, [place?.id, mapReady]);

  useEffect(() => {
    if (!ready) return;
    if (failed || (canShow ? tilesReady : true)) notifyHost("travis-map-ready");
  }, [ready, failed, canShow, tilesReady]);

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

  function toggleLayer(id: LayerId) {
    const on = !layers[id];
    setLayers((prev) => ({ ...prev, [id]: on }));
    if (id !== "anchors" && place?.layer === id) setPlace(null);
    setGroup(null);
    setCrewGroup(null);
    if (id === "friends" && !on) setMeet(null);
    if (id === "flights") {
      if (on) {
        if (city != null) setCity(null);
        window.setTimeout(() => fitRef.current("flights", true), 0);
      } else {
        fitView("trip", true);
      }
    } else if (id === "friends" && on) {
      const map = mapRef.current;
      const people = resolved.travelers;
      if (map && people.length) {
        const bounds = map.getBounds();
        if (!people.some((t) => bounds.contains(ll(t)))) fitView("friends", true);
      }
    } else if (id === "friends" && !on && autoViewRef.current === "friends") {
      fitView("trip", true);
    }
  }

  const cancelDesktopHover = () => {
    if (hoverTimer.current !== null) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  };

  const desktopSelected = useMemo(() => {
    if (!desktop) return new Set<string>();
    const ids = new Set<string>();
    if (place) ids.add(place.id);
    group?.forEach(p => ids.add(p.id));
    if (meet) ids.add("person:" + meet.id);
    crewGroup?.forEach(t => ids.add("person:" + t.id));
    return new Set(desktopItems.filter(item => item.matches.some(id => ids.has(id))).map(item => item.id));
  }, [desktop, desktopItems, place, group, meet, crewGroup]);

  const previousDesktopView = useRef("");
  useEffect(() => {
    if (!mapReady) return;
    const key = desktop ? "desktop:" + desktopTab : "mobile";
    const previous = previousDesktopView.current;
    previousDesktopView.current = key;
    if (previous === key) return;
    if (desktop || previous.startsWith("desktop")) {
      fitRef.current("trip", Boolean(previous) && previous.startsWith("desktop") && desktop);
    }
  }, [desktop, desktopTab, mapReady]);

  useEffect(() => {
    const host = mapEl.current;
    if (!desktop || !host) return;
    const active = desktopHover
      ? desktopItems.filter(item => item.id === desktopHover)
      : desktopItems.filter(item => desktopSelected.has(item.id));
    const ids = new Set<string>();
    active.forEach(item => {
      if (item.person) ids.add("person:" + item.person.id);
      else if (item.id.startsWith("flight:") && item.id !== "") item.matches.forEach(id => ids.add(id));
      else ids.add(item.id);
    });
    const apply = () => {
      host.querySelectorAll<HTMLElement>("[data-place-id], [data-place-ids], [data-traveler-ids]").forEach(el => {
        let keys: string[] = [];
        if (el.dataset.placeId) keys = [el.dataset.placeId];
        else {
          try {
            if (el.dataset.placeIds) keys = JSON.parse(el.dataset.placeIds);
            else if (el.dataset.travelerIds) keys = (JSON.parse(el.dataset.travelerIds) as string[]).map(id => "person:" + id);
          } catch {}
        }
        const on = keys.some(id => ids.has(id));
        el.classList.toggle("lm-desk-highlight", on);
      });
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(host, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      host.querySelectorAll(".lm-desk-highlight").forEach(el => el.classList.remove("lm-desk-highlight"));
    };
  }, [desktop, desktopHover, desktopItems, desktopSelected, mapReady, canShow]);

  useEffect(() => {
    if (!desktop || !desktopList.current || (!place && !group && !meet && !crewGroup)) return;
    const list = desktopList.current;
    const el = list.querySelector<HTMLElement>(".lm-desk-row.is-selected");
    if (!el) return;
    const a = el.getBoundingClientRect();
    const b = list.getBoundingClientRect();
    if (a.top < b.top) list.scrollTop -= b.top - a.top + 8;
    else if (a.bottom > b.bottom) list.scrollTop += a.bottom - b.bottom + 8;
  }, [desktop, place, group, meet, crewGroup]);

  function centerDesktopItem(item: DesktopMapItem) {
    const map = mapRef.current;
    const el = mapEl.current;
    if (!map || !el || !item.points.length || !el.clientWidth) return;
    autoViewRef.current = "manual";
    const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (item.points.length > 1) {
      fitMapPoints(map, item.points, el, animate, 13);
    } else {
      map.setView(item.points[0], Math.max(map.getZoom(), 15), { animate, duration: 0.2 });
    }
  }

  function hoverDesktopItem(item: DesktopMapItem) {
    cancelDesktopHover();
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = null;
      setDesktopHover(item.id);
      centerDesktopItem(item);
    }, 180);
  }

  function selectDesktopItem(item: DesktopMapItem) {
    cancelDesktopHover();
    setDesktopHover(null);
    setPlace(null); setGroup(null); setMeet(null); setCrewGroup(null);
    if (item.person) {
      const t = item.person;
      setMeet({
        id: t.id, lat: t.lat, lng: t.lng, area: t.area, freshness: item.subtitle,
        profile: { id: t.id, label: t.label, initials: t.initials, color: t.color, avatar: t.avatar },
      });
    } else if (desktopTab === "flights" && item.id.startsWith("flight:")) {
      const f = resolved.flights.find(f => "flight:" + f.id === item.id);
      const end = f?.b || f?.a;
      if (f && end) setPlace({
        ...end, id: item.id, name: f.name, kind: "Flight", layer: "flights",
        price: f.price, priceNote: f.priceNote, date: f.date,
      });
    } else {
      const p = resolved.places.find(p => p.id === item.id);
      if (p) setPlace(p);
    }
    centerDesktopItem(item);
  }

  function chooseDesktopTab(id: LayerId) {
    cancelDesktopHover();
    setDesktopHover(null);
    setPlace(null); setGroup(null); setMeet(null); setCrewGroup(null);
    if (id === desktopTab) {
      fitView("trip", true);
      return;
    }
    setDesktopTab(id);
    if (desktopList.current) desktopList.current.scrollTop = 0;
  }

  const navTrip = useEmbeddedMapTrip(embedded);
  const [resolvedBackTrip, setResolvedBackTrip] = useState<string | null>(null);
  useEffect(() => {
    // Resolve the visible URL after hydration, including cleaned and embedded map URLs.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResolvedBackTrip(currentMapTrip(navTrip));
  }, [navTrip]);

  useEffect(() => {
    if ((window as Window & { navigation?: unknown }).navigation || window.parent !== window) return;
    try {
      const raw = sessionStorage.getItem(MAP_ENTRY_KEY);
      if (!raw) return;
      sessionStorage.removeItem(MAP_ENTRY_KEY);
      const entry = JSON.parse(raw) as { from?: string; to?: string; time?: number };
      if (
        typeof entry.from === "string" &&
        typeof entry.to === "string" &&
        (entry.to === window.location.pathname + window.location.search ||
          (tripForMapLocation(entry.to, window.location.origin) !== null &&
            tripForMapLocation(entry.to, window.location.origin) === tripForMapLocation(window.location.href, window.location.origin))) &&
        typeof entry.time === "number" &&
        Date.now() - entry.time < 30000
      ) {
        window.history.replaceState({ ...window.history.state, [MAP_HISTORY_KEY]: entry.from }, "");
      }
    } catch {
      /* The back button can still use the referrer or fallback. */
    }
  }, []);

  // The initial view stays on the destination even when the flights layer is visible.
  const loading = !ready || tripLoading || (canShow && !failed && (!mapReady || !tilesReady));

  return (
    <div className={"tc-map-page tc-shell lm-page" + (embedded ? " is-embedded" : "") + (desktop ? " lm-desktop" : "")}>
      <div className="tc-map-stage lm-stage">
        <div ref={mapEl} className="tc-map-el lm-el" style={{ visibility: hasData || (canShow && !liveTrip) ? "visible" : "hidden" }} />

        <div className={"lm-toolbar" + (navTrip ? " lm-has-trip" : "")}>
          {navTrip ? <TripSubpageMenu trip={navTrip} className={navStyles.round + " " + navStyles.mapRound} /> : null}
          <div className="lm-map-controls">
            <a
              className="lm-round lm-back"
              href={mapBackFallback(resolvedBackTrip || navTrip)}
              target={embedded ? "_top" : undefined}
              aria-label="Leave map"
              title="Leave map"
              onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                const trip = currentMapTrip(navTrip);
                const inFrame = window.parent !== window;
                if (inFrame) {
                  try {
                    const host = window.parent.document.getElementById("homeMapOverlay");
                    if (host && host.contains(window.frameElement)) {
                      // Closing the overlay reveals the exact trip screen underneath.
                      notifyHost("travis-map-close");
                      return;
                    }
                  } catch {
                    /* Use the current trip's overview. */
                  }
                  let destination = mapBackFallback(trip);
                  try {
                    const parent = window.parent.location.href;
                    if (trip && tripForMapLocation(parent, window.location.origin) === trip &&
                        !/(^|\/)map\/?$/.test(window.parent.location.pathname)) {
                      destination = parent;
                    }
                  } catch {
                    /* Cross-origin parent: use the trip overview. */
                  }
                  try { (window.top || window).location.assign(destination); }
                  catch { window.location.assign(destination); }
                  return;
                }
                const target = previousMapTarget(trip);
                if (trip && !/(?:^|\/)(map|keys|wallet)\/?$/.test(new URL(target.url, window.location.origin).pathname)) {
                  markCompanionReturn(trip);
                }
                if (target.steps) window.history.go(-target.steps);
                else window.location.assign(target.url);
              }}
            >
              <span className="lm-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </span>
            </a>
            {hasData || (!liveTrip && ready) ? (
              <div className="lm-layers" role="group" aria-label="Map layers">
                {LAYERS.map((l) => (
                  <button key={l.id} type="button" className={"lm-layer" + (layers[l.id] ? " active" : "")}
                    aria-pressed={layers[l.id]} aria-label={l.label} title={l.label} onClick={() => toggleLayer(l.id)}>
                    <Icon name={l.id} /><span>{l.label}</span>
                  </button>
                ))}
                {<>
                  <button type="button" className={"lm-layer lm-friends-toggle" + (layers.friends ? " active" : "")}
                    aria-pressed={layers.friends} aria-label="Friends" title="Friends" onClick={() => toggleLayer("friends")}>
                    <Icon name="friends" />
                  </button>
                </>}
              </div>
            ) : <div />}
          </div>
        </div>

        {resolved.cities.length > 1 ? (
          <div className="lm-cities" role="group" aria-label="Cities">
            <button type="button" className={city == null ? "active" : ""} aria-pressed={city == null}
              onClick={() => { setCity(null); setPlace(null); setGroup(null); }}>All</button>
            {resolved.cities.map((c) => (
              <button key={c.index} type="button" className={city === c.index ? "active" : ""}
                aria-pressed={city === c.index} disabled={!valid(c.lat, c.lng)}
                onClick={() => { setCity(c.index); setPlace(null); setGroup(null); }}>{clean(c.name)}</button>
            ))}
          </div>
        ) : null}

        {hasData ? (
          <div className="lm-zoom">
            {!loading ? (<>
            <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => { autoViewRef.current = "manual"; mapRef.current?.zoomIn(); }}><Icon name="plus" /></button>
            <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => { autoViewRef.current = "manual"; mapRef.current?.zoomOut(); }}><Icon name="minus" /></button>
            <button type="button" aria-label="Fit to trip" title="Fit to trip" onClick={() => fitView("trip", true)}><Icon name="fit" /></button>
            </>) : null}
            <div className="lm-share-wrap">
              <button type="button" className={"lm-round" + (share.on ? " active" : "")}
                aria-label={share.on ? "Sharing location" : "Share location"} title={share.on ? "Sharing location" : "Share location"}
                aria-expanded={durOpen} onClick={() => setDurOpen((v) => !v)}>
                <Icon name="share" />
              </button>
              {durOpen ? (
                <div className="lm-share-menu" role="menu">
                  <button type="button" role="menuitemradio" aria-checked={!share.on} onClick={stopShare}>Off</button>
                  {LIVE_SHARE_DURATIONS.map((d) => (
                    <button key={d.id} type="button" role="menuitemradio" aria-checked={share.on && share.duration === d.id}
                      onClick={() => startShare(d.id)}>{d.label}</button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {ready && !loading && !hasData ? (
          <div className="lm-empty">
            <div className="lm-empty-icon"><Icon name="map" /></div>
            <div>No places yet</div>
          </div>
        ) : null}

        {failed ? <div className="lm-empty"><div className="lm-empty-icon"><Icon name="map" /></div><div>Can&apos;t connect to the map</div></div> : null}
        {tileFailed && !failed ? <div className="lm-notice" role="status">Can&apos;t connect to the map</div> : null}

        {place ? (
          <div className="lm-detail">
            <div className={"lm-detail-icon" + (place.layer === "anchors" ? " is-anchor" : place.highlighted ? " is-top" : "")}>
              <Icon name={place.layer === "anchors" ? (place.wedding ? "wedding" : "anchors") : place.kind === "Food" ? "food" : place.layer || "activities"} />
            </div>
            <div className="lm-detail-text">
              <div className="lm-detail-name">{clean(place.name)}</div>
              <div className="lm-detail-sub">
                {[place.price ? place.price + (place.priceNote ? " " + place.priceNote : "") : "", place.date, place.area && place.area !== place.name ? place.area : ""]
                  .filter(Boolean).join(" · ") || place.kind}
              </div>
            </div>
            <button type="button" className="lm-directions" aria-label="Directions" title="Directions"
              onClick={() => window.open("https://www.google.com/maps/dir/?api=1&destination=" + place.lat + "," + place.lng, "_blank", "noopener,noreferrer")}>
              <Icon name="direction" />
            </button>
            <button type="button" className="lm-dismiss" aria-label="Close details" onClick={() => setPlace(null)}><CloseIcon /></button>
          </div>
        ) : null}

        {group ? (
          <div className="lm-detail lm-group">
            <button type="button" className="lm-dismiss" aria-label="Close details" onClick={() => setGroup(null)}><CloseIcon /></button>
            <div className="lm-group-list">
              {group.map((p) => (
                <button type="button" key={p.id} onClick={() => { setGroup(null); setPlace(p); }}>
                  <span className={p.highlighted ? "lm-green" : ""}>{clean(p.name)}</span>
                  {p.price ? <span>{p.price}</span> : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {crewGroup ? (
          <div className="lm-detail lm-group">
            <button type="button" className="lm-dismiss" aria-label="Close details" onClick={() => setCrewGroup(null)}><CloseIcon /></button>
            <div className="lm-traveler-list">
              {crewGroup.map((t) => (
                <button type="button" key={t.id} onClick={() => {
                  setCrewGroup(null);
                  setMeet({
                    id: t.id, lat: t.lat, lng: t.lng, area: t.area,
                    freshness: t.freshness || (t.positionKind === "origin" ? "From " + t.area : t.area),
                    profile: { id: t.id, label: t.label, initials: t.initials, color: t.color, avatar: t.avatar },
                  });
                }}>
                  <span className="lm-traveler-avatar" style={{ "--person": t.color, "--person-ink": personInk(t.color) } as React.CSSProperties}>
                    {travelerPhoto(t.avatar) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={travelerPhoto(t.avatar)} alt="" referrerPolicy="no-referrer" onError={(e) => e.currentTarget.remove()} />
                    ) : null}
                    {t.initials}
                  </span>
                  <span className="lm-traveler-name">{clean(t.label)}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {meet ? (
          <div className="lm-detail">
            <div className="lm-detail-avatar" style={{ "--person": meet.profile.color, "--person-ink": personInk(meet.profile.color) } as React.CSSProperties}>
              {meet.profile.initials}
              {travelerPhoto(meet.profile.avatar) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={travelerPhoto(meet.profile.avatar)} alt="" referrerPolicy="no-referrer" onError={(e) => e.currentTarget.remove()} />
              ) : null}
            </div>
            <div className="lm-detail-text">
              <div className="lm-detail-name">{meet.profile.label}</div>
              <div className="lm-detail-sub">{meet.freshness}</div>
            </div>
            <button type="button" className="lm-directions" aria-label="Directions" title="Directions"
              onClick={() => window.open("https://www.google.com/maps/dir/?api=1&destination=" + meet.lat + "," + meet.lng + "&travelmode=walking", "_blank", "noopener,noreferrer")}>
              <Icon name="direction" />
            </button>
            <button type="button" className="lm-dismiss" aria-label="Close details" onClick={() => setMeet(null)}><CloseIcon /></button>
          </div>
        ) : null}

        {loading ? <div className="lm-skeleton" role="status" aria-label="Loading map"><i /><i /><i /></div> : null}
      </div>
      {desktop ? (
        <aside className="lm-desk-panel" aria-label="Map places">
          <header className="lm-desk-head">
            <h1 tabIndex={-1}>{clean(data.title || data.destination?.name || (!ready ? "" : "Map"))}</h1>
            {data.subtitle ? <p>{clean(data.subtitle)}</p> : null}
          </header>
          <div className="lm-desk-tabs" role="group" aria-label="Map layers">
            {[...LAYERS, { id: "friends" as LayerId, label: "Crew" }].map(l => (
              <button key={l.id} type="button" className={"lm-layer" + (desktopTab === l.id ? " active" : "")}
                aria-pressed={desktopTab === l.id} aria-label={l.label} title={l.label}
                onClick={() => chooseDesktopTab(l.id)}>
                <Icon name={l.id} /><span>{l.label}</span>
              </button>
            ))}
          </div>
          <div className="lm-desk-list" ref={desktopList}
            onMouseLeave={() => { cancelDesktopHover(); setDesktopHover(null); }}>
            {desktopItems.map(item => {
              const selected = desktopSelected.has(item.id);
              return (
                <div className={"lm-desk-row" + (selected ? " is-selected" : "") + (desktopHover === item.id ? " is-hovered" : "")} key={item.id}>
                  <button type="button" className="lm-desk-item" aria-pressed={selected}
                    onMouseMove={() => {
                      if (desktopHover !== item.id && hoverTimer.current === null) hoverDesktopItem(item);
                    }}
                    onMouseLeave={cancelDesktopHover}
                    onClick={() => selectDesktopItem(item)}>
                    <DesktopThumb item={item} />
                    <span className="lm-desk-copy">
                      <span className="lm-desk-name">{item.name}</span>
                      {item.subtitle ? <span className="lm-desk-sub">{item.subtitle}</span> : null}
                      {item.price || item.votes || item.highlighted ? (
                        <span className="lm-desk-meta">
                          {item.price ? <span className={"lm-desk-price" + (item.highlighted ? " is-top" : "")}>{item.price}<span className="lm-desk-price-note">{item.priceNote ? " " + item.priceNote : ""}</span></span> : null}
                          {item.votes ? <span className="lm-desk-votes">{item.votes} {item.votes === 1 ? "vote" : "votes"}</span> :
                            item.highlighted && !item.price ? <span className="lm-desk-votes">{item.voted ? "Voted" : "Top pick"}</span> : null}
                        </span>
                      ) : null}
                    </span>
                  </button>
                  {selected && item.points.length ? (
                    <a className="lm-desk-directions" aria-label={"Directions to " + item.name} title="Directions"
                      href={"https://www.google.com/maps/dir/?api=1&destination=" +
                        (item.id.startsWith("flight:") ? item.points[item.points.length - 1] : item.points[0]).join(",")}
                      target="_blank" rel="noopener noreferrer">
                      <Icon name="direction" />
                    </a>
                  ) : null}
                </div>
              );
            })}
            {ready && !loading && desktopItems.length === 0 ? (
              <div className="lm-desk-empty">
                <Icon name={desktopTab} />
                <span>{({ stays: "No stays yet", activities: "No activities yet", anchors: "No anchors yet", flights: "No flights yet", friends: "No crew locations yet" })[desktopTab]}</span>
              </div>
            ) : null}
          </div>
        </aside>
      ) : null}
      {toast ? <div className="tc-toast lm-toast">{toast}</div> : null}
    </div>
  );
}
