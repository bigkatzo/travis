"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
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
import type { Profile, Trip, TripMember } from "@/lib/types";

type Phase = "card" | "picker" | "done";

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

function normalizeName(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Pick an open seat that matches the signed-in profile, else add a new traveler. */
function resolveAutoJoinSeat(
  seats: TripMember[],
  user: Profile,
): { memberId: string | "new"; displayName: string } {
  const name = user.displayName.trim() || "Traveler";
  const key = normalizeName(name);
  const byUser = seats.find((m) => m.userId === user.id);
  if (byUser) return { memberId: byUser.id, displayName: name };

  const byName = seats.find(
    (m) => !m.userId && normalizeName(m.displayName) === key && !/^P\d+$/i.test(m.displayName),
  );
  if (byName) return { memberId: byName.id, displayName: byName.displayName || name };

  return { memberId: "new", displayName: name };
}

function OptionalSignInLink({ code }: { code: string }) {
  return (
    <p className="text-center text-sm text-[var(--muted-foreground)]">
      <Link
        href={`/app/auth?next=${encodeURIComponent(`/t/${code}`)}`}
        className="font-semibold text-[var(--foreground)] underline-offset-2 hover:underline"
      >
        Sign in
      </Link>
      <span> to keep this trip</span>
    </p>
  );
}

export default function JoinByCodePage({ code: rawCode }: { code: string }) {
  const router = useRouter();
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

  // Keep the address bar on the canonical lowercase hash (e.g. /t/MADR27 → /t/mad-9k4x7p2q).
  useEffect(() => {
    if (code && rawCode && canonicalizeShareCode(rawCode) === code) {
      const pathCode = String(rawCode).trim();
      if (pathCode !== code) router.replace(`/t/${code}`);
    }
  }, [code, rawCode, router]);

  // Seed Madrid so seats exist for guests and signed-in travelers alike.
  useEffect(() => {
    if (!ready || !madrid) return;
    ensureSeedTrip();
  }, [ready, madrid, ensureSeedTrip]);

  const trip = useMemo(() => {
    if (!ready || !code) return undefined;
    const found = getTripByShareCode(code);
    if (found) return found;
    if (madrid) return madridFallbackTrip();
    return undefined;
  }, [ready, code, getTripByShareCode, madrid]);

  const members: TripMember[] = useMemo(() => {
    if (!trip) return [];
    return getMembers(trip.id);
  }, [trip, getMembers]);

  const alreadyJoined = useMemo(() => {
    if (!currentUser || !trip) return false;
    return getMembers(trip.id).some((m) => m.userId === currentUser.id);
  }, [currentUser, trip, getMembers]);

  const [phase, setPhase] = useState<Phase>("card");
  const [name, setName] = useState("");
  const [checkCode, setCheckCode] = useState(code);
  const [claimError, setClaimError] = useState("");

  function enterTrip(tripId: string) {
    if (madrid) {
      window.location.href = MADRID_DEMO.planPath;
      return;
    }
    router.push(`/plan?trip=${encodeURIComponent(tripId)}`);
  }

  function claim(memberId: string | "new", displayName?: string) {
    try {
      if (madrid) ensureSeedTrip();
      const label =
        (displayName || name).trim() ||
        (memberId !== "new"
          ? getMembers(trip!.id).find((m) => m.id === memberId)?.displayName
          : undefined) ||
        currentUser?.displayName ||
        "Traveler";
      if (memberId === "new" && !label.trim()) {
        setClaimError("Add a name for the new traveler");
        return;
      }
      joinTripByShareCode(code, memberId, label);
      setPhase("done");
      window.setTimeout(() => enterTrip(trip!.id), 700);
    } catch {
      if (madrid) {
        window.location.href = MADRID_DEMO.planPath;
        return;
      }
      setClaimError("Could not join. Try another seat.");
      setPhase("picker");
    }
  }

  // Signed-in: auto-join (or open) without picker friction.
  useEffect(() => {
    if (!ready || !trip || !currentUser || !code || autoJoinRan.current) return;
    autoJoinRan.current = true;

    try {
      if (madrid) ensureSeedTrip();
      const seats = getMembers(trip.id);
      const joined = seats.some((m) => m.userId === currentUser.id);
      if (joined) {
        setPhase("done");
        window.setTimeout(() => enterTrip(trip.id), 450);
        return;
      }
      const { memberId, displayName } = resolveAutoJoinSeat(seats, currentUser);
      joinTripByShareCode(code, memberId, displayName);
      setPhase("done");
      window.setTimeout(() => enterTrip(trip.id), 700);
    } catch {
      // Fall back to picker if auto-join cannot claim (e.g. race).
      autoJoinRan.current = false;
      setPhase("picker");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per signed-in landing
  }, [ready, trip, currentUser, code, madrid]);

  if (!ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  // Hold splash while signed-in auto-join runs (avoid invite-card flash).
  if (currentUser && phase !== "picker" && phase !== "done" && !alreadyJoined) {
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
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-white shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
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
            </div>
          </GlassCard>
        </motion.div>
      </div>
    );
  }

  const shareHint = shareUrlForCode(trip.shareCode || code);
  const seats = getMembers(trip.id);

  if (phase === "picker") {
    return (
      <div className="travis-shell px-5 py-10">
        <p className="text-center text-xs font-bold uppercase tracking-[0.18em] text-[var(--travis-green)]">
          Who&apos;s traveling?
        </p>
        <h1 className="mt-2 text-center font-display text-2xl font-bold">Pick your seat</h1>
        <p className="mt-1 text-center text-sm text-[var(--muted-foreground)]">{trip.name}</p>

        <div className="mx-auto mt-6 w-full max-w-sm">
          <label className="block text-xs font-bold uppercase tracking-wide text-[var(--muted-foreground)]">
            Your name <span className="font-medium normal-case tracking-normal">(for a new seat)</span>
          </label>
          <input
            className="mt-2 h-11 w-full rounded-2xl border border-[var(--border)] bg-[var(--card)] px-3.5 text-[15px] outline-none focus:border-[var(--travis-green)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--travis-green)_35%,transparent)]"
            placeholder="Optional"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setClaimError("");
            }}
            autoComplete="name"
          />
          {claimError ? (
            <p className="mt-2 text-sm text-[var(--red,#c13515)]">{claimError}</p>
          ) : null}
        </div>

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
            <div className="profile-avatar" style={{ background: "var(--deep-forest)" }}>
              +
            </div>
            <span className="text-sm font-bold">New traveler</span>
          </button>
        </div>

        <div className="mx-auto mt-8 flex w-full max-w-sm flex-col gap-3">
          {!currentUser ? <OptionalSignInLink code={code} /> : null}
          <GlassButton className="w-full" surface="frosted" onClick={() => setPhase("card")}>
            Back
          </GlassButton>
        </div>
      </div>
    );
  }

  if (phase === "done" || alreadyJoined) {
    return (
      <div className="grid min-h-dvh place-items-center px-5">
        <div className="flex flex-col items-center text-center">
          <Voyager size={88} expression="celebrating" pose="lift-off" />
          <p className="mt-4 font-display text-xl font-bold">Welcome aboard</p>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">{trip.name}</p>
        </div>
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
              <AvatarStack members={members.length ? members : seats} />
              <CodePill code={trip.shareCode || code} />
            </div>

            <p className="truncate text-center text-[11px] text-[var(--muted-foreground)]">
              {shareHint.replace(/^https?:\/\//, "")}
            </p>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-white shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
                onClick={() => {
                  if (madrid) ensureSeedTrip();
                  setPhase("picker");
                }}
              >
                Pick your seat
              </button>
              {!currentUser ? <OptionalSignInLink code={code} /> : null}
              {madrid && (
                <GlassButton asChild className="w-full" surface="frosted">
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
