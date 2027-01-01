"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DEMO_TRIP_CONTEXT, isCompanionPath, tripHomePath, tripSubpagePath } from "@/lib/trip-companion/trip-nav";
import { TripSubpageMenu, useTripContext } from "./TripSubpageNav";
import "./companion.css";

const LINKS = [
  { href: "/map", label: "Map" },
  { href: "/wallet", label: "Wallet" },
  { href: "/keys", label: "Keys" },
] as const;

export function CompanionChrome({
  title,
  children,
  bare = false,
}: {
  title: string;
  children: ReactNode;
  bare?: boolean;
}) {
  const pathname = usePathname();
  const trip = useTripContext();
  // Demo rewrites keep the trip out of the visible query string.
  const backTrip = trip || (
    /^\/demo\/madrid\/(keys|wallet)\/?$/.test(pathname || "") ||
    /^\/(keys|wallet)\/?$/.test(pathname || "")
      ? DEMO_TRIP_CONTEXT
      : null
  );
  if (bare) return <div className="tc-shell">{children}</div>;

  return (
    <div className="tc-shell">
      <header className="tc-top">
        {backTrip && (
          <a className="tc-back" href={tripHomePath(backTrip)} target="_top" aria-label="Back to trip" title="Back to trip">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </a>
        )}
        {trip ? (
          <TripSubpageMenu trip={trip} className="tc-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/mascot/expressions/idle.svg" width={36} height={36} alt="" />
            <div>
              <strong>{title}</strong>
              <span>Madrid demo</span>
            </div>
          </TripSubpageMenu>
        ) : (
          <Link href={backTrip ? tripHomePath(backTrip) : "/app"} className="tc-brand" aria-label="Travis">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/mascot/expressions/idle.svg" width={36} height={36} alt="" />
            <div>
              <strong>{title}</strong>
              <span>Madrid demo</span>
            </div>
          </Link>
        )}
        <nav className="tc-nav" aria-label="Companion routes">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={tripSubpagePath(l.href, trip)}
              aria-current={isCompanionPath(pathname, l.href.slice(1) as "map" | "keys" | "wallet") ? "page" : undefined}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      </header>
      <div className="tc-body">{children}</div>
    </div>
  );
}

export function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}
