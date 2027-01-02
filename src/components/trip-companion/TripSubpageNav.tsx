"use client";

import { useEffect, useRef, useState, useSyncExternalStore, createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import {
  isCompanionPath,
  parseTripContext,
  tripContextFromSearch,
  tripHomePath,
  tripNavPath,
  type TripNavEntry,
} from "@/lib/trip-companion/trip-nav";
import { useBodyScrollLock } from "@/lib/scroll-lock";
import styles from "./TripSubpageNav.module.css";

const ICONS: Record<TripNavEntry, string> = {
  "home": "<rect x=\"4\" y=\"7\" width=\"16\" height=\"12.5\" rx=\"2.5\"/><path d=\"M9 7V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2\"/><path d=\"M8.5 7v12.5M15.5 7v12.5\"/><path d=\"M7 19.5V21m10-1.5V21\"/>",
  "explore": "<path d=\"M9.5 12.1L5.4 18.7L12.94 15.63Z\" fill=\"currentColor\" fill-opacity=\"0.3\" stroke=\"none\"/><path d=\"M20.35 4.07L3.85 5.73Q3.2 5.8 3.66 6.26L9.04 11.64Q9.5 12.1 9.16 12.65L5.74 18.15Q5.4 18.7 6 18.45L12.34 15.88Q12.94 15.63 13.39 16.09L17.25 20.04Q17.7 20.5 17.83 19.86L20.87 4.64Q21 4 20.35 4.07Z\"/><path d=\"M21 4L9.5 12.1L12.94 15.63\"/>",
  "plan": "<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"2.5\"/><path d=\"M3.5 10h17M8 3v4M16 3v4\"/><path d=\"m8.5 15 2.2 2.2 4.5-4.5\"/>",
  "tab": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"15\" rx=\"3\"/><path d=\"M3 9h18m-6 3h6v5h-6a2.5 2.5 0 0 1 0-5z\"/>",
  "votes": "<path d=\"M8 21h8\"/><path d=\"M12 17v4\"/><path d=\"M7 4h10v5a5 5 0 0 1-10 0V4Z\"/><path d=\"M17 5h3v2a3 3 0 0 1-3 3\"/><path d=\"M7 5H4v2a3 3 0 0 0 3 3\"/>",
  "map": "<path d=\"m9 4-6 2v14l6-2 6 2 6-2V4l-6 2-6-2Z\"/><path d=\"M9 4v14M15 6v14\"/>",
  "keys": "<circle cx=\"7.5\" cy=\"15.5\" r=\"4.5\"/><path d=\"m10.7 12.3 9.8-9.8\"/><path d=\"m16.5 6.5 3.5 3.5\"/><path d=\"m13.5 9.5 2.5 2.5\"/>",
  "invite": "<path d=\"M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7\"/><path d=\"M16 6l-4-4-4 4\"/><path d=\"M12 2v14\"/>",
  "settings": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z\"/>",
  "help": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 5\"/><path d=\"M12 17h.01\"/>",
  "terms": "<path d=\"M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z\"/><path d=\"M14 3v5h5\"/>",
  "privacy": "<path d=\"M12 3 5 6v6c0 5 3.5 8.5 7 9 3.5-.5 7-4 7-9V6l-7-3Z\"/>",
  "wallet": "<rect x=\"3\" y=\"6\" width=\"18\" height=\"14\" rx=\"3\"/><path d=\"M3 9V6a2 2 0 0 1 2-2h12v2\"/><path d=\"M21 10h-5a3 3 0 0 0 0 6h5\"/><circle cx=\"16\" cy=\"13\" r=\".6\"/>",
  "trips": "<rect x=\"3.5\" y=\"3.5\" width=\"7\" height=\"7\" rx=\"1.8\"/><rect x=\"13.5\" y=\"3.5\" width=\"7\" height=\"7\" rx=\"1.8\"/><rect x=\"13.5\" y=\"13.5\" width=\"7\" height=\"7\" rx=\"1.8\"/><rect x=\"13.5\" y=\"13.5\" width=\"7\" height=\"7\" rx=\"1.8\"/>"
};

const PRIMARY: TripNavEntry[] = ["home", "explore", "plan", "tab", "votes", "map", "keys", "wallet"];
const LABELS: Record<TripNavEntry, string> = {
  home: "Trip",
  explore: "Explore",
  plan: "Plan",
  tab: "Tab",
  votes: "Votes",
  map: "Map",
  keys: "Keys",
  wallet: "Wallet",
  trips: "All my trips",
  invite: "Invite",
  settings: "Settings",
  help: "Help",
  terms: "Terms",
  privacy: "Privacy",
};

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

const InitialTripContext = createContext<string | null>(null);

export function TripContextProvider({ trip, children }: { trip: string | null; children: ReactNode }) {
  return <InitialTripContext.Provider value={trip}>{children}</InitialTripContext.Provider>;
}

/** Trip carried in the URL. */
export function useTripContext(explicit?: string): string | null {
  const pathname = usePathname();
  const initialTrip = useContext(InitialTripContext);
  const trip = useSyncExternalStore(
    subscribe,
    () => tripContextFromSearch(window.location.search),
    () => initialTrip,
  );
  const match = pathname?.match(/^\/t\/([A-Za-z0-9_-]+)\/.+/);
  if (explicit) return parseTripContext(explicit);
  return trip || (match ? parseTripContext(match[1]) : null);
}

type Host = Window & {
  __travisTripNavigation?: {
    context: () => string | null;
    openMenu: () => boolean;
  };
};

/** The map inside a trip belongs to the planner that opened it. */
export function useEmbeddedMapTrip(embedded: boolean): string | null {
  const trip = useTripContext();
  const hostTrip = useSyncExternalStore(
    subscribe,
    () => {
      if (!embedded) return null;
      try {
        const host = window.parent as Host;
        return host !== window ? parseTripContext(host.__travisTripNavigation?.context()) : null;
      } catch {
        return null;
      }
    },
    () => null,
  );
  return trip || hostTrip;
}

export function TripSubpageMenu({
  trip,
  className,
  children,
}: {
  trip: string;
  className?: string;
  children?: ReactNode;
}) {
  const pathname = usePathname();
  const [openState, setOpenState] = useState<{ path: string | null; trip: string } | null>(null);
  const open = openState !== null && openState.path === pathname && openState.trip === trip;
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = () => setOpenState(null);
  useBodyScrollLock(open);

  // Next keeps recently visited pages hidden. Do not restore an open menu
  // when the user returns to one of them with Back or Forward.
  useEffect(() => {
    return () => setOpenState(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    const returnFocus = trigger.current;
    closeButton.current?.focus({ preventScroll: true });
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpenState(null);
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"));
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      returnFocus?.focus({ preventScroll: true });
    };
  }, [open]);

  function onTrigger() {
    try {
      if (isCompanionPath(pathname, "map") && window.parent !== window) {
        const host = window.parent as Host;
        if (host.__travisTripNavigation?.openMenu()) return;
      }
    } catch {
      /* Use this page's panel. */
    }
    setOpenState(open ? null : { path: pathname, trip });
  }

  function link(id: TripNavEntry) {
    const primary = PRIMARY.includes(id);
    const active = (id === "map" && isCompanionPath(pathname, "map")) || (id === "keys" && isCompanionPath(pathname, "keys")) || (id === "wallet" && isCompanionPath(pathname, "wallet"));
    const external = id === "terms" || id === "privacy";
    return (
      <a
        key={id}
        href={tripNavPath(trip, id)}
        target={external ? "_blank" : "_top"}
        rel={external ? "noopener" : undefined}
        className={(primary ? styles.item : styles.link) + (active ? " " + styles.active : "")}
        aria-current={active ? "page" : undefined}
        onClick={(e) => {
          close();
          if (active && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) e.preventDefault();
        }}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: ICONS[id] }}
        />
        <span>{LABELS[id]}</span>
      </a>
    );
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={styles.trigger + (className ? " " + className : "")}
        aria-label="Open trip menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={onTrigger}
      >
        {children ?? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/brand/mascot/expressions/idle.svg" width={36} height={36} alt="" />
        )}
      </button>
      {open
        ? createPortal(
            <div className={styles.layer}>
              <div className={styles.backdrop} onClick={close} />
              <aside ref={panel} className={styles.panel} role="dialog" aria-modal="true" aria-label="Menu" data-trip-menu>
                <div className={styles.head}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/mascot/expressions/idle.svg" width={32} height={32} alt="" />
                  <span>Travis</span>
                  <button ref={closeButton} type="button" className={styles.close} aria-label="Close menu" onClick={close}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </div>
                <nav className={styles.body} aria-label="Trip" data-scroll-lock-scroll>
                  <div className={styles.primary}>{PRIMARY.map(link)}</div>
                  <div className={styles.group}>
                    <div className={styles.more}>{link("trips")}</div>
                    <div className={styles.more + " " + styles.secondary}>
                      <div className={styles.section}>Trip</div>
                      {link("invite")}
                      {link("settings")}
                      <div className={styles.section}>Help</div>
                      {link("help")}
                      {link("terms")}
                      {link("privacy")}
                    </div>
                  </div>
                </nav>
              </aside>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function TripLegalHeaderMenu({ fallback, brand }: { fallback: ReactNode; brand: ReactNode }) {
  const trip = useTripContext();
  if (!trip) return <>{fallback}</>;
  return <TripSubpageMenu trip={trip} className={styles.legal}>{brand}</TripSubpageMenu>;
}

export function TripLegalBackLink({ fallback }: { fallback: ReactNode }) {
  const trip = useTripContext();
  if (!trip) return <>{fallback}</>;
  return (
    <a href={tripHomePath(trip)} target="_top" className="font-semibold text-[#0B1215] underline-offset-2 hover:underline">
      ← Back to trip
    </a>
  );
}

export function TripCrewMenu({ slug }: { slug: string }) {
  const trip = parseTripContext(slug);
  if (!trip) return null;
  return (
    <div className={styles.crewHeader}>
      <TripSubpageMenu trip={trip} className={styles.round} />
    </div>
  );
}
