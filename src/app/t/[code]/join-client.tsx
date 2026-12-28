"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { PlanWorkspaceEmbed } from "@/components/app/PlanWorkspaceEmbed";
import { Travis } from "@/components/travis/Travis";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { useDemoStore } from "@/lib/demo-store";
import {
  canonicalizeShareCode,
  displayShareCode,
  MADRID_SHARE_CODE,
} from "@/lib/share-code";
import {
  isMadridShareCode,
  MADRID_CANONICAL_TRIP_ID,
  MADRID_DEMO,
} from "@/lib/trip-project";
import { MADRID_WEDDING_COVER, resolveTripCover } from "@/lib/trip-covers";
import type { Profile, Trip, TripMember } from "@/lib/types";

/**
 * `/t/[code]` invite + workspace entry.
 *
 * Hard navigations are rewritten by middleware to the plan app (URL stays
 * `/t/<code>`). Soft navigations (Next Link / router) land here and embed
 * the plan workspace in place so the address bar never becomes `/plan?trip=`.
 */

function formatTripRange(startDate?: string, endDate?: string) {
  if (!startDate || !endDate) return null;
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

function AvatarStack({
  members,
  borderClass = "border-white/35",
}: {
  members: Array<{ id: string; displayName: string; color: string; photoUrl?: string }>;
  borderClass?: string;
}) {
  const shown = members.slice(0, 5);
  const extra = members.length - shown.length;
  return (
    <div className="flex min-w-0 -space-x-2.5">
      {shown.map((m) => (
        <span
          key={m.id}
          className={`grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border-2 ${borderClass} text-[10px] font-bold text-white shadow-[0_2px_8px_rgba(0,0,0,0.25)]`}
          style={{ background: m.color }}
          title={m.displayName}
        >
          {m.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={m.photoUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            m.displayName.slice(0, 1).toUpperCase()
          )}
        </span>
      ))}
      {extra > 0 && (
        <span
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 ${borderClass} bg-black/45 text-[10px] font-bold text-white`}
        >
          +{extra}
        </span>
      )}
    </div>
  );
}

function CodePill({ code }: { code: string }) {
  return (
    <span
      className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-white/25 bg-white/12 px-2.5 py-1 text-xs font-bold tracking-wider text-white shadow-[0_1px_8px_rgba(0,0,0,0.2)] backdrop-blur-md"
      style={{
        fontFamily:
          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace",
      }}
    >
      {displayShareCode(code)}
    </span>
  );
}

function madridFallbackTrip(): Trip {
  return {
    id: MADRID_DEMO.appTripId,
    shareCode: MADRID_SHARE_CODE,
    ownerId: "demo",
    name: MADRID_DEMO.name,
    destination: MADRID_DEMO.destination,
    startDate: MADRID_DEMO.startDate,
    endDate: MADRID_DEMO.endDate,
    groupSize: 7,
    currency: "EUR",
    status: "planning",
    coverImageUrl: MADRID_WEDDING_COVER,
    invitePinEnabled: false,
    createdAt: new Date().toISOString(),
  };
}

const MADRID_AVATARS = [
  { id: "Arik", displayName: "Arik", color: "#FF385C", photoUrl: "/plan/avatars/arik.jpg" },
  { id: "Batya", displayName: "Batya", color: "#008A05", photoUrl: "/plan/avatars/batya.jpg" },
  { id: "Adina", displayName: "Adina", color: "#0070F3", photoUrl: "/plan/avatars/adina.jpg" },
  { id: "EG", displayName: "Eitan & Gabi", color: "#7928CA", photoUrl: "/plan/avatars/eitan-gabi.jpg" },
  { id: "NS", displayName: "Noy & Sebas", color: "#D97706", photoUrl: "/plan/avatars/noy-sebas.jpg" },
];

const MADRID_PLAN_PROFILES: Array<{ id: string; label: string }> = [
  { id: "Arik", label: "Arik" },
  { id: "Batya", label: "Batya" },
  { id: "Adina", label: "Adina" },
  { id: "Eitan & Gabi", label: "Eitan & Gabi" },
  { id: "Noy & Sebas", label: "Noy & Sebas" },
];

function normalizeName(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function resolveAutoJoinSeat(
  seats: TripMember[],
  user: Profile,
): { memberId: string | "new"; displayName: string } {
  const name = user.displayName.trim() || "Traveler";
  const key = normalizeName(name);
  const byUser = seats.find((m) => m.userId === user.id);
  if (byUser) return { memberId: byUser.id, displayName: name };

  const byName = seats.find(
    (m) =>
      !m.userId &&
      normalizeName(m.displayName) === key &&
      !/^P\d+$/i.test(m.displayName),
  );
  if (byName) return { memberId: byName.id, displayName: byName.displayName || name };

  return { memberId: "new", displayName: name };
}

function matchPlanProfileId(displayName: string): string | null {
  const key = normalizeName(displayName);
  const hit = MADRID_PLAN_PROFILES.find((p) => normalizeName(p.label) === key);
  return hit?.id ?? null;
}

function workspaceTripId(trip: Trip, madrid: boolean) {
  return madrid ? MADRID_CANONICAL_TRIP_ID : trip.id;
}

function preparePlanProfile(opts?: {
  profileId?: string | null;
  showPicker?: boolean;
}) {
  try {
    if (opts?.showPicker || !opts?.profileId) {
      localStorage.removeItem("travis_profile");
    }
    if (opts?.profileId) {
      localStorage.setItem("travis_profile", opts.profileId);
    }
  } catch {
    /* ignore */
  }
}

function travelerCountLabel(count: number) {
  if (count <= 0) return null;
  return count === 1 ? "1 traveler" : `${count} travelers`;
}

function JoinArrivalScreen({
  trip,
  code,
  members,
  onJoin,
  askName = false,
  busy = false,
  error = null,
}: {
  trip: Trip;
  code: string;
  members: Array<{ id: string; displayName: string; color: string; photoUrl?: string }>;
  onJoin: (displayName?: string) => void;
  askName?: boolean;
  busy?: boolean;
  error?: string | null;
}) {
  const reduce = useReducedMotion();
  const [displayName, setDisplayName] = useState("");
  const coverSrc = resolveTripCover({
    coverImageUrl: trip.coverImageUrl,
    destination: trip.destination,
  });
  const range = formatTripRange(trip.startDate, trip.endDate);
  const travelers = travelerCountLabel(members.length || trip.groupSize || 0);
  const authNext = `/app/auth?next=${encodeURIComponent(`/t/${code}`)}`;

  return (
    <div className="relative isolate min-h-dvh overflow-hidden text-white">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={coverSrc} alt="" className="absolute inset-0 h-full w-full object-cover" />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(7,12,18,0.35) 0%, rgba(7,12,18,0.55) 40%, rgba(7,12,18,0.88) 100%)",
        }}
        aria-hidden
      />
      <div className="relative z-10 flex min-h-dvh flex-col px-5 pb-10 pt-8">
        <div className="flex items-center justify-between gap-3">
          <Travis size={36} expression="celebrating" pose="hover" color="#19C76B" />
          <CodePill code={trip.shareCode || code} />
        </div>
        <motion.div
          className="mt-auto max-w-lg"
          initial={reduce ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
        >
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/65">
            You&apos;re invited
          </p>
          <h1 className="mt-2 font-display text-[2rem] font-extrabold leading-[1.1] tracking-tight sm:text-[2.35rem]">
            {trip.name}
          </h1>
          <p className="mt-2 text-[15px] text-white/80">
            {[trip.destination, range, travelers].filter(Boolean).join(" · ")}
          </p>
          {members.length > 0 && (
            <div className="mt-5">
              <AvatarStack members={members} />
            </div>
          )}
          {askName ? (
            <form
              className="mt-6 w-full max-w-sm"
              onSubmit={(e) => {
                e.preventDefault();
                onJoin(displayName);
              }}
            >
              <label className="block text-xs font-bold uppercase tracking-[0.14em] text-white/65">
                Your name
              </label>
              <input
                className="mt-2 h-12 w-full rounded-2xl border border-white/20 bg-black/25 px-3.5 text-[15px] font-semibold text-white outline-none placeholder:text-white/40 focus:border-[#19C76B]"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="How friends see you"
                autoComplete="nickname"
                maxLength={48}
                disabled={busy}
                required
              />
              {error ? (
                <p className="mt-2 text-sm text-[#FFB4A8]">{error}</p>
              ) : null}
              <GlassButton
                className="mt-3 h-12 w-full text-[15px] font-bold"
                type="submit"
                disabled={busy || !displayName.trim()}
              >
                {busy ? "Joining…" : "Join trip"}
              </GlassButton>
            </form>
          ) : (
            <GlassButton
              className="mt-6 h-12 w-full max-w-sm text-[15px] font-bold"
              onClick={() => onJoin()}
            >
              Join trip
            </GlassButton>
          )}
          <p className="mt-4 text-sm text-white/70">
            No sign-in needed. Vote and split right away.
          </p>
          <div className="mt-3">
            <Link
              href={authNext}
              className="text-sm font-semibold text-white/85 underline-offset-2 hover:underline"
            >
              Or sign in to save your seat
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

type InitialTrip = {
  id: string;
  slug: string;
  shareCode: string;
  title: string;
  name: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  currency: string;
  coverImageUrl: string | null;
  members: Array<{
    id: string;
    displayName: string;
    role: string;
    avatarUrl: string | null;
    color: string;
  }>;
};

type InitialViewer = {
  memberId: string;
  displayName: string;
  role: string;
} | null;

function postgresTripAsTrip(row: InitialTrip): Trip {
  return {
    id: row.id,
    shareCode: row.shareCode || row.slug,
    ownerId: "postgres",
    name: row.name || row.title,
    destination: row.destination || "",
    startDate: row.startDate || undefined,
    endDate: row.endDate || undefined,
    groupSize: Math.max(1, row.members.length),
    currency: row.currency || "USD",
    status: "planning",
    coverImageUrl: row.coverImageUrl || undefined,
    invitePinEnabled: false,
    createdAt: new Date().toISOString(),
  };
}

export default function JoinByCodePage({
  code: rawCode,
  initialTab,
  initialTrip = null,
  initialViewer = null,
}: {
  code: string;
  /** Path section from `/t/<code>/<section>` soft-nav fallback. */
  initialTab?: string | null;
  /** Server-resolved Postgres trip (never used for Madrid). */
  initialTrip?: InitialTrip | null;
  initialViewer?: InitialViewer;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab = initialTab || searchParams.get("tab");
  const {
    ready,
    currentUser,
    getTripByShareCode,
    getMembers,
    joinTripByShareCode,
    ensureSeedTrip,
  } = useDemoStore();

  const code = canonicalizeShareCode(rawCode);
  const madrid = isMadridShareCode(code);
  const liveTrip = Boolean(initialTrip);
  const autoJoinRan = useRef(false);
  const liveEntered = useRef(false);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  function enterWorkspace(
    trip: Trip,
    isMadrid: boolean,
    opts?: { profileId?: string | null; showPicker?: boolean },
  ) {
    preparePlanProfile(opts);
    setWorkspaceId(workspaceTripId(trip, isMadrid));
  }

  useEffect(() => {
    if (code && rawCode && canonicalizeShareCode(rawCode) === code) {
      const pathCode = String(rawCode).trim();
      if (pathCode !== code) router.replace(`/t/${code}`);
    }
  }, [code, rawCode, router]);

  useEffect(() => {
    if (!ready || !madrid || !currentUser) return;
    ensureSeedTrip();
  }, [ready, madrid, currentUser, ensureSeedTrip]);

  // Already a member of a Postgres trip: skip the join prompt.
  useEffect(() => {
    if (!liveTrip || !initialTrip || liveEntered.current) return;
    if (!initialViewer?.memberId) return;
    liveEntered.current = true;
    preparePlanProfile({ profileId: initialViewer.memberId, showPicker: false });
    setWorkspaceId(initialTrip.id);
  }, [liveTrip, initialTrip, initialViewer]);

  const trip = useMemo(() => {
    if (initialTrip) return postgresTripAsTrip(initialTrip);
    if (!ready || !code) return undefined;
    const found = getTripByShareCode(code);
    if (found) return found;
    if (madrid) return madridFallbackTrip();
    return undefined;
  }, [ready, code, getTripByShareCode, madrid, initialTrip]);

  const members = useMemo(() => {
    if (initialTrip) {
      return initialTrip.members.map((m) => ({
        id: m.id,
        displayName: m.displayName,
        color: m.color,
        photoUrl: m.avatarUrl || undefined,
      }));
    }
    if (!trip) return [];
    if (trip.id === MADRID_DEMO.appTripId) {
      const local = getMembers(trip.id);
      if (local.length) return local;
      if (madrid) return MADRID_AVATARS as unknown as TripMember[];
    }
    return getMembers(trip.id);
  }, [trip, getMembers, madrid, initialTrip]);

  useEffect(() => {
    if (liveTrip) return;
    if (!ready || !trip || !currentUser || !code || autoJoinRan.current) return;
    autoJoinRan.current = true;

    try {
      if (madrid) ensureSeedTrip();
      const seats = getMembers(trip.id);
      const joined = seats.some((m) => m.userId === currentUser.id);
      if (!joined) {
        const { memberId, displayName } = resolveAutoJoinSeat(seats, currentUser);
        joinTripByShareCode(code, memberId, displayName);
      }
      const profileId = madrid ? matchPlanProfileId(currentUser.displayName) : null;
      enterWorkspace(trip, madrid, {
        profileId,
        showPicker: !profileId,
      });
    } catch {
      autoJoinRan.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per signed-in landing
  }, [ready, trip, currentUser, code, madrid, liveTrip]);

  async function joinLiveTrip(displayName?: string) {
    if (!trip || !code) return;
    const name = (displayName || currentUser?.displayName || "").trim();
    if (!name) {
      setJoinError("Enter your name to join.");
      return;
    }
    setJoinBusy(true);
    setJoinError(null);
    try {
      const res = await fetch(`/api/trips/${encodeURIComponent(code)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: name }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        member?: { id?: string; displayName?: string };
        trip?: { id?: string };
      } | null;
      if (!res.ok || !json?.ok) {
        setJoinError(json?.error || "Could not join this trip.");
        return;
      }
      const memberId = json.member?.id || null;
      preparePlanProfile({
        profileId: memberId,
        showPicker: !memberId,
      });
      setWorkspaceId(json.trip?.id || trip.id);
    } catch {
      setJoinError("Could not join this trip.");
    } finally {
      setJoinBusy(false);
    }
  }

  if (workspaceId) {
    return <PlanWorkspaceEmbed tripId={workspaceId} tab={tab} />;
  }

  if (liveTrip && initialTrip && trip) {
    if (initialViewer?.memberId) {
      return <TravisBrandSplash className="min-h-dvh w-full" />;
    }
    return (
      <JoinArrivalScreen
        trip={trip}
        code={code}
        members={members}
        askName
        busy={joinBusy}
        error={joinError}
        onJoin={(name) => void joinLiveTrip(name)}
      />
    );
  }

  if (!ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  if (!code) {
    return (
      <div className="travis-shell grid min-h-dvh place-items-center px-5">
        <GlassCard className="w-full max-w-sm p-6 text-center" surface="frosted">
          <Travis size={64} expression="concerned" className="mx-auto" />
          <h1 className="mt-3 font-display text-xl font-bold">Invalid code</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            That invite code does not look right. Check the link and try again.
          </p>
          <GlassButton className="mt-4 w-full" onClick={() => router.push("/app")}>
            Go to trips
          </GlassButton>
        </GlassCard>
      </div>
    );
  }

  // Unknown non-Madrid codes are 404'd by the server page. Keep a soft fallback
  // only for Madrid / local demo store misses during hydration.
  if (!trip) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  if (currentUser) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  return (
    <JoinArrivalScreen
      trip={trip}
      code={code}
      members={members}
      onJoin={() => enterWorkspace(trip, madrid, { showPicker: true })}
    />
  );
}
