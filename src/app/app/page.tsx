"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AppSplash, TravisBrandSplash } from "@/components/app/AppSplash";
import { DeskRail, type DeskRailItem, type DeskRailLink } from "@/components/app/DeskRail";
import { Voyager } from "@/components/voyager/Voyager";
import { GlassButton } from "@/components/liquid-glass";
import { useDemoStore } from "@/lib/demo-store";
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

const INSPIRATION = [
  { city: "Madrid", vibe: "Wedding weekend", tone: "linear-gradient(145deg, #19C76B 0%, #073B30 100%)" },
  { city: "Lisbon", vibe: "Sun & seafood", tone: "linear-gradient(145deg, #65B8F5 0%, #1a3a5c 100%)" },
  { city: "Tokyo", vibe: "Neon nights", tone: "linear-gradient(145deg, #A58BF6 0%, #2a1a4a 100%)" },
  { city: "Reykjavík", vibe: "Aurora escape", tone: "linear-gradient(145deg, #FF9B62 0%, #3a2210 100%)" },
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
  return (
    <article className="group flex flex-col overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)] transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-float)]">
      <a href="/plan/index.html" className="block">
        <div
          className="relative aspect-[16/10] overflow-hidden"
          style={{
            background: "linear-gradient(145deg, #19C76B 0%, #0a4a38 45%, #073B30 100%)",
          }}
        >
          {trip.coverImageUrl && !trip.coverImageUrl.includes("og-image") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={trip.coverImageUrl}
              alt=""
              className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="grid h-full place-items-center">
              <Voyager size={72} expression="idle" color="#FFDA55" />
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/50 to-transparent" />
          <p className="absolute bottom-3 left-4 right-4 truncate font-display text-lg font-bold text-white drop-shadow">
            {trip.destination.split(",")[0]}
          </p>
        </div>
      </a>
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
          <Link
            href={`/app/trips/${trip.id}`}
            className="text-xs font-bold text-[var(--muted-foreground)] underline-offset-2 hover:text-[var(--foreground)] hover:underline"
          >
            Open trip
          </Link>
        </div>
      </div>
    </article>
  );
}

function AppHomePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { ready, currentUser, myTrips, markSplashSeen, store, ensureSeedTrip, getMembers, getInviteByToken } =
    useDemoStore();
  const [splashDone, setSplashDone] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState("");

  const onSplashDone = useCallback(() => {
    markSplashSeen();
    setSplashDone(true);
  }, [markSplashSeen]);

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
      setJoinError("Enter an invite code");
      return;
    }
    const token = raw.includes("/") ? raw.split("/").filter(Boolean).pop() || raw : raw;
    const found = getInviteByToken(token);
    if (!found) {
      setJoinError("Code not found");
      return;
    }
    setJoinOpen(false);
    router.push(`/invite/${encodeURIComponent(token)}`);
  }

  if (!ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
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
              Start trip
            </h1>
            <p className="mt-2 max-w-xs text-center text-[15px] leading-relaxed text-[var(--muted-foreground)]">
              Invite friends, or open a trip you&apos;ve been invited to.
            </p>
            <div className="mt-8 flex w-full flex-col gap-3">
              <button
                type="button"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-white shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
                onClick={() => router.push("/app/auth")}
              >
                Sign in
              </button>
              <GlassButton asChild size="lg" surface="frosted" className="w-full rounded-2xl">
                <Link href="/">Back to Travis</Link>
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
                placeholder="Invite code"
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
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl bg-[#19C76B] text-sm font-bold text-white"
                  onClick={submitJoinCode}
                >
                  Join
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Mobile header */}
        <header className="mb-6 flex items-center justify-between lg:hidden">
          <div className="flex items-center gap-2">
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
          <GlassButton size="sm" surface="frosted" onClick={() => router.push("/app/auth")}>
            Account
          </GlassButton>
        </header>

        {/* Desktop header — full content width */}
        <header className="mb-8 hidden items-end justify-between gap-6 lg:flex">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--muted-foreground)]">
              Hey, {currentUser.displayName}
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight xl:text-4xl">
              Your trips
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              className="inline-flex h-11 items-center justify-center rounded-full bg-[#19C76B] px-5 text-sm font-bold text-white shadow-[0_8px_20px_rgba(25,199,107,0.25)] transition hover:brightness-105 active:scale-[0.985]"
              onClick={() => router.push("/app/create")}
            >
              + New trip
            </button>
            <button
              type="button"
              className="inline-flex h-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
              onClick={() => router.push("/app/auth")}
            >
              Account
            </button>
          </div>
        </header>

        {trips.length === 0 ? (
          <section className="mx-auto flex max-w-4xl flex-col items-center py-6 text-center lg:py-16">
            <Voyager size={96} expression="waiting" pose="hover" />
            <h2 className="mt-5 font-display text-2xl font-bold tracking-tight lg:text-3xl">
              No trips yet
            </h2>
            <p className="mt-2 max-w-md text-[15px] leading-relaxed text-[var(--muted-foreground)]">
              Start something together — or open the Madrid demo and see how Travis plans.
            </p>
            <div className="mt-8 flex w-full max-w-md flex-col gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                className="inline-flex h-12 flex-1 items-center justify-center rounded-2xl bg-[#19C76B] px-5 text-[15px] font-bold text-white shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105"
                onClick={() => router.push("/app/create")}
              >
                Start a new trip
              </button>
              <a
                href="/plan/index.html"
                className="inline-flex h-12 flex-1 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)] px-5 text-[15px] font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
              >
                Open Madrid demo
              </a>
            </div>
            <div className="mt-12 grid w-full grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
              {INSPIRATION.map((spot) => (
                <button
                  key={spot.city}
                  type="button"
                  onClick={() => router.push("/app/create")}
                  className="group overflow-hidden rounded-2xl text-left transition hover:-translate-y-0.5"
                >
                  <div
                    className="aspect-[4/5] rounded-2xl p-4"
                    style={{ background: spot.tone }}
                  >
                    <p className="font-display text-lg font-bold text-white">{spot.city}</p>
                    <p className="mt-1 text-xs font-medium text-white/75">{spot.vibe}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : (
          <>
            <h2 className="mb-4 font-display text-xl font-bold lg:hidden">Your trips</h2>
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
                <Link href="/app/create" className="bg-[var(--travis-green)] text-white">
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
