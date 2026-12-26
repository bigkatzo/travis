"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AppSplash, TravisBrandSplash } from "@/components/app/AppSplash";
import { JoinWithCode } from "@/components/app/JoinWithCode";
import { Voyager } from "@/components/voyager/Voyager";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { useDemoStore } from "@/lib/demo-store";
import { resolveTripCover } from "@/lib/trip-covers";
import type { Trip } from "@/lib/types";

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

  // Skip the redundant Travis / Sign in / Back gate; go straight to auth.
  useEffect(() => {
    if (!ready || !splashDone || currentUser) return;
    const qs = searchParams.toString();
    const nextPath = qs ? `/app?${qs}` : "/app";
    router.replace(`/app/auth?next=${encodeURIComponent(nextPath)}`);
  }, [ready, splashDone, currentUser, searchParams, router]);

  if (!ready) {
    return (
      <div className="travis-shell flex min-h-dvh flex-col pb-8 pt-5 sm:pb-10 sm:pt-6">
        <div className="flex flex-1 flex-col px-4 sm:px-6 lg:px-8 xl:px-10">
          <div className="mb-6 flex h-11 items-center justify-between gap-3 sm:mb-8">
            <div className="flex items-center gap-2.5">
              <span className="h-9 w-9 animate-pulse rounded-full bg-[var(--muted)] sm:h-10 sm:w-10" />
              <span className="h-5 w-16 animate-pulse rounded bg-[var(--muted)]" />
            </div>
            <div className="flex items-center gap-2">
              <span className="h-11 w-28 animate-pulse rounded-full bg-[var(--muted)]" />
              <span className="h-11 w-24 animate-pulse rounded-full bg-[var(--muted)]" />
            </div>
          </div>
          <h1 className="mb-4 font-display text-xl font-bold lg:mb-6 lg:text-3xl">Trips</h1>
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
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  const trips = myTrips();

  return (
    <div className="travis-shell flex min-h-dvh flex-col pb-8 pt-5 sm:pb-10 sm:pt-6">
      <div className="flex flex-1 flex-col px-4 sm:px-6 lg:px-8 xl:px-10">
        <JoinWithCode hideTrigger open={joinOpen} onOpenChange={setJoinOpen} />

        <header className="mb-6 flex items-center justify-between gap-3 sm:mb-8">
          <Link
            href="/app"
            className="flex min-w-0 items-center gap-2.5 rounded-full outline-offset-4 transition hover:opacity-90"
            aria-label="Travis — My Trips"
          >
            <Voyager size={40} expression="idle" className="shrink-0" />
            <span className="font-display text-lg font-bold leading-none tracking-tight text-[var(--travis-green)] sm:text-xl">
              Travis
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Empty state already has Join with code under New trip — avoid a duplicate. */}
            {trips.length > 0 ? (
              <JoinWithCode
                label="Join"
                className="[&_button]:h-10 [&_button]:px-3.5 [&_button]:text-sm sm:[&_button]:h-11 sm:[&_button]:px-5"
              />
            ) : null}
            <button
              type="button"
              className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-[#19C76B] px-3.5 py-2 text-sm font-bold leading-none text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.25)] transition hover:brightness-105 active:scale-[0.985] sm:min-h-11 sm:px-5 sm:py-2.5"
              onClick={() => router.push("/app/create")}
            >
              <span className="sm:hidden">+ New</span>
              <span className="hidden sm:inline">+ New trip</span>
            </button>
            <button
              type="button"
              className="inline-flex h-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))] sm:h-11 sm:px-5"
              onClick={() => router.push("/app/auth")}
            >
              Settings
            </button>
          </div>
        </header>

        {trips.length === 0 ? (
          <section className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center py-10 text-center lg:py-16">
            <Voyager size={96} expression="waiting" pose="hover" />
            <h1 className="mt-5 font-display text-2xl font-bold tracking-tight">No trips yet</h1>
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
          <section className="flex-1">
            <h1 className="mb-4 font-display text-xl font-bold tracking-tight lg:mb-6 lg:text-3xl xl:text-4xl">
              Trips
            </h1>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
              {trips.map((t) => (
                <TripCard key={t.id} trip={t} members={getMembers(t.id)} />
              ))}
            </div>
          </section>
        )}

        <footer className="mt-10 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-center text-xs text-[var(--muted-foreground)] sm:mt-12">
          <a
            href="/plan/index.html"
            className="rounded px-1 py-0.5 transition hover:text-[var(--foreground)]"
          >
            Help
          </a>
          <span aria-hidden>·</span>
          <Link href="/terms" className="rounded px-1 py-0.5 transition hover:text-[var(--foreground)]">
            Terms
          </Link>
          <span aria-hidden>·</span>
          <Link href="/privacy" className="rounded px-1 py-0.5 transition hover:text-[var(--foreground)]">
            Privacy
          </Link>
        </footer>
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
