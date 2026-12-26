"use client";

import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { Voyager } from "@/components/voyager/Voyager";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { useDemoStore } from "@/lib/demo-store";
import { verifyPin } from "@/lib/pin";
import { tripWorkspacePath } from "@/lib/trip-project";

type Phase = "splash" | "auth" | "pin" | "picker" | "done";

export default function InviteJoinPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const {
    ready,
    currentUser,
    getInviteByToken,
    getMembers,
    joinTrip,
    signInDemo,
  } = useDemoStore();

  const found = useMemo(
    () => (ready ? getInviteByToken(token) : null),
    [ready, token, getInviteByToken],
  );

  const [phase, setPhase] = useState<Phase>("splash");
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [name, setName] = useState("");
  const [tries, setTries] = useState(0);

  if (!ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  if (!found) {
    return (
      <div className="travis-shell grid min-h-dvh place-items-center px-5">
        <GlassCard className="w-full max-w-sm p-6 text-center" surface="frosted">
          <Voyager size={64} expression="concerned" className="mx-auto" />
          <h1 className="mt-3 font-display text-xl font-bold">Invite not found</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            This link may have been rotated or turned off by the trip owner.
          </p>
          <GlassButton className="mt-4 w-full" onClick={() => router.push("/")}>
            Go to Travis
          </GlassButton>
        </GlassCard>
      </div>
    );
  }

  const { trip } = found;
  const members = getMembers(trip.id);

  async function advanceFromSplash() {
    if (!currentUser) {
      setPhase("auth");
      return;
    }
    if (trip.invitePinEnabled && trip.invitePinHash) {
      setPhase("pin");
      return;
    }
    setPhase("picker");
  }

  async function checkPin() {
    if (tries >= 8) {
      setPinError("Too many tries. Ask the owner for a new link.");
      return;
    }
    const ok = await verifyPin(pin, trip.invitePinHash);
    if (!ok) {
      setTries((t) => t + 1);
      setPinError("Wrong PIN");
      return;
    }
    setPinError("");
    setPhase("picker");
  }

  function claim(memberId: string | "new") {
    joinTrip(token, memberId, name || undefined);
    setPhase("done");
    setTimeout(() => window.location.assign(tripWorkspacePath(trip)), 900);
  }

  if (phase === "splash") {
    return (
      <div
        className="flex min-h-dvh flex-col items-center justify-center px-5 text-center text-white"
        style={{
          background:
            "linear-gradient(160deg, #073B30 0%, #0d5c48 45%, #19C76B 100%)",
        }}
      >
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="flex flex-col items-center"
        >
          <Voyager size={110} expression="celebrating" pose="lift-off" color="#FFDA55" />
          <p className="mt-6 text-sm font-semibold uppercase tracking-[0.2em] text-white/70">
            You&apos;ve been invited to
          </p>
          <h1 className="mt-2 max-w-md font-display text-3xl font-extrabold sm:text-4xl">
            {trip.name}
          </h1>
          <p className="mt-2 text-[#FFDA55]">{trip.destination}</p>
          <GlassButton
            size="lg"
            className="mt-10 min-w-[180px] font-bold"
            onClick={() => void advanceFromSplash()}
          >
            Join the crew
          </GlassButton>
        </motion.div>
      </div>
    );
  }

  if (phase === "auth") {
    return (
      <div className="app-signin-shell flex min-h-dvh flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-[380px]">
          <Voyager size={64} expression="waiting" className="mx-auto" />
          <h1 className="mt-4 text-center font-display text-2xl font-bold tracking-tight">
            Sign in to join
          </h1>
          <p className="mt-2 text-center text-[15px] text-[var(--muted-foreground)]">
            Plan trips together in one place.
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
                if (trip.invitePinEnabled && trip.invitePinHash) setPhase("pin");
                else setPhase("picker");
              }}
            >
              Continue
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "pin") {
    return (
      <div className="app-signin-shell flex min-h-dvh flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-[380px]">
          <Voyager size={64} expression="concerned" className="mx-auto" />
          <h1 className="mt-4 text-center font-display text-2xl font-bold tracking-tight">
            Enter PIN
          </h1>
          <p className="mt-2 text-center text-sm text-[var(--muted-foreground)]">
            This trip is PIN-protected by the owner.
          </p>
          <div className="mt-6 space-y-3">
            <input
              className="h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--card)] px-3 text-center text-2xl tracking-[0.4em] outline-none focus:border-[var(--travis-green)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--travis-green)_35%,transparent)]"
              inputMode="numeric"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              placeholder="····"
            />
            {pinError && <p className="text-center text-sm text-red-600">{pinError}</p>}
            <button
              type="button"
              className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-40"
              disabled={pin.length < 2}
              onClick={() => void checkPin()}
            >
              Unlock
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "picker") {
    return (
      <div className="travis-shell px-5 py-10">
        <p className="text-center text-xs font-bold uppercase tracking-[0.18em] text-[var(--travis-green)]">
          Who&apos;s traveling?
        </p>
        <h1 className="mt-2 text-center font-display text-2xl font-bold">
          Pick your seat
        </h1>
        <p className="mt-1 text-center text-sm text-[var(--muted-foreground)]">
          {trip.name}
        </p>

        <div className="profile-grid mt-8">
          {members.map((m) => {
            const claimed = !!m.userId && m.userId !== currentUser?.id;
            const openSeat = !m.userId && (!m.displayName || /^P\d+$/i.test(m.displayName));
            const label = openSeat ? "Open seat" : m.displayName;
            const initial = openSeat ? m.slotLabel.replace(/^P/, "") : m.displayName.slice(0, 1).toUpperCase();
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
                {initial}
              </div>
              <span className="profile-name text-center text-sm font-bold">
                {label}
              </span>
              <span className="text-[10px] text-[var(--muted-foreground)]">
                {claimed ? "Claimed" : m.slotLabel}
              </span>
            </button>
            );
          })}
          <button
            type="button"
            className="profile-tile"
            onClick={() => claim("new")}
          >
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

  return (
    <div className="grid min-h-dvh place-items-center">
      <Voyager size={88} expression="celebrating" pose="lift-off" />
      <p className="mt-4 font-display text-xl font-bold">Joined</p>
    </div>
  );
}
