"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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

function AppleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden fill="currentColor">
      <path d="M16.37 12.63c.03 2.92 2.56 3.89 2.59 3.9-.02.07-.4 1.38-1.33 2.73-.8 1.17-1.64 2.33-2.95 2.36-1.29.02-1.7-.77-3.18-.77-1.47 0-1.93.74-3.15.79-1.26.05-2.22-1.26-3.03-2.42-1.66-2.4-2.93-6.78-1.23-9.74.85-1.47 2.36-2.4 4-2.43 1.25-.02 2.43.84 3.18.84.75 0 2.16-1.04 3.64-.89.62.03 2.36.25 3.48 1.89-.09.06-2.08 1.21-2.02 3.74ZM14.6 5.4c.68-.82 1.13-1.96.98-3.1-1.07.04-2.36.71-3.12 1.54-.68.73-1.28 1.9-1.12 3.02 1.18.09 2.39-.6 3.26-1.46Z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A10.96 10.96 0 0 0 1 12c0 1.77.42 3.45 1.18 4.93l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
      />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden fill="#25D366">
      <path d="M12.04 2C6.58 2 2.15 6.4 2.15 11.82c0 1.96.58 3.79 1.58 5.34L2 22l5.02-1.64a10.1 10.1 0 0 0 5.02 1.34h.01c5.46 0 9.89-4.4 9.89-9.82S17.5 2 12.04 2Zm5.76 13.95c-.24.68-1.4 1.25-1.95 1.33-.5.07-1.13.1-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.17-4.93-4.36-.14-.19-1.15-1.53-1.15-2.92 0-1.39.73-2.07.99-2.35.26-.28.57-.35.76-.35h.55c.17 0 .41-.07.64.49.24.58.82 2 .89 2.15.07.14.12.31.02.5-.1.19-.14.31-.28.48-.14.17-.3.38-.42.51-.14.14-.28.29-.12.56.16.28.7 1.15 1.5 1.86 1.03.91 1.9 1.2 2.17 1.33.27.14.43.12.59-.07.16-.19.68-.79.86-1.06.19-.28.37-.23.62-.14.26.09 1.63.77 1.91.91.28.14.47.21.54.33.07.12.07.68-.17 1.36Z" />
    </svg>
  );
}

function SignInChip({
  href,
  icon,
  label,
}: {
  href: string;
  icon: ReactNode;
  label: string;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="grid h-11 w-11 place-items-center rounded-full border border-white/20 bg-white/10 text-white shadow-[0_4px_16px_rgba(0,0,0,0.18)] backdrop-blur-md transition hover:bg-white/18 active:scale-[0.97]"
    >
      {icon}
    </Link>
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
}: {
  trip: Trip;
  code: string;
  members: Array<{ id: string; displayName: string; color: string; photoUrl?: string }>;
  onJoin: () => void;
}) {
  const reduce = useReducedMotion();
  const coverSrc = isMadridShareCode(code)
    ? trip.coverImageUrl || MADRID_WEDDING_COVER
    : resolveTripCover({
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
          <GlassButton
            className="mt-6 h-12 w-full max-w-sm text-[15px] font-bold"
            onClick={onJoin}
          >
            Join trip
          </GlassButton>
          <div className="mt-4 flex items-center gap-2">
            <SignInChip href={authNext} icon={<AppleIcon />} label="Sign in with Apple" />
            <SignInChip href={authNext} icon={<GoogleIcon />} label="Sign in with Google" />
            <SignInChip href={authNext} icon={<WhatsAppIcon />} label="Sign in with WhatsApp" />
          </div>
        </motion.div>
      </div>
    </div>
  );
}

type JoinByCodePageProps = {
  code: string;
  /** Path section from `/t/<code>/<section>` soft-nav fallback. */
  initialTab?: string | null;
};

export default function JoinByCodePage(props: JoinByCodePageProps) {
  return <JoinByCodeContent key={props.code} {...props} />;
}

function JoinByCodeContent({ code: rawCode, initialTab }: JoinByCodePageProps) {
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
  const autoJoinRan = useRef(false);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);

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

  const trip = useMemo(() => {
    if (!ready || !code) return undefined;
    const found = getTripByShareCode(code);
    if (found) return found;
    if (madrid) return madridFallbackTrip();
    return undefined;
  }, [ready, code, getTripByShareCode, madrid]);

  const members: TripMember[] | typeof MADRID_AVATARS = useMemo(() => {
    if (!trip) return [];
    if (trip.id === MADRID_DEMO.appTripId) {
      const local = getMembers(trip.id);
      if (local.length) return local;
      if (madrid) return MADRID_AVATARS as unknown as TripMember[];
    }
    return getMembers(trip.id);
  }, [trip, getMembers, madrid]);

  const [checkCode, setCheckCode] = useState(code);

  useEffect(() => {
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
  }, [ready, trip, currentUser, code, madrid]);

  if (workspaceId) {
    return <PlanWorkspaceEmbed tripId={workspaceId} tab={tab} />;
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

  if (!trip) {
    const atmospheric = resolveTripCover({ destination: "travel" });
    return (
      <div className="relative isolate min-h-dvh overflow-hidden text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={atmospheric} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(7,12,18,0.45) 0%, rgba(7,12,18,0.72) 55%, rgba(7,12,18,0.92) 100%)",
          }}
          aria-hidden
        />
        <div className="relative z-10 grid min-h-dvh place-items-center px-5 py-10">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-sm rounded-[1.75rem] border border-white/15 bg-white/10 p-6 shadow-[0_20px_60px_rgba(0,0,0,0.35)] backdrop-blur-xl"
          >
            <Travis size={64} expression="waiting" pose="hover" className="mx-auto" color="#19C76B" />
            <p className="mt-4 text-center text-xs font-bold uppercase tracking-[0.18em] text-white/65">
              Ready to join
            </p>
            <h1 className="mt-2 text-center font-display text-2xl font-extrabold tracking-tight">
              {displayShareCode(code)}
            </h1>
            <p className="mt-2 text-center text-sm text-white/80">
              This code is not on this device yet. Check it, or try again.
            </p>
            <input
              className="mt-5 h-12 w-full rounded-2xl border border-white/20 bg-black/25 px-3.5 text-center font-mono text-lg font-bold tracking-[0.12em] text-white outline-none placeholder:text-white/40 focus:border-[#19C76B]"
              value={checkCode}
              onChange={(e) => setCheckCode(e.target.value.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              aria-label="Trip code"
              placeholder="TRIP CODE"
            />
            <button
              type="button"
              className="mt-3 flex h-12 w-full items-center justify-center rounded-full bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
              onClick={() => {
                const next = canonicalizeShareCode(checkCode);
                if (next && next !== code) window.location.assign(`/t/${next}`);
              }}
            >
              Preview join
            </button>
            <button
              type="button"
              className="mt-3 flex h-11 w-full items-center justify-center rounded-full border border-white/20 bg-white/10 text-sm font-semibold text-white transition hover:bg-white/16"
              onClick={() => router.push("/app")}
            >
              Open My Trips
            </button>
          </motion.div>
        </div>
      </div>
    );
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
