"use client";

import { useEffect, useState, type FormEvent } from "react";
import { GuestRosterEditor } from "@/components/app/GuestRosterEditor";
import {
  computeTravelerMix,
  type GuestRosterEntry,
} from "@/lib/ai/traveler-mix";

type TripEditSeed = {
  slug: string;
  title: string;
  destination: string;
  origin: string;
  startDate: string;
  endDate: string;
  travelers: number;
  currency: string;
  notes: string;
  guestRoster: GuestRosterEntry[];
};

type Props = {
  tripId: string;
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
};

/**
 * Minimalist Captain control: tweak dates / origin / guests and re-run live search.
 */
export function EditTripSheet({ tripId, open, onClose, onSaved }: Props) {
  const [seed, setSeed] = useState<TripEditSeed | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!open || !tripId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/trips/${encodeURIComponent(tripId)}`, {
          cache: "no-store",
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          trip?: {
            slug?: string;
            title?: string;
            destination?: string | null;
            startDate?: string | null;
            endDate?: string | null;
            currency?: string;
            metadata?: Record<string, unknown>;
          };
          members?: Array<{ role?: string; partySize?: number }>;
        } | null;
        if (cancelled || !res.ok || !json?.ok || !json.trip) return;
        const meta = json.trip.metadata || {};
        const plan = meta.plan as
          | {
              origin?: { raw?: string; label?: string };
              party?: { travelers?: number };
            }
          | undefined;
        const captain = json.members?.find((m) => m.role === "captain");
        const travelers =
          (typeof meta.travelerCount === "number" && meta.travelerCount) ||
          plan?.party?.travelers ||
          captain?.partySize ||
          2;
        const roster = Array.isArray(meta.guestRoster)
          ? (meta.guestRoster as GuestRosterEntry[])
          : [];
        setSeed({
          slug: json.trip.slug || tripId,
          title: json.trip.title || "",
          destination: json.trip.destination || "",
          origin: plan?.origin?.raw || plan?.origin?.label || "",
          startDate: json.trip.startDate || "",
          endDate: json.trip.endDate || "",
          travelers: Number(travelers) || 2,
          currency: json.trip.currency || "USD",
          notes: typeof meta.notes === "string" ? meta.notes : "",
          guestRoster: roster,
        });
      } catch {
        if (!cancelled) setError("Could not load trip.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, tripId]);

  if (!open) return null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!seed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/trips/${encodeURIComponent(seed.slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: seed.title,
          destination: seed.destination,
          origin: seed.origin,
          startDate: seed.startDate || null,
          endDate: seed.endDate || null,
          travelers: seed.travelers,
          currency: seed.currency,
          notes: seed.notes || null,
          guestRoster: seed.guestRoster,
          travelerMix: computeTravelerMix({
            couples: seed.guestRoster.filter((g) => g.travelerType === "couple")
              .length,
            solos: seed.guestRoster.filter((g) => g.travelerType === "solo")
              .length,
            shared: seed.guestRoster.filter((g) => g.travelerType === "shared")
              .length,
          }),
          replan: true,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        setError(json?.error || "Could not update trip.");
        return;
      }
      onSaved?.();
      onClose();
      window.location.reload();
    } catch {
      setError("Could not update trip.");
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!seed || deleting) return;
    if (!window.confirm("Archive this trip? Guests will lose access.")) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/trips/${encodeURIComponent(seed.slug)}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        setError(json?.error || "Could not delete trip.");
        return;
      }
      window.location.assign("/app");
    } catch {
      setError("Could not delete trip.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center sm:items-center">
      <button
        type="button"
        className="absolute inset-0 bg-black/45"
        aria-label="Close"
        onClick={onClose}
      />
      <form
        onSubmit={onSubmit}
        className="relative z-10 w-full max-w-md rounded-t-[1.75rem] border border-white/15 bg-[#0F1714] p-5 text-white shadow-2xl sm:rounded-[1.75rem]"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold tracking-tight">Edit trip</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-sm font-semibold text-white/60 hover:text-white"
          >
            Close
          </button>
        </div>

        {!seed ? (
          <p className="py-8 text-center text-sm text-white/55">Loading…</p>
        ) : (
          <div className="space-y-3">
            <Field
              label="Destination"
              value={seed.destination}
              onChange={(v) => setSeed({ ...seed, destination: v })}
            />
            <Field
              label="Origin"
              value={seed.origin}
              onChange={(v) => setSeed({ ...seed, origin: v })}
            />
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="Arrive"
                type="date"
                value={seed.startDate}
                onChange={(v) => setSeed({ ...seed, startDate: v })}
              />
              <Field
                label="Depart"
                type="date"
                value={seed.endDate}
                onChange={(v) => setSeed({ ...seed, endDate: v })}
              />
            </div>
            <div className="rounded-2xl border border-white/12 bg-white/5 p-3 text-[var(--foreground)] [&_*]:text-inherit">
              <GuestRosterEditor
                compact
                value={seed.guestRoster}
                onChange={(guestRoster) => {
                  const mix = computeTravelerMix({
                    couples: guestRoster.filter((g) => g.travelerType === "couple")
                      .length,
                    solos: guestRoster.filter((g) => g.travelerType === "solo")
                      .length,
                    shared: guestRoster.filter((g) => g.travelerType === "shared")
                      .length,
                  });
                  setSeed({
                    ...seed,
                    guestRoster,
                    travelers: mix.travelerCount || seed.travelers,
                  });
                }}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-white/45">
                  Guests
                </span>
                <div className="flex items-center gap-2 rounded-2xl border border-white/12 bg-white/5 px-3 py-2">
                  <button
                    type="button"
                    className="h-8 w-8 rounded-full bg-white/10 text-lg font-bold"
                    onClick={() =>
                      setSeed({
                        ...seed,
                        travelers: Math.max(1, seed.travelers - 1),
                      })
                    }
                  >
                    −
                  </button>
                  <span className="min-w-[2ch] text-center text-lg font-bold">
                    {seed.travelers}
                  </span>
                  <button
                    type="button"
                    className="h-8 w-8 rounded-full bg-white/10 text-lg font-bold"
                    onClick={() =>
                      setSeed({
                        ...seed,
                        travelers: Math.min(30, seed.travelers + 1),
                      })
                    }
                  >
                    +
                  </button>
                </div>
              </label>
              <Field
                label="Currency"
                value={seed.currency}
                onChange={(v) =>
                  setSeed({ ...seed, currency: v.toUpperCase().slice(0, 3) })
                }
              />
            </div>
          </div>
        )}

        {error ? <p className="mt-3 text-sm text-rose-300">{error}</p> : null}

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="submit"
            disabled={!seed || busy}
            className="rounded-full bg-[#19C76B] px-4 py-3 text-sm font-bold text-[#062018] transition enabled:hover:brightness-110 disabled:opacity-50"
          >
            {busy ? "Updating…" : "Save & re-search"}
          </button>
          <button
            type="button"
            disabled={!seed || deleting}
            onClick={() => void onDelete()}
            className="rounded-full border border-white/15 px-4 py-2.5 text-sm font-semibold text-white/70 transition hover:border-rose-300/40 hover:text-rose-200 disabled:opacity-50"
          >
            {deleting ? "Archiving…" : "Archive trip"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-white/45">
        {label}
      </span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-2xl border border-white/12 bg-white/5 px-3 py-2.5 text-[15px] text-white outline-none focus:border-[#19C76B]/60"
      />
    </label>
  );
}
