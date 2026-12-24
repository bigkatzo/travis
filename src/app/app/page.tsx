"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppSplash } from "@/components/app/AppSplash";
import { Voyager } from "@/components/voyager/Voyager";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { useDemoStore } from "@/lib/demo-store";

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
      <div className="travis-shell flex min-h-dvh flex-col items-center justify-center px-5 py-10">
        <Voyager size={88} expression="idle" pose="hover" />
        <h1 className="mt-4 font-display text-3xl font-bold text-[var(--deep-forest)]">
          Start trip
        </h1>
        <p className="mt-2 max-w-sm text-center text-[var(--muted-foreground)]">
          Invite friends, or open a trip you&apos;ve been invited to.
        </p>
        <div className="mt-8 flex w-full max-w-sm flex-col gap-3">
          <GlassButton
            size="lg"
            className="w-full font-bold"
            onClick={() => router.push("/app/auth")}
          >
            Sign in
          </GlassButton>
          <GlassButton
            asChild
            size="lg"
            surface="frosted"
            className="w-full"
          >
            <Link href="/">Back to Travis</Link>
          </GlassButton>
        </div>
        <p className="mt-6 text-center text-xs text-[var(--muted-foreground)]">
          Demo mode — no email is sent. Supabase auth plugs in later.
        </p>
      </div>
    );
  }

  const trips = myTrips();

  return (
    <div className="travis-shell px-4 pb-24 pt-6 sm:px-6">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Voyager size={40} expression="idle" />
          <div>
            <p className="font-display text-lg font-bold leading-tight">Travis</p>
            <p className="text-xs text-[var(--muted-foreground)]">
              Hey, {currentUser.displayName}
            </p>
          </div>
        </div>
        <GlassButton size="sm" surface="frosted" onClick={() => router.push("/app/auth")}>
          Account
        </GlassButton>
      </header>

      <div className="mb-6 flex flex-col gap-3">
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

      <h2 className="mb-3 font-display text-xl font-bold">Your trips</h2>
      {trips.length === 0 ? (
        <GlassCard className="p-6 text-center" surface="frosted">
          <Voyager size={64} expression="waiting" className="mx-auto" />
          <p className="mt-3 font-semibold">No trips yet</p>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Tell Travis where you&apos;re going — he&apos;ll put it together.
          </p>
        </GlassCard>
      ) : (
        <div className="flex flex-col gap-3">
          {trips.map((t) => (
            <div key={t.id} className="flex flex-col gap-2">
              <a href="/plan/index.html">
                <GlassCard className="p-4 transition hover:scale-[1.01]" surface="frosted">
                  <div className="flex items-center gap-3">
                    <div
                      className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl"
                      style={{
                        background:
                          "linear-gradient(145deg, #19C76B 0%, #073B30 100%)",
                      }}
                    >
                      <Voyager size={36} expression="idle" color="#FFDA55" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display font-bold">{t.name}</p>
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

      <p className="mt-8 text-center text-xs text-[var(--muted-foreground)]">
        Everyone on the same wavelength.
      </p>
    </div>
  );
}
