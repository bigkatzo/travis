"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Travis } from "@/components/travis/Travis";

export type DeskRailItem = {
  id: string;
  label: string;
  shortLabel?: string;
  href?: string;
  onClick?: () => void;
  icon: "overview" | "explore" | "plan" | "votes" | "tab" | "trips";
};

export type DeskRailLink = {
  id: string;
  label: string;
  href?: string;
  onClick?: () => void;
  icon: "invite" | "settings" | "help" | "terms" | "privacy";
  external?: boolean;
};

const STORAGE_KEY = "travis.deskRail";

function NavIcon({ name, active }: { name: DeskRailItem["icon"]; active?: boolean }) {
  const stroke = active ? 2.35 : 1.8;
  const common = {
    viewBox: "0 0 24 24",
    fill: "none" as const,
    stroke: "currentColor",
    strokeWidth: stroke,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className: "h-[22px] w-[22px] shrink-0",
  };
  switch (name) {
    case "overview":
      return (
        <svg {...common}>
          <rect x={4} y={7} width={16} height={12.5} rx={2.5} />
          <path d="M9 7V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2" />
          <path d="M8.5 7v12.5M15.5 7v12.5" />
          <path d="M7 19.5V21m10-1.5V21" />
        </svg>
      );
    case "explore":
      return (
        <svg {...common}>
          <path d="M9.5 12.1L5.4 18.7L12.94 15.63Z" fill="currentColor" fillOpacity="0.3" stroke="none" />
          <path d="M20.35 4.07L3.85 5.73Q3.2 5.8 3.66 6.26L9.04 11.64Q9.5 12.1 9.16 12.65L5.74 18.15Q5.4 18.7 6 18.45L12.34 15.88Q12.94 15.63 13.39 16.09L17.25 20.04Q17.7 20.5 17.83 19.86L20.87 4.64Q21 4 20.35 4.07Z" />
          <path d="M21 4L9.5 12.1L12.94 15.63" />
        </svg>
      );
    case "plan":
      return (
        <svg {...common}>
          <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
          <path d="m8.5 15 2.2 2.2 4.5-4.5" />
        </svg>
      );
    case "votes":
      return (
        <svg {...common}>
          <path d="M8 21h8" />
          <path d="M12 17v4" />
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
          <path d="M17 5h3v2a3 3 0 0 1-3 3" />
          <path d="M7 5H4v2a3 3 0 0 0 3 3" />
        </svg>
      );
    case "tab":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="15" rx="3" />
          <path d="M3 9h18m-6 3h6v5h-6a2.5 2.5 0 0 1 0-5z" />
        </svg>
      );
    case "trips":
      return (
        <svg {...common}>
          <path d="M4 10.5 12 4l8 6.5V20a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 20v-9.5Z" />
          <path d="M9.5 21.5v-6h5v6" />
        </svg>
      );
  }
}

function LinkIcon({ name }: { name: DeskRailLink["icon"] }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none" as const,
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className: "h-[18px] w-[18px] shrink-0",
  };
  switch (name) {
    case "invite":
      return (
        <svg {...common}>
          <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
          <path d="M16 6l-4-4-4 4" />
          <path d="M12 2v14" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
        </svg>
      );
    case "help":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 5" />
          <path d="M12 17h.01" />
        </svg>
      );
    case "terms":
      return (
        <svg {...common}>
          <path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
          <path d="M14 3v5h5" />
        </svg>
      );
    case "privacy":
      return (
        <svg {...common}>
          <path d="M12 3 5 6v6c0 5 3.5 8.5 7 9 3.5-.5 7-4 7-9V6l-7-3Z" />
        </svg>
      );
  }
}

const DEFAULT_LINKS: DeskRailLink[] = [
  { id: "terms", label: "Terms", href: "/terms", icon: "terms", external: true },
  { id: "privacy", label: "Privacy", href: "/privacy", icon: "privacy", external: true },
];

