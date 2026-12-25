"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { Voyager } from "@/components/voyager/Voyager";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { useDemoStore } from "@/lib/demo-store";
import {
  canonicalizeShareCode,
  displayShareCode,
  MADRID_SHARE_CODE,
  shareUrlForCode,
} from "@/lib/share-code";
import { isMadridShareCode, MADRID_DEMO } from "@/lib/trip-project";
import { MADRID_WEDDING_COVER, resolveTripCover } from "@/lib/trip-covers";
import type { Trip, TripMember } from "@/lib/types";

type Phase = "card" | "auth" | "picker" | "done";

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
}: {
  members: Array<{ id: string; displayName: string; color: string; photoUrl?: string }>;
}) {
  const shown = members.slice(0, 5);
  const extra = members.length - shown.length;
  return (
    <div className="flex -space-x-2">
      {shown.map((m) => (
        <span
          key={m.id}
          className="grid h-9 w-9 place-items-center overflow-hidden rounded-full border-2 border-[var(--card)] text-[11px] font-bold text-white"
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
        <span className="grid h-9 w-9 place-items-center rounded-full border-2 border-[var(--card)] bg-[var(--muted)] text-[10px] font-bold text-[var(--foreground)]">
          +{extra}
        </span>
      )}
    </div>
  );
}

function CodePill({ code }: { code: string }) {
  return (
    <span className="inline-flex items-center rounded-full border border-[color-mix(in_srgb,var(--travis-green)_35%,transparent)] bg-[color-mix(in_srgb,var(--travis-green)_12%,transparent)] px-3 py-1 font-mono text-sm font-bold tracking-[0.08em] text-[var(--travis-green)]">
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

/** Invite card hero: trip cover photo + readable scrim; gradient only when no cover. */
function InviteHero({
  trip,
  eyebrow = "Join trip",
}: {
  trip: Trip;
  eyebrow?: string;
}) {
  const coverSrc = resolveTripCover({
    coverImageUrl: trip.coverImageUrl,
    destination: trip.destination,
  });
  const dateLine = formatTripRange(trip.startDate, trip.endDate);

  return (
    <div className="relative flex min-h-[168px] flex-col justify-end overflow-hidden px-5 pb-5 pt-6 text-white">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={coverSrc}
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(7,59,48,0.35) 0%, rgba(7,59,48,0.55) 45%, rgba(7,59,48,0.82) 100%)",
        }}
        aria-hidden
      />
      <div className="relative z-10">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-white/80">
          {eyebrow}
        </p>
        <h1 className="mt-1 max-w-[18rem] font-display text-2xl font-extrabold leading-tight tracking-tight drop-shadow-sm">
          {trip.name}
        </h1>
        <p className="mt-1 text-sm font-medium text-white/90 drop-shadow-sm">
          {trip.destination}
          {dateLine ? ` · ${dateLine}` : ""}
        </p>
      </div>
    </div>
  );
}

const MADRID_AVATARS = [
  { id: "Arik", displayName: "Arik", color: "#FF385C", photoUrl: "/plan/avatars/arik.jpg" },
  { id: "Batya", displayName: "Batya", color: "#008A05", photoUrl: "/plan/avatars/batya.jpg" },
  { id: "Adina", displayName: "Adina", color: "#0070F3", photoUrl: "/plan/avatars/adina.jpg" },
  { id: "EG", displayName: "Eitan & Gabi", color: "#7928CA", photoUrl: "/plan/avatars/eitan-gabi.jpg" },
  { id: "NS", displayName: "Noy & Sebas", color: "#D97706", photoUrl: "/plan/avatars/noy-sebas.jpg" },
];

