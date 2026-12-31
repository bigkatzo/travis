"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

type Area = { name: string; lat: number; lng: number };

/* eslint-disable @typescript-eslint/no-explicit-any */
export function AreaGuideMap({
  areas,
  city,
  onSelectArea,
  disabled,
  fallback,
}: {
  areas: Area[];
  city: string;
  onSelectArea: (name: string) => void;
  disabled?: boolean;
  fallback: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const select = useRef(onSelectArea);
  const locked = useRef(disabled);
  useEffect(() => { select.current = onSelectArea; locked.current = disabled; }, [onSelectArea, disabled]);
  const signature = JSON.stringify(areas.map(({ name, lat, lng }) => ({ name, lat, lng })));

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    let map: any = null;
    let stopResize: (() => void) | null = null;
    const points = (JSON.parse(signature) as Area[]).filter(
      (a) => Number.isFinite(a.lat) && Number.isFinite(a.lng) && Math.abs(a.lat) <= 90 && Math.abs(a.lng) <= 180,
    );
    if (!points.length) return;

    const start = async () => {
      try {
        const shared = await import("@/components/trip-companion/mapbox-basemap");
        if (cancelled) return;
        const [L, token] = await Promise.all([shared.loadLeafletMap(), shared.loadMapToken()]);
        if (cancelled) return;
        map = L.map(el, {
          zoomControl: false, scrollWheelZoom: false, dragging: false,
          touchZoom: false, doubleClickZoom: false, keyboard: false,
          attributionControl: true, maxZoom: 19, zoomSnap: 0.5,
        });
        const fitPoints = shared.tripViewPoints({ places: points, cities: [], center: null, city: null });
        const fit = () => {
          if (!cancelled && map) {
            shared.fitMapPoints(map, fitPoints, el, false, 14);
            shared.layoutExistingMap(map);
          }
        };
        fit();
        shared.attachBasemap(L, map, {
          token,
          onError: () => { if (!cancelled) setFailed(true); },
        });
        const items: { marker: any; priority: number; anchor: boolean }[] = [];
        points.forEach((a, i) => {
          const root = document.createElement("div");
          root.className = "lm-pin is-stay has-price tm-area-pin";
          const number = document.createElement("b");
          number.textContent = String(i + 1);
          const label = document.createElement("span");
          label.className = "lm-price";
          label.textContent = a.name;
          root.append(number, label);
          const marker = L.marker([a.lat, a.lng], {
            icon: L.divIcon({ className: "tc-pin-wrap", html: root.outerHTML, iconSize: [0, 0], iconAnchor: [0, 0] }),
            title: a.name, alt: a.name, keyboard: true,
          }).addTo(map);
          marker.on("click", () => { if (!locked.current) select.current(a.name); });
          items.push({ marker, priority: 100 - i, anchor: false });
        });
        shared.layoutMapMarkers(el, items);
        const watcher = shared.watchMapResize(map, fit, { alwaysRefit: true });
        stopResize = watcher.stop;
      } catch {
        if (!cancelled) setFailed(true);
      }
    };

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        void start();
      }
    }, { rootMargin: "80px" });
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
      stopResize?.();
      if (map) map.remove();
      map = null;
    };
  }, [signature]);

  if (failed || !areas.length) return <>{fallback}</>;
  return <div ref={host} role="region" aria-label={city + " neighborhoods"} className="absolute inset-0 z-0" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", background: "#171921" }} />;
}
