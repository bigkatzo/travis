"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppSplash } from "@/components/app/AppSplash";
import { DeskRail, type DeskRailItem, type DeskRailLink } from "@/components/app/DeskRail";
import { Voyager } from "@/components/voyager/Voyager";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { useDemoStore } from "@/lib/demo-store";

const APP_RAIL_ITEMS: DeskRailItem[] = [
  { id: "explore", label: "Explore", href: "/plan/index.html", icon: "explore" },
  { id: "plan", label: "Plan", href: "/plan/index.html", icon: "plan" },
  { id: "votes", label: "Votes", href: "/plan/index.html", icon: "votes" },
  { id: "tab", label: "Tab", href: "/plan/index.html", icon: "tab" },
  { id: "trips", label: "My Trips", shortLabel: "Trips", href: "/app", icon: "trips" },
];

const APP_RAIL_LINKS: DeskRailLink[] = [
  { id: "settings", label: "Settings", href: "/app/auth", icon: "settings" },
  { id: "help", label: "Help", href: "/plan/index.html", icon: "help" },
  { id: "terms", label: "Terms", href: "/terms", icon: "terms", external: true },
  { id: "privacy", label: "Privacy", href: "/privacy", icon: "privacy", external: true },
];

export default function AppHomePage() {
  const router = useRouter();
  const { ready, currentUser, myTrips, markSplashSeen, store, ensureSeedTrip } =
    useDemoStore();
  const [splashDone, setSplashDone] = useState(false);

  const onSplashDone = useCallback(() => {
    markSplashSeen();
    setSplashDone(true);
  }, [markSplashSeen]);

  useEffect(() => {
    if (!ready) return;
    // Returning users within same session skip long splash if already seen recently
    if (store.splashSeenAt) {
      const age = Date.now() - new Date(store.splashSeenAt).getTime();
      if (age < 1000 * 60 * 30) {
        setSplashDone(true);
      }
    }
  }, [ready, store.splashSeenAt]);

  useEffect(() => {
    if (currentUser) ensureSeedTrip();
  }, [currentUser, ensureSeedTrip]);

  if (!ready) {
    return (
      <div className="travis-shell grid min-h-dvh place-items-center">
        <Voyager size={72} expression="thinking" />
      </div>
    );
  }

  if (!splashDone) {
    return <AppSplash onDone={onSplashDone} />;
  }

  if (!currentUser) {
    return (
      <div className="app-signin-shell relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-5 py-10">
        <div className="landing-noise pointer-events-none absolute inset-0 opacity-35" aria-hidden />
        <div
          className="pointer-events-none absolute -right-16 top-16 h-56 w-56 rounded-full opacity-40 blur-3xl"
          style={{ background: "rgba(25,199,107,0.35)" }}
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -left-12 bottom-24 h-48 w-48 rounded-full opacity-35 blur-3xl"
          style={{ background: "rgba(101,184,245,0.3)" }}
          aria-hidden
        />
        <div className="app-signin-card relative z-10 w-full max-w-md overflow-hidden rounded-[2rem] border border-[var(--glass-border)] bg-[var(--glass)] p-8 shadow-[var(--shadow-float)] backdrop-blur-xl sm:p-10">
          <div className="flex flex-col items-center">
            <Voyager size={104} expression="idle" pose="hover" />
            <p className="mt-3 font-display text-sm font-bold tracking-tight text-[var(--travis-green)]">
              Travis
            </p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--deep-forest)] sm:text-4xl">
              Start trip
            </h1>
            <p className="mt-2 max-w-xs text-center text-[15px] leading-relaxed text-[var(--muted-foreground)]">
              Invite friends, or open a trip you&apos;ve been invited to.
            </p>
            <div className="mt-8 flex w-full flex-col gap-3">
              <GlassButton
                size="lg"
                material="tinted"
                className="w-full bg-[var(--travis-green)] font-bold text-white"
                onClick={() => router.push("/app/auth")}
              >
                Sign in
              </GlassButton>
              <GlassButton asChild size="lg" surface="frosted" className="w-full">
                <Link href="/">Back to Travis</Link>
              </GlassButton>
            </div>
            <p className="mt-7 text-center text-xs text-[var(--muted-foreground)]">
              Demo mode — no email is sent. Supabase auth plugs in later.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const trips = myTrips();

  return (
    <div className="travis-shell desk-rail-shell px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
      <DeskRail items={APP_RAIL_ITEMS} activeId="trips" links={APP_RAIL_LINKS} />
      <header className="mb-6 flex items-center justify-between lg:mb-10">
        <div className="flex items-center gap-2 lg:hidden">
          <Voyager size={40} expression="idle" />
          <div>
            <p className="font-display text-lg font-bold leading-tight text-[var(--travis-green)]">
              Travis
            </p>
            <p className="text-xs text-[var(--muted-foreground)]">
              Hey, {currentUser.displayName}
            </p>
          </div>
        </div>
        <div className="hidden min-w-0 flex-1 lg:block">
          <p className="text-sm text-[var(--muted-foreground)]">
            Hey, {currentUser.displayName}
          </p>
        </div>
        <GlassButton size="sm" surface="frosted" onClick={() => router.push("/app/auth")}>
          Account
        </GlassButton>
      </header>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(280px,360px)] lg:items-start lg:gap-10">
        <div>
          <h2 className="mb-3 font-display text-xl font-bold lg:mb-5 lg:text-2xl">Your trips</h2>
          {trips.length === 0 ? (
            <GlassCard className="p-6 text-center lg:p-10" surface="frosted">
              <Voyager size={64} expression="waiting" className="mx-auto" />
              <p className="mt-3 font-semibold">No trips yet</p>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                Tell Travis where you&apos;re going — he&apos;ll put it together.
              </p>
            </GlassCard>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:gap-5">
              {trips.map((t) => (
                <div key={t.id} className="flex flex-col gap-2">
                  <a href="/plan/index.html">
                    <GlassCard className="p-4 transition hover:scale-[1.01] lg:p-5" surface="frosted">
                      <div className="flex items-center gap-3">
                        <div
                          className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl lg:h-16 lg:w-16"
                          style={{
                            background:
                              "linear-gradient(145deg, #19C76B 0%, #073B30 100%)",
                          }}
                        >
                          <Voyager size={36} expression="idle" color="#FFDA55" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display font-bold lg:text-lg">{t.name}</p>
                          <p className="text-sm text-[var(--muted-foreground)]">
                            {t.destination} · open planner
                          </p>
                        </div>
                      </div>
                    </GlassCard>
                  </a>
                  <Link
                    href={`/app/trips/${t.id}`}
                    className="px-1 text-xs font-semibold text-[var(--muted-foreground)] underline-offset-2 hover:underline"
                  >
                    Tab, crew &amp; assistant →
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col gap-3 lg:sticky lg:top-8 lg:mt-0 lg:rounded-[1.75rem] lg:border lg:border-[var(--border)] lg:bg-[var(--card)] lg:p-6">
          <p className="hidden font-display text-lg font-bold lg:block">Start</p>
          <GlassButton
            asChild
            size="lg"
            className="w-full font-bold"
            material="tinted"
          >
            {/* Static public/ HTML — plain <a>, not next/link (avoids RSC prefetch). */}
            <a
              href="/plan/index.html"
              className="bg-[var(--travis-green)] text-white"
            >
              Open trip planner
            </a>
          </GlassButton>
          <GlassButton asChild size="lg" surface="frosted" className="w-full">
            <Link href="/app/create">Start a new trip</Link>
          </GlassButton>
        </div>
      </div>
    </div>
  );
}
