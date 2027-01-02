"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AppSplash, TravisBrandSplash } from "@/components/app/AppSplash";
import { JoinWithCode } from "@/components/app/JoinWithCode";
import { Travis } from "@/components/travis/Travis";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { useDemoStore } from "@/lib/demo-store";
import { resolveTripCover } from "@/lib/trip-covers";
import { tripWorkspacePath } from "@/lib/trip-project";
import type { Trip } from "@/lib/types";
import { useSession } from "@/lib/auth-client";
import {
  chatDraftHref,
  deleteChatDraft,
  listChatDrafts,
  newTripHref,
  type ChatDraft,
} from "@/lib/create-trip/chat-drafts";

type HubMember = {
  id: string;
  displayName: string;
  color: string;
  photoUrl?: string;
};

type HubTrip = {
  trip: Trip;
  members: HubMember[];
  source: "postgres" | "local";
};

type ApiTrip = {
  id: string;
  slug: string;
  shareCode: string;
  title: string;
  name: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  currency: string;
  status: string;
  coverImageUrl?: string | null;
  createdAt: string;
  members?: Array<{
    id: string;
    displayName: string;
    role: string;
    avatarUrl: string | null;
    color: string;
  }>;
};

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
  onArchive,
  demo = false,
  draft = false,
  href,
}: {
  draft?: boolean;
  trip: Trip;
  members: HubMember[];
  onArchive?: (shareCode: string) => void;
  /** Built-in Madrid demo entry. */
  demo?: boolean;
  href?: string;
}) {
  const coverSrc = resolveTripCover({
    coverImageUrl: trip.coverImageUrl,
    destination: trip.destination,
  });
  return (
    <div className="group relative flex flex-col overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)] transition-[transform,background-color,box-shadow] active:scale-[0.99] [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:bg-[color-mix(in_srgb,var(--muted)_22%,var(--card))] [@media(hover:hover)]:hover:shadow-[var(--shadow-float)]">
      <a href={href || tripWorkspacePath(trip)} className="flex flex-1 flex-col">
        <div className="relative aspect-[16/10] overflow-hidden bg-[var(--muted)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={coverSrc}
            alt=""
            width={640}
            height={400}
            className="h-full w-full object-cover transition-transform duration-500 [@media(hover:hover)]:group-hover:scale-[1.03]"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/65 via-black/25 to-transparent" />
          {demo ? (
            <span className="absolute left-3 top-3 rounded-full bg-[#FFDA55] px-2.5 py-1 text-[12px] font-bold uppercase tracking-wide text-[#171921] shadow-[0_2px_8px_rgba(0,0,0,0.25)]">
              Demo
            </span>
          ) : null}
          {draft ? (
            <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[12px] font-bold uppercase tracking-wide text-[#171921] shadow-[0_2px_8px_rgba(0,0,0,0.25)]">
              Draft
            </span>
          ) : null}
          <p className="absolute bottom-3 left-4 right-4 truncate font-display text-lg font-bold text-white drop-shadow">
            {(trip.destination || trip.name).split(",")[0]}
          </p>
        </div>
        <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
          <div className="min-w-0">
            <h3 className="truncate font-display text-lg font-bold tracking-tight">{trip.name}</h3>
            <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
              {formatTripRange(trip.startDate, trip.endDate)}
              {trip.currency ? ` · ${trip.currency}` : ""}
            </p>
          </div>
          <div className="mt-auto flex items-center justify-between gap-3">
            {draft ? (
              <span className="text-sm font-semibold text-[#19C76B]">Continue chat</span>
            ) : null}
            <div className={draft ? "hidden" : "flex -space-x-2"}>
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
      </a>
      {onArchive ? (
        <button
          type="button"
          className="absolute right-3 top-3 rounded-full border border-white/25 bg-black/45 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur transition hover:bg-black/65"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onArchive(trip.shareCode);
          }}
        >
          {draft ? "Delete" : "Archive"}
        </button>
      ) : null}
    </div>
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

function apiTripToHub(row: ApiTrip): HubTrip {
  const trip: Trip = {
    id: row.id,
    shareCode: row.shareCode || row.slug,
    ownerId: "",
    name: row.name || row.title,
    destination: row.destination || row.title,
    startDate: row.startDate || undefined,
    endDate: row.endDate || undefined,
    groupSize: Math.max(1, row.members?.length || 1),
    currency: row.currency || "USD",
    status: "planning",
    coverImageUrl: row.coverImageUrl || undefined,
    invitePinEnabled: false,
    createdAt: row.createdAt,
  };
  return {
    trip,
    members: (row.members || []).map((m) => ({
      id: m.id,
      displayName: m.displayName,
      color: m.color,
      photoUrl: m.avatarUrl || undefined,
    })),
    source: "postgres",
  };
}


const MADRID_DEMO_CARD: Trip = {
  id: "madrid-demo",
  shareCode: "madrid-demo",
  ownerId: "demo",
  name: "Rafa & Maia · Madrid",
  destination: "Madrid",
  startDate: "2027-05-26",
  endDate: "2027-05-31",
  groupSize: 7,
  currency: "EUR",
  status: "planning",
  coverImageUrl: "/plan/splash/madrid-group.jpg",
  invitePinEnabled: false,
  createdAt: "2026-12-01T00:00:00.000Z",
};

const MADRID_DEMO_MEMBERS: HubMember[] = [
  { id: "Arik", displayName: "Arik", color: "#FF385C", photoUrl: "/plan/avatars/arik.jpg" },
  { id: "Batya", displayName: "Batya", color: "#008A05", photoUrl: "/plan/avatars/batya.jpg" },
  { id: "Adina", displayName: "Adina", color: "#0070F3", photoUrl: "/plan/avatars/adina.jpg" },
  { id: "EG", displayName: "Eitan & Gabi", color: "#7928CA", photoUrl: "/plan/avatars/eitan-gabi.jpg" },
  { id: "NS", displayName: "Noy & Sebas", color: "#D97706", photoUrl: "/plan/avatars/noy-sebas.jpg" },
];

function MadridDemoCard() {
  return (
    <TripCard trip={MADRID_DEMO_CARD} members={MADRID_DEMO_MEMBERS} demo href="/demo/madrid" />
  );
}

function chatDraftToTrip(d: ChatDraft): Trip {
  const p = d.profile;
  const dest = d.brief?.destination || p.destination || p.destinations?.[0] || "";
  const first = d.messages.find((m) => m.role === "user")?.content || "Untitled trip";
  return {
    id: d.id,
    shareCode: d.id,
    ownerId: "",
    name: d.brief?.title || dest || first,
    destination: dest || "New trip",
    startDate: d.brief?.startDate || p.dates?.start || undefined,
    endDate: d.brief?.endDate || p.dates?.end || undefined,
    groupSize: 1,
    currency: d.brief?.currency || p.budget?.currency || "",
    status: "planning",
    invitePinEnabled: false,
    createdAt: new Date(d.savedAt).toISOString(),
  };
}

function AppHomePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const {
    ready,
    currentUser,
    myTrips,
    markSplashSeen,
    store,
    getMembers,
    reloadFromStorage,
  } = useDemoStore();
  const [splashDone, setSplashDone] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [apiTrips, setApiTrips] = useState<HubTrip[]>([]);
  const [postgresTrips, setPostgresTrips] = useState(false);
  const [apiLoading, setApiLoading] = useState(true);

  const signedIn = Boolean(session?.user || currentUser);
  const userId = session?.user?.id || null;
  const [drafts, setDrafts] = useState<ChatDraft[]>([]);
  useEffect(() => {
    const sync = () => setDrafts(listChatDrafts(userId));
    sync();
    window.addEventListener("pageshow", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("storage", sync);
    };
  }, [userId]);
  const draftCards = drafts.map((d) => (
    <TripCard
      key={`draft:${d.id}`}
      trip={chatDraftToTrip(d)}
      members={[]}
      draft
      href={chatDraftHref(d.id)}
      onArchive={(id) => {
        if (!userId || !window.confirm("Delete this draft?")) return;
        deleteChatDraft(userId, id);
        setDrafts(listChatDrafts(userId));
      }}
    />
  ));

  const loadApiTrips = useCallback(async () => {
    setApiLoading(true);
    try {
      const res = await fetch("/api/trips", { cache: "no-store" });
      const json = (await res.json()) as {
        ok?: boolean;
        trips?: ApiTrip[];
      };
      if (res.ok && json.ok && Array.isArray(json.trips)) {
        setApiTrips(json.trips.map(apiTripToHub));
        setPostgresTrips(true);
      } else {
        setApiTrips([]);
      }
    } catch {
      setApiTrips([]);
    } finally {
      setApiLoading(false);
    }
  }, []);

  const onSplashDone = useCallback(() => {
    markSplashSeen();
    setSplashDone(true);
  }, [markSplashSeen]);

  const onPullRefresh = useCallback(async () => {
    reloadFromStorage();
    await loadApiTrips();
    await new Promise((r) => setTimeout(r, 420));
  }, [reloadFromStorage, loadApiTrips]);

  const archiveTrip = useCallback(
    async (shareCode: string) => {
      if (!shareCode) return;
      if (!window.confirm("Archive this trip?")) return;
      try {
        const res = await fetch(`/api/trips/${encodeURIComponent(shareCode)}`, {
          method: "DELETE",
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean } | null;
        if (res.ok && json?.ok) await loadApiTrips();
      } catch {
        /* ignore */
      }
    },
    [loadApiTrips],
  );

  usePullToRefresh({
    onRefresh: onPullRefresh,
    disabled: !ready || !splashDone || joinOpen,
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

  // No silent Madrid demo seed. Hub shows Postgres trips (and local
  // fallbacks only when the API is unavailable).

  useEffect(() => {
    if (!ready || !splashDone) return;
    void loadApiTrips();
  }, [ready, splashDone, loadApiTrips]);

  useEffect(() => {
    if (!ready || !splashDone) return;
    if (searchParams.get("new") === "1") {
      window.location.replace(newTripHref());
      return;
    }
    if (searchParams.get("join") === "1") {
      setJoinOpen(true);
      router.replace("/app", { scroll: false });
    }
  }, [ready, splashDone, searchParams, router]);

  const hubTrips = useMemo(() => {
    const out: HubTrip[] = [];
    const seenCodes = new Set<string>();

    for (const row of apiTrips) {
      const code = row.trip.shareCode;
      if (!code || seenCodes.has(code)) continue;
      seenCodes.add(code);
      out.push(row);
    }

    // Local demo-store trips for unsigned preview fallbacks only, and only
    // after the account's trips loaded. Never show them while loading (they
    // flashed in and vanished) and never for a signed-in account.
    const localFallback = !postgresTrips && !apiLoading && !session?.user;
    for (const t of localFallback ? myTrips() : []) {
      if (t.shareCode && seenCodes.has(t.shareCode)) continue;
      if (t.shareCode) seenCodes.add(t.shareCode);
      out.push({
        trip: t,
        members: getMembers(t.id).map((m) => ({
          id: m.id,
          displayName: m.displayName,
          color: m.color,
          photoUrl: m.photoUrl,
        })),
        source: "local",
      });
    }

    return out;
  }, [apiTrips, postgresTrips, apiLoading, session?.user, getMembers, myTrips]);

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

  const trips = hubTrips;

  return (
    <div className="travis-shell flex min-h-dvh flex-col pb-8 pt-5 sm:pb-10 sm:pt-6">
      <div className="flex flex-1 flex-col px-4 sm:px-6 lg:px-8 xl:px-10">
        <JoinWithCode hideTrigger open={joinOpen} onOpenChange={setJoinOpen} />

        <header className="mb-6 flex items-center justify-between gap-3 sm:mb-8">
          <Link
            href="/app"
            className="flex min-w-0 items-center gap-2.5 rounded-full outline-offset-4 transition hover:opacity-90"
            aria-label="Travis My Trips"
          >
            <Travis size={40} expression="idle" className="shrink-0" />
            <span className="font-display text-lg font-bold leading-none tracking-tight text-[var(--travis-green)] sm:text-xl">
              Travis
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {trips.length > 0 ? (
              <JoinWithCode
                label="Join"
                className="[&_button]:h-10 [&_button]:px-3.5 [&_button]:text-sm sm:[&_button]:h-11 sm:[&_button]:px-5"
              />
            ) : null}
            <button
              type="button"
              className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-[#19C76B] px-3.5 py-2 text-sm font-bold leading-none text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.25)] transition hover:brightness-105 active:scale-[0.985] sm:min-h-11 sm:px-5 sm:py-2.5"
              onClick={() => window.location.assign(newTripHref())}
            >
              <span className="sm:hidden">+ New</span>
              <span className="hidden sm:inline">+ New trip</span>
            </button>
            <button
              type="button"
              className="inline-flex h-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))] sm:h-11 sm:px-5"
              onClick={() => router.push("/app/auth")}
            >
              {signedIn ? "Settings" : "Sign in"}
            </button>
          </div>
        </header>

        {apiLoading && trips.length === 0 ? (
          <section className="flex-1">
            <div className="mb-4 flex items-center justify-between gap-3 lg:mb-6">
              <h1 className="font-display text-xl font-bold tracking-tight lg:text-3xl xl:text-4xl">
                Trips
              </h1>
              <a
                href="/wallet"
                className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="6" width="18" height="14" rx="3" />
                  <path d="M3 9V6a2 2 0 0 1 2-2h12v2M21 10h-5a3 3 0 0 0 0 6h5" />
                </svg>
                Wallet
              </a>
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
              <TripCardSkeleton />
              <TripCardSkeleton />
            </div>
          </section>
        ) : trips.length === 0 ? (
          <section className="flex-1">
            <div className="mb-4 flex items-center justify-between gap-3 lg:mb-6">
              <h1 className="font-display text-xl font-bold tracking-tight lg:text-3xl xl:text-4xl">
                Trips
              </h1>
              <a
                href="/wallet"
                className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="6" width="18" height="14" rx="3" />
                  <path d="M3 9V6a2 2 0 0 1 2-2h12v2M21 10h-5a3 3 0 0 0 0 6h5" />
                </svg>
                Wallet
              </a>
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
              {draftCards}
              <div className="flex flex-col items-center justify-center rounded-[1.5rem] border border-dashed border-[var(--border)] px-6 py-8 text-center">
                <Travis size={72} expression="waiting" pose="hover" />
                <h2 className="mt-3 font-display text-xl font-bold tracking-tight">Plan your first trip</h2>
                <p className="mt-1.5 max-w-xs text-sm text-[var(--muted-foreground)]">
                  Chat with Travis to shape the vibe, dates, and crew.
                </p>
                <div className="mt-5 flex w-full max-w-xs flex-col gap-2.5">
                  <button
                    type="button"
                    className="inline-flex min-h-12 w-full shrink-0 items-center justify-center rounded-full bg-[#19C76B] px-6 py-3.5 text-[15px] font-bold leading-none text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
                    onClick={() => window.location.assign(newTripHref())}
                  >
                    Chat with Travis
                  </button>
                  <JoinWithCode className="w-full [&_button]:h-12 [&_button]:min-h-12 [&_button]:w-full [&_button]:rounded-full [&_button]:px-6 [&_button]:py-3.5 [&_button]:text-[15px] [&_button]:leading-none" />
                </div>
              </div>
              <MadridDemoCard />
            </div>
          </section>
        ) : (
          <section className="flex-1">
            <div className="mb-4 flex items-center justify-between gap-3 lg:mb-6">
              <h1 className="font-display text-xl font-bold tracking-tight lg:text-3xl xl:text-4xl">
                Trips
              </h1>
              <a
                href="/wallet"
                className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="6" width="18" height="14" rx="3" />
                  <path d="M3 9V6a2 2 0 0 1 2-2h12v2M21 10h-5a3 3 0 0 0 0 6h5" />
                </svg>
                Wallet
              </a>
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
              {draftCards}
              <MadridDemoCard />
              {trips.map((row) => (
                <TripCard
                  key={`${row.source}:${row.trip.id}`}
                  trip={row.trip}
                  members={row.members}
                  onArchive={row.source === "postgres" ? archiveTrip : undefined}
                />
              ))}
            </div>
          </section>
        )}

        <footer className="mt-10 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-center text-xs text-[var(--muted-foreground)] sm:mt-12">
          <a
            href="/demo/madrid"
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
