"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { PlanWorkspaceEmbed } from "@/components/app/PlanWorkspaceEmbed";
import { Travis } from "@/components/travis/Travis";
import { displayShareCode, isValidShareCodeFormat } from "@/lib/share-code";
import { resolveTripCover } from "@/lib/trip-covers";
import type { ResolvedTripView } from "@/lib/trips/resolve-share-page";

function formatRange(start: string | null, end: string | null) {
  if (!start) return null;
  const fmt = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return end ? `${fmt(start)} to ${fmt(end)}` : fmt(start);
}

/** Server-resolved Postgres trip: join prompt for visitors, workspace for members. */
export function LiveTrip({ trip, tab }: { trip: ResolvedTripView; tab?: string | null }) {
  const [memberId, setMemberId] = useState<string | null>(trip.viewer?.memberId ?? null);
  const [name, setName] = useState(trip.suggestedName);
  const [selectedSeat, setSelectedSeat] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openSeats = trip.openSeats || [];
  const useProfilePicker = openSeats.length > 0;

  if (memberId) {
    const canEdit = trip.viewer?.role === "captain";
    return (
      <PlanWorkspaceEmbed
        tripId={trip.slug}
        coverImageUrl={trip.coverImageUrl}
        tab={tab}
        profileId={memberId}
        canEdit={canEdit}
      />
    );
  }

  async function joinWithPayload(body: { displayName?: string; memberId?: string }) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/trips/${encodeURIComponent(trip.slug)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        member?: { id?: string };
      } | null;
      if (!res.ok || !data?.ok || !data.member?.id) {
        setError(data?.error || "Could not join this trip. Try again.");
        return;
      }
      setMemberId(data.member.id);
    } catch {
      setError("Could not join this trip. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function join(e: FormEvent) {
    e.preventDefault();
    if (useProfilePicker && selectedSeat) {
      await joinWithPayload({ memberId: selectedSeat, displayName: name.trim() || undefined });
      return;
    }
    const displayName = name.trim();
    if (!displayName) return;
    await joinWithPayload({ displayName });
  }

  const cover = resolveTripCover({
    coverImageUrl: trip.coverImageUrl,
    destination: trip.destination,
  });
  const count = trip.travelerCount || trip.members.length;
  const details = [
    trip.destination,
    formatRange(trip.startDate, trip.endDate),
    count ? `${count} ${count === 1 ? "traveler" : "travelers"}` : null,
    trip.currency ? trip.currency : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const captain = trip.members.find((m) => m.role === "captain");
  const code = isValidShareCodeFormat(trip.slug) ? displayShareCode(trip.slug) : trip.slug;

  return (
    <main className="relative isolate min-h-dvh overflow-hidden text-white">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={cover} alt="" className="absolute inset-0 h-full w-full object-cover" />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(7,12,18,0.35) 0%, rgba(7,12,18,0.55) 40%, rgba(7,12,18,0.9) 100%)",
        }}
        aria-hidden
      />
      <div className="relative z-10 flex min-h-dvh flex-col px-5 pb-10 pt-8">
        <div className="flex items-center justify-between gap-3">
          <Travis size={36} expression="celebrating" pose="hover" color="#19C76B" />
          <span className="rounded-full border border-white/25 bg-white/12 px-2.5 py-1 font-mono text-xs font-bold tracking-wider">
            {code}
          </span>
        </div>
        <div className="mx-auto mt-auto w-full max-w-sm">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/65">
            You&apos;re invited
          </p>
          <h1 className="mt-2 font-display text-[2rem] font-extrabold leading-[1.1] tracking-tight">
            {trip.title}
          </h1>
          {details ? <p className="mt-2 text-[15px] text-white/80">{details}</p> : null}
          {count ? (
            <div className="mt-4 flex items-center gap-3">
              <div className="flex -space-x-2">
                {trip.members.slice(0, 5).map((m) => (
                  <span
                    key={m.id}
                    title={m.displayName}
                    className="grid h-8 w-8 place-items-center rounded-full border-2 border-white/35 text-[11px] font-bold"
                    style={{ background: m.color }}
                  >
                    {m.displayName.slice(0, 1).toUpperCase()}
                  </span>
                ))}
              </div>
              {captain ? (
                <p className="text-sm text-white/75">Captain: {captain.displayName}</p>
              ) : null}
            </div>
          ) : null}

          <form className="mt-6" onSubmit={(e) => void join(e)}>
            {useProfilePicker ? (
              <>
                <p className="text-sm font-semibold text-white/85">Who are you?</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {openSeats.map((seat) => {
                    const active = selectedSeat === seat.id;
                    const typeLabel =
                      seat.travelerType === "couple"
                        ? "Couple"
                        : seat.travelerType === "solo"
                          ? "Solo room"
                          : seat.travelerType === "shared"
                            ? "Shared"
                            : null;
                    return (
                      <button
                        key={seat.id}
                        type="button"
                        onClick={() => {
                          setSelectedSeat(seat.id);
                          setName(seat.displayName);
                        }}
                        className={`flex flex-col items-center gap-2 rounded-2xl border px-3 py-4 text-center transition active:scale-[0.98] ${
                          active
                            ? "border-[#19C76B] bg-[#19C76B]/20"
                            : "border-white/20 bg-black/25 hover:bg-black/35"
                        }`}
                      >
                        <span className="grid h-12 w-12 place-items-center rounded-full bg-white/15 text-base font-bold">
                          {seat.displayName.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="text-sm font-semibold leading-tight">
                          {seat.displayName}
                        </span>
                        {typeLabel ? (
                          <span className="text-[11px] font-medium text-white/60">
                            {typeLabel}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <label htmlFor="join-name" className="block text-sm font-semibold text-white/85">
                  Your name
                </label>
                <input
                  id="join-name"
                  className="mt-2 h-12 w-full rounded-2xl border border-white/25 bg-black/30 px-4 text-base font-semibold text-white outline-none placeholder:text-white/45 focus:border-[#19C76B]"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="How friends see you"
                  autoComplete="nickname"
                  maxLength={48}
                  disabled={busy}
                  required
                />
              </>
            )}
            {error ? (
              <p role="alert" className="mt-2 text-sm text-[#FFB4A8]">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={
                busy ||
                (useProfilePicker ? !selectedSeat : !name.trim())
              }
              className="mt-3 h-12 w-full rounded-full bg-[#19C76B] text-[15px] font-bold text-[#071A12] transition hover:brightness-105 active:scale-[0.985] disabled:opacity-50"
            >
              {busy ? "Joining…" : "Join trip"}
            </button>
          </form>
          {!trip.signedIn ? (
            <p className="mt-4 text-center text-sm text-white/70">
              No account needed.{" "}
              <Link
                href={`/app/auth?next=${encodeURIComponent(`/t/${trip.slug}`)}`}
                className="font-semibold text-white underline-offset-2 hover:underline"
              >
                Sign in
              </Link>
            </p>
          ) : null}
        </div>
      </div>
    </main>
  );
}