export function DeskRail({
  items,
  activeId,
  links,
}: {
  items: DeskRailItem[];
  activeId: string;
  links?: DeskRailLink[];
}) {
  const [expanded, setExpanded] = useState(false);
  const [ready, setReady] = useState(false);
  const hoverTimer = useRef<number | null>(null);
  const secondary = links ?? DEFAULT_LINKS;

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const apply = () => {
      const desktop = mq.matches;
      setReady(desktop);
      document.body.classList.toggle("desk-rail-ready", desktop);
      if (!desktop) {
        document.body.removeAttribute("data-rail");
        return;
      }
      let pref = "collapsed";
      try {
        pref = localStorage.getItem(STORAGE_KEY) || "collapsed";
      } catch {
        /* ignore */
      }
      const on = pref === "expanded";
      setExpanded(on);
      if (on) document.body.dataset.rail = "expanded";
      else document.body.removeAttribute("data-rail");
    };
    apply();
    mq.addEventListener("change", apply);
    return () => {
      mq.removeEventListener("change", apply);
      document.body.classList.remove("desk-rail-ready");
      document.body.removeAttribute("data-rail");
    };
  }, []);

  const setRail = useCallback((on: boolean) => {
    setExpanded(on);
    if (on) document.body.dataset.rail = "expanded";
    else document.body.removeAttribute("data-rail");
    try {
      localStorage.setItem(STORAGE_KEY, on ? "expanded" : "collapsed");
    } catch {
      /* ignore */
    }
  }, []);

  if (!ready) return null;

  return (
    <aside className="desk-rail" aria-label="Desktop navigation">
      <div className="desk-rail-panel">
        <div className="desk-rail-head">
          <button
            type="button"
            className="desk-rail-brand"
            aria-label={expanded ? "Travis" : "Expand navigation"}
            onClick={() => {
              // Brand expands when collapsed; « collapses. Home lives on Trips.
              if (!expanded) setRail(true);
            }}
            onMouseEnter={() => {
              if (expanded) return;
              if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
              hoverTimer.current = window.setTimeout(() => setRail(true), 280);
            }}
            onMouseLeave={() => {
              if (hoverTimer.current) {
                window.clearTimeout(hoverTimer.current);
                hoverTimer.current = null;
              }
            }}
          >
            <Travis size={36} expression="idle" />
            <span className="desk-rail-word">Travis</span>
          </button>
          <button
            type="button"
            className="desk-rail-collapse"
            aria-label="Collapse sidebar"
            title="Collapse"
            onClick={() => setRail(false)}
          >
            «
          </button>
        </div>

        <nav className="desk-rail-nav" aria-label="Primary">
          {items.map((item) => {
            const active = item.id === activeId;
            const label =
              expanded && item.shortLabel ? item.label : item.shortLabel || item.label;
            const className = `desk-rail-item${active ? " active" : ""}`;
            const content = (
              <>
                <NavIcon name={item.icon} active={active} />
                <span className="desk-rail-label">{label}</span>
              </>
            );
            if (item.href) {
              const staticHtml =
                item.href.includes(".html") || item.href.startsWith("/plan");
              if (staticHtml) {
                return (
                  <a
                    key={item.id}
                    href={item.href}
                    className={className}
                    data-active={active}
                    aria-label={label}
                    aria-current={active ? "page" : undefined}
                  >
                    {content}
                  </a>
                );
              }
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className={className}
                  data-active={active}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                >
                  {content}
                </Link>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                className={className}
                onClick={item.onClick}
                aria-label={label}
                aria-current={active ? "page" : undefined}
              >
                {content}
              </button>
            );
          })}
        </nav>

        <div className="desk-rail-more">
          <div className="desk-rail-sec">Trip</div>
          {secondary
            .filter((l) => l.icon === "invite" || l.icon === "settings")
            .map((l) => (
              <RailAction key={l.id} link={l} />
            ))}
          <div className="desk-rail-sec">Help</div>
          {secondary
            .filter((l) => l.icon !== "invite" && l.icon !== "settings")
            .map((l) => (
              <RailAction key={l.id} link={l} />
            ))}
        </div>
      </div>
    </aside>
  );
}

function RailAction({ link }: { link: DeskRailLink }) {
  const content = (
    <>
      <LinkIcon name={link.icon} />
      {link.label}
    </>
  );
  if (link.href) {
    return (
      <a
        className="desk-rail-link"
        href={link.href}
        target={link.external ? "_blank" : undefined}
        rel={link.external ? "noopener" : undefined}
      >
        {content}
      </a>
    );
  }
  return (
    <button type="button" className="desk-rail-link" onClick={link.onClick}>
      {content}
    </button>
  );
}