export default function JoinByCodePage({ code: rawCode }: { code: string }) {
  const router = useRouter();
  const {
    ready,
    currentUser,
    getTripByShareCode,
    getMembers,
    joinTripByShareCode,
    signInDemo,
    ensureSeedTrip,
  } = useDemoStore();

  const code = canonicalizeShareCode(rawCode);
  const madrid = isMadridShareCode(code);

  // Keep the address bar on the canonical lowercase hash (e.g. /t/MADR27 → /t/mad-9k4x7p2q).
  useEffect(() => {
    if (code && rawCode && canonicalizeShareCode(rawCode) === code) {
      const pathCode = String(rawCode).trim();
      if (pathCode !== code) router.replace(`/t/${code}`);
    }
  }, [code, rawCode, router]);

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

  const alreadyJoined = useMemo(() => {
    if (!currentUser || !trip) return false;
    if (trip.id === MADRID_DEMO.appTripId && !getMembers(trip.id).length) {
      return false;
    }
    return getMembers(trip.id).some((m) => m.userId === currentUser.id);
  }, [currentUser, trip, getMembers]);

  const [phase, setPhase] = useState<Phase>("card");
  const [name, setName] = useState("");
  const [checkCode, setCheckCode] = useState(code);

  if (!ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  if (!code) {
    return (
      <div className="travis-shell grid min-h-dvh place-items-center px-5">
        <GlassCard className="w-full max-w-sm p-6 text-center" surface="frosted">
          <Voyager size={64} expression="concerned" className="mx-auto" />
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

  /** Code not on this device (and not the known Madrid trip). */
  if (!trip) {
    return (
      <div className="travis-shell grid min-h-dvh place-items-center px-5 py-10">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-sm"
        >
          <GlassCard className="overflow-hidden p-0" surface="frosted">
            <div
              className="flex flex-col items-center px-6 py-8 text-center text-white"
              style={{
                background:
                  "linear-gradient(160deg, #073B30 0%, #0d5c48 50%, #19C76B 100%)",
              }}
            >
              <Voyager size={72} expression="waiting" pose="hover" color="#FFDA55" />
              <p className="mt-4 text-xs font-bold uppercase tracking-[0.18em] text-white/70">
                Ready to join
              </p>
              <h1 className="mt-2 font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
                {displayShareCode(code)}
              </h1>
              <p className="mt-2 max-w-xs text-sm text-white/85">
                This code is not on this device yet. Preview it, or check you typed it right.
              </p>
            </div>
            <div className="space-y-3 p-5">
              <label className="block text-xs font-bold uppercase tracking-wide text-[var(--muted-foreground)]">
                Check code
              </label>
              <input
                className="h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--card)] px-3.5 text-center font-mono text-lg font-bold tracking-[0.12em] outline-none focus:border-[var(--travis-green)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--travis-green)_35%,transparent)]"
                value={checkCode}
                onChange={(e) => setCheckCode(e.target.value.toUpperCase())}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Trip code"
              />
              <button
                type="button"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
                onClick={() => {
                  const next = canonicalizeShareCode(checkCode);
                  if (next && next !== code) router.push(`/t/${next}`);
                }}
              >
                Preview join
              </button>
              <GlassButton
                className="w-full"
                surface="frosted"
                onClick={() => router.push("/app")}
              >
                Open My Trips
              </GlassButton>
              <p className="text-center text-xs text-[var(--muted-foreground)]">
                Once Supabase is connected, codes resolve across devices automatically.
              </p>
            </div>
          </GlassCard>
        </motion.div>
      </div>
    );
  }

  const shareHint = shareUrlForCode(trip.shareCode || code);

  function goJoin() {
    if (madrid && trip?.id === MADRID_DEMO.appTripId && !getMembers(trip.id).length) {
      if (currentUser) ensureSeedTrip();
      window.location.href = MADRID_DEMO.planPath;
      return;
    }
    if (!currentUser) {
      setPhase("auth");
      return;
    }
    if (alreadyJoined) {
      router.push(`/plan?trip=${encodeURIComponent(trip!.id)}`);
      return;
    }
    setPhase("picker");
  }

  function claim(memberId: string | "new") {
    try {
      if (madrid) ensureSeedTrip();
      joinTripByShareCode(code, memberId, name || undefined);
      setPhase("done");
      window.setTimeout(() => {
        if (madrid) {
          window.location.href = MADRID_DEMO.planPath;
        } else {
          router.push(`/plan?trip=${encodeURIComponent(trip!.id)}`);
        }
      }, 700);
    } catch {
      if (madrid) {
        window.location.href = MADRID_DEMO.planPath;
        return;
      }
      setPhase("card");
    }
  }

  if (phase === "auth") {
    return (
      <div className="app-signin-shell flex min-h-dvh flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-[380px]">
          <Voyager size={64} expression="waiting" className="mx-auto" />
          <h1 className="mt-4 text-center font-display text-2xl font-bold tracking-tight">
            Enter your name
          </h1>
          <p className="mt-2 text-center text-[15px] text-[var(--muted-foreground)]">
            Join <span className="font-semibold text-[var(--foreground)]">{trip.name}</span>
          </p>
          <div className="mt-6 space-y-3">
            <input
              className="h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--card)] px-3.5 text-[15px] outline-none focus:border-[var(--travis-green)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--travis-green)_35%,transparent)]"
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
            />
            <button
              type="button"
              className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
              onClick={() => {
                signInDemo(name.trim() || "Traveler");
                if (madrid) {
                  ensureSeedTrip();
                  window.location.href = MADRID_DEMO.planPath;
                  return;
                }
                setPhase("picker");
              }}
            >
              Continue
            </button>
            <GlassButton className="w-full" surface="frosted" onClick={() => setPhase("card")}>
              Back
            </GlassButton>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "picker") {
    const seats = getMembers(trip.id);
    return (
      <div className="travis-shell px-5 py-10">
        <p className="text-center text-xs font-bold uppercase tracking-[0.18em] text-[var(--travis-green)]">
          Who&apos;s traveling?
        </p>
        <h1 className="mt-2 text-center font-display text-2xl font-bold">Pick your seat</h1>
        <p className="mt-1 text-center text-sm text-[var(--muted-foreground)]">{trip.name}</p>
        <div className="profile-grid mt-8">
          {seats.map((m) => {
            const claimed = !!m.userId && m.userId !== currentUser?.id;
            const openSeat = !m.userId && (!m.displayName || /^P\d+$/i.test(m.displayName));
            const label = openSeat ? "Open seat" : m.displayName;
            const initial = openSeat
              ? m.slotLabel.replace(/^P/, "")
              : m.displayName.slice(0, 1).toUpperCase();
            return (
              <button
                key={m.id}
                type="button"
                className="profile-tile"
                onClick={() => claim(m.id)}
                disabled={claimed}
              >
                <div
                  className="profile-avatar"
                  style={{ background: m.color, opacity: claimed ? 0.55 : 1 }}
                >
                  {m.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.photoUrl} alt="" className="h-full w-full rounded-full object-cover" />
                  ) : (
                    initial
                  )}
                </div>
                <span className="profile-name text-center text-sm font-bold">{label}</span>
                <span className="text-[10px] text-[var(--muted-foreground)]">
                  {claimed ? "Claimed" : m.slotLabel}
                </span>
              </button>
            );
          })}
          <button type="button" className="profile-tile" onClick={() => claim("new")}>
            <div
              className="profile-avatar text-[#071A12]"
              style={{ background: "#19C76B" }}
            >
              +
            </div>
            <span className="text-sm font-bold">New traveler</span>
          </button>
        </div>
      </div>
    );
  }

  if (phase === "done") {
    return (
      <div className="grid min-h-dvh place-items-center">
        <Voyager size={88} expression="celebrating" pose="lift-off" />
        <p className="mt-4 font-display text-xl font-bold">Welcome aboard</p>
      </div>
    );
  }

  return (
    <div className="travis-shell grid min-h-dvh place-items-center px-5 py-10">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="w-full max-w-sm"
      >
        <GlassCard className="overflow-hidden p-0 shadow-[var(--shadow-float)]" surface="frosted">
          <InviteHero trip={trip} />

          <div className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <AvatarStack members={members} />
              <CodePill code={trip.shareCode || code} />
            </div>

            <p className="truncate text-center text-[11px] text-[var(--muted-foreground)]">
              {shareHint.replace(/^https?:\/\//, "")}
            </p>

            <div className="flex flex-col gap-2.5">
              {alreadyJoined ? (
                <button
                  type="button"
                  className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
                  onClick={() => {
                    if (madrid) window.location.href = MADRID_DEMO.planPath;
                    else router.push(`/plan?trip=${encodeURIComponent(trip.id)}`);
                  }}
                >
                  Open trip
                </button>
              ) : (
                <button
                  type="button"
                  className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
                  onClick={goJoin}
                >
                  Join trip
                </button>
              )}
              {madrid && (
                <GlassButton
                  asChild
                  className="w-full"
                  surface="frosted"
                >
                  <a href={MADRID_DEMO.planPath}>Open Madrid planner</a>
                </GlassButton>
              )}
              <GlassButton
                className="w-full"
                surface="frosted"
                onClick={() => router.push("/app")}
              >
                My Trips
              </GlassButton>
            </div>
          </div>
        </GlassCard>
      </motion.div>
    </div>
  );
}
