"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AppSplash, TravisBrandSplash } from "@/components/app/AppSplash";
import { DeskRail, type DeskRailItem, type DeskRailLink } from "@/components/app/DeskRail";
import { JoinWithCode } from "@/components/app/JoinWithCode";
import { Voyager } from "@/components/voyager/Voyager";
import { GlassButton } from "@/components/liquid-glass";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { useDemoStore } from "@/lib/demo-store";
import { resolveTripCover } from "@/lib/trip-covers";
import type { Trip } from "@/lib/types";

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

function formatTripRange(startDate?: string, endDate?: string) {
  if (!startDate || !endDate) return "Dates TBD";
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  };
  return `${fmt(startDate)} – ${fmt(endDate)}`;
}

function TripCard({
  trip,
  members,
}: {
  trip: Trip;
  members: Array<{ id: string; displayName: string; color: string; photoUrl?: string }>;
}) {
  const coverSrc = resolveTripCover({
    coverImageUrl: trip.coverImageUrl,
    destination: trip.destination,
  });
  return (
    <Link
      href={`/plan?trip=${encodeURIComponent(
        trip.id === "trip_demo_madrid" || trip.id === "madrid-2027"
          ? "rafa-maia-madrid-2027"
          : trip.id,
      )}`}
      className="group flex flex-col overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)] transition hover:-translate-y-0.5 hover:bg-[color-mix(in_srgb,var(--muted)_22%,var(--card))] hover:shadow-[var(--shadow-float)]"
    >
      <div className="relative aspect-[16/10] overflow-hidden bg-[var(--muted)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={coverSrc}
          alt=""
          className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/65 via-black/25 to-transparent" />
        <p className="absolute bottom-3 left-4 right-4 truncate font-display text-lg font-bold text-white drop-shadow">
          {trip.destination.split(",")[0]}
        </p>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
        <div className="min-w-0">
          <h3 className="truncate font-display text-lg font-bold tracking-tight">{trip.name}</h3>
          <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
            {formatTripRange(trip.startDate, trip.endDate)}
          </p>
        </div>
        <div className="mt-auto flex items-center justify-between gap-3">
          <div className="flex -space-x-2">
            {members.slice(0, 5).map((m) => (
              <span
                key={m.id}
                className="grid h-8 w-8 place-items-center rounded-full border-2 border-[var(--card)] text-[11px] font-bold text-white"
                style={{ background: m.color }}
                title={m.displayName}
              >
                {m.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.photoUrl} alt="" className="h-full w-full rounded-full object-cover" />
                ) : (
                  m.displayName.slice(0, 1)
                )}
              </span>
            ))}
            {members.length > 5 && (
              <span className="grid h-8 w-8 place-items-center rounded-full border-2 border-[var(--card)] bg-[var(--muted)] text-[10px] font-bold text-[var(--foreground)]">
                +{members.length - 5}
              </span>
            )}
          </div>
          <span className="text-lg font-light text-[var(--muted-foreground)]" aria-hidden>
            ›
          </span>
        </div>
      </div>
    </Link>
  );
}

function TripCardSkeleton() {
  return (
    <div
      className="flex flex-col overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)]"
      aria-hidden
    >
      <div className="aspect-[16/10] animate-pulse bg-[var(--muted)]" />
      <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
        <div className="space-y-2">
          <div className="h-5 w-2/3 animate-pulse rounded bg-[var(--muted)]" />
          <div className="h-3.5 w-1/3 animate-pulse rounded bg-[var(--muted)]" />
        </div>
        <div className="mt-auto flex items-center justify-between">
          <div className="flex -space-x-2">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-8 w-8 animate-pulse rounded-full border-2 border-[var(--card)] bg-[var(--muted)]"
              />
            ))}
          </div>
          <span className="h-4 w-3 animate-pulse rounded bg-[var(--muted)]" />
        </div>
      </div>
    </div>
  );
}

function AppHomePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    ready,
    currentUser,
    myTrips,
    markSplashSeen,
    store,
    ensureSeedTrip,
    getMembers,
    reloadFromStorage,
  } = useDemoStore();
  const [splashDone, setSplashDone] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState("");

  const onSplashDone = useCallback(() => {
    markSplashSeen();
    setSplashDone(true);
  }, [markSplashSeen]);

  const onPullRefresh = useCallback(async () => {
    reloadFromStorage();
    // Brief pause so the spinner reads as intentional, not a flash.
    await new Promise((r) => setTimeout(r, 420));
  }, [reloadFromStorage]);

  usePullToRefresh({
    onRefresh: onPullRefresh,
    disabled: !ready || !splashDone || !currentUser || joinOpen,
    topInset: 16,
  });

  useEffect(() => {
    if (!ready) return;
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

  useEffect(() => {
    if (!ready || !splashDone || !currentUser) return;
    if (searchParams.get("new") === "1") {
      router.replace("/app/create");
      return;
    }
    if (searchParams.get("join") === "1") {
      setJoinOpen(true);
      router.replace("/app", { scroll: false });
    }
  }, [ready, splashDone, currentUser, searchParams, router]);

  function submitJoinCode() {
    const raw = joinCode.trim();
    if (!raw) {
      setJoinError("Enter a trip code");
      return;
    }
    // Prefer PR #43 share codes (/t/<hash>); fall back to legacy invite tokens.
    let token = raw.includes("/") ? raw.split("/").filter(Boolean).pop() || raw : raw;
    token = token.replace(/^t\//i, "").trim();
    setJoinOpen(false);
    router.push(`/t/${encodeURIComponent(token)}`);
  }

  if (!ready) {
    return (
      <div className="travis-shell desk-rail-shell pb-24 pt-6 lg:pb-12 lg:pt-8">
        <div className="app-desktop-frame px-4 sm:px-6 lg:px-8 xl:px-10">
          <h1 className="mb-4 font-display text-xl font-bold lg:mb-8 lg:text-3xl">Trips</h1>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
            <TripCardSkeleton />
            <TripCardSkeleton />
            <TripCardSkeleton />
          </div>
        </div>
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
        <div className="app-signin-card relative z-10 w-full max-w-[380px] overflow-hidden rounded-[2rem] border border-[var(--glass-border)] bg-[var(--glass)] p-8 shadow-[var(--shadow-float)] backdrop-blur-xl">
          <div className="flex flex-col items-center">
            <Voyager size={88} expression="idle" pose="hover" />
            <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-[var(--foreground)]">
              Travis
            </h1>
            <div className="mt-8 flex w-full flex-col gap-3">
              <button
                type="button"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
                onClick={() => router.push("/app/auth")}
              >
                Sign in
              </button>
              <GlassButton asChild size="lg" surface="frosted" className="w-full rounded-2xl">
                <Link href="/">Back</Link>
              </GlassButton>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const trips = myTrips();

  return (
    <div className="travis-shell desk-rail-shell pb-24 pt-6 lg:pb-12 lg:pt-8">
      <DeskRail items={APP_RAIL_ITEMS} activeId="trips" links={APP_RAIL_LINKS} />
      <div className="app-desktop-frame px-4 sm:px-6 lg:px-8 xl:px-10">
        {joinOpen && (
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-5"
            role="dialog"
            aria-modal="true"
            aria-label="Join with code"
            onClick={(e) => {
              if (e.target === e.currentTarget) setJoinOpen(false);
            }}
          >
            <div className="w-full max-w-md rounded-t-[1.5rem] border border-[var(--border)] bg-[var(--card)] p-5 shadow-[var(--shadow-float)] sm:rounded-[1.5rem] sm:p-6">
              <h2 className="font-display text-xl font-bold tracking-tight">Join with code</h2>
              <input
                autoFocus
                value={joinCode}
                onChange={(e) => {
                  setJoinCode(e.target.value);
                  setJoinError("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitJoinCode();
                }}
                placeholder="mad-9k4x7p2q or MADR27"
                className="mt-4 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--background)] px-4 text-[15px] outline-none focus:border-[var(--travis-green)]"
              />
              {joinError ? (
                <p className="mt-2 text-sm text-[var(--red,#c13515)]">{joinError}</p>
              ) : null}
              <div className="mt-4 flex gap-3">
                <button
                  type="button"
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl border border-[var(--border)] text-sm font-semibold"
                  onClick={() => setJoinOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl bg-[#19C76B] text-sm font-bold text-[#071A12]"
                  onClick={submitJoinCode}
                >
                  Join
                </button>
              </div>
            </div>
          </div>
        )}
        <header className="mb-6 flex items-center justify-between gap-2 lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <Voyager size={40} expression="idle" />
            <p className="font-display text-lg font-bold leading-tight text-[var(--travis-green)]">
              Travis
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {/* Empty state already has Join with code under New trip — avoid a duplicate. */}
            {trips.length > 0 ? <JoinWithCode compact /> : null}
            <GlassButton size="sm" surface="frosted" onClick={() => router.push("/app/auth")}>
              Settings
            </GlassButton>
          </div>
        </header>

        <header className="mb-8 hidden items-end justify-between gap-6 lg:flex">
          <h1 className="font-display text-3xl font-bold tracking-tight xl:text-4xl">Trips</h1>
          <div className="flex shrink-0 items-center gap-3">
            {trips.length > 0 ? <JoinWithCode /> : null}
            <button
              type="button"
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-[#19C76B] px-5 py-2.5 text-sm font-bold leading-none text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.25)] transition hover:brightness-105 active:scale-[0.985]"
              onClick={() => router.push("/app/create")}
            >
              + New trip
            </button>
            <button
              type="button"
              className="inline-flex h-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
              onClick={() => router.push("/app/auth")}
            >
              Settings
            </button>
          </div>
        </header>

        {trips.length === 0 ? (
          <section className="mx-auto flex max-w-md flex-col items-center py-10 text-center lg:py-20">
            <Voyager size={96} expression="waiting" pose="hover" />
            <h2 className="mt-5 font-display text-2xl font-bold tracking-tight">No trips yet</h2>
            {/*
              Avoid flex-1 in a column: it sets flex-basis:0% and can collapse h-12
              into a flat strip on iOS. Use w-full + min-h-12 + py for a solid 48px pill.
            */}
            <div className="mt-8 flex w-full max-w-sm flex-col gap-3">
              <button
                type="button"
                className="inline-flex min-h-12 w-full shrink-0 items-center justify-center rounded-full bg-[#19C76B] px-6 py-3.5 text-[15px] font-bold leading-none text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
                onClick={() => router.push("/app/create")}
              >
                New trip
              </button>
              <JoinWithCode className="w-full [&_button]:h-12 [&_button]:min-h-12 [&_button]:w-full [&_button]:rounded-full [&_button]:px-6 [&_button]:py-3.5 [&_button]:text-[15px] [&_button]:leading-none" />
            </div>
          </section>
        ) : (
          <>
            <h2 className="mb-4 font-display text-xl font-bold lg:hidden">Trips</h2>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
              {trips.map((t) => (
                <TripCard key={t.id} trip={t} members={getMembers(t.id)} />
              ))}
            </div>
            <div className="mt-8 flex justify-center lg:hidden">
              <GlassButton
                asChild
                size="lg"
                className="w-full max-w-sm font-bold"
                material="tinted"
              >
                <Link href="/app/create" className="bg-[var(--travis-green)] text-[#071A12]">
                  + New trip
                </Link>
              </GlassButton>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function AppHomePageSuspense() {
  return (
    <Suspense fallback={<TravisBrandSplash className="min-h-dvh w-full" />}>
      <AppHomePage />
    </Suspense>
  );
}
