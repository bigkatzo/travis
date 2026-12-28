"use client";

import { useState } from "react";
import type { GuestRosterEntry, TravelerType } from "@/lib/ai/traveler-mix";
import { computeTravelerMix, rosterSeatLabel } from "@/lib/ai/traveler-mix";

type Props = {
  value: GuestRosterEntry[];
  onChange: (next: GuestRosterEntry[]) => void;
  /** Compact visual-first editor for Captain invite mapping. */
  compact?: boolean;
};

const TYPES: Array<{ id: TravelerType; label: string }> = [
  { id: "solo", label: "Solo" },
  { id: "shared", label: "Shared" },
  { id: "couple", label: "Couple" },
];

function emptyGuest(): GuestRosterEntry {
  return {
    id: `guest:${crypto.randomUUID().slice(0, 8)}`,
    name: "",
    travelerType: "shared",
  };
}

/**
 * Minimalist Captain control to map invited guests and traveler types
 * before / after sharing the invite link.
 */
export function GuestRosterEditor({ value, onChange, compact }: Props) {
  const [draft, setDraft] = useState<GuestRosterEntry>(emptyGuest);

  const mix = computeTravelerMix({
    couples: value.filter((g) => g.travelerType === "couple").length,
    solos: value.filter((g) => g.travelerType === "solo").length,
    shared: value.filter((g) => g.travelerType === "shared").length,
  });

  function addGuest() {
    const name = draft.name.trim();
    if (!name) return;
    const next: GuestRosterEntry = {
      ...draft,
      name,
      partnerName:
        draft.travelerType === "couple"
          ? draft.partnerName?.trim() || undefined
          : undefined,
    };
    onChange([...value, next]);
    setDraft(emptyGuest());
  }

  function updateType(id: string, travelerType: TravelerType) {
    onChange(
      value.map((g) =>
        g.id === id
          ? {
              ...g,
              travelerType,
              partnerName: travelerType === "couple" ? g.partnerName : undefined,
            }
          : g,
      ),
    );
  }

  function removeGuest(id: string) {
    onChange(value.filter((g) => g.id !== id));
  }

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold text-[var(--foreground)]">Crew</p>
        {mix.travelerCount > 0 ? (
          <p className="text-xs font-medium text-[var(--muted-foreground)]">
            {mix.summary}
          </p>
        ) : null}
      </div>

      <ul className="space-y-2">
        {value.map((g) => (
          <li
            key={g.id}
            className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--surface)] text-xs font-bold">
              {rosterSeatLabel(g).slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">
                {rosterSeatLabel(g)}
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {TYPES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => updateType(g.id, t.id)}
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold transition ${
                      g.travelerType === t.id
                        ? "bg-[#19C76B] text-[#071A12]"
                        : "bg-[var(--surface)] text-[var(--muted-foreground)]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              aria-label={`Remove ${g.name}`}
              className="grid h-8 w-8 place-items-center rounded-full text-[var(--muted-foreground)] hover:bg-[var(--surface)]"
              onClick={() => removeGuest(g.id)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>

      <div className="rounded-2xl border border-dashed border-[var(--border)] p-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className="h-10 flex-1 rounded-full border border-[var(--border)] bg-[var(--background)] px-3 text-sm font-semibold outline-none focus:border-[#19C76B]"
            placeholder="Name"
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          />
          {draft.travelerType === "couple" ? (
            <input
              className="h-10 flex-1 rounded-full border border-[var(--border)] bg-[var(--background)] px-3 text-sm font-semibold outline-none focus:border-[#19C76B]"
              placeholder="Partner"
              value={draft.partnerName || ""}
              onChange={(e) =>
                setDraft((d) => ({ ...d, partnerName: e.target.value }))
              }
            />
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setDraft((d) => ({ ...d, travelerType: t.id }))}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                draft.travelerType === t.id
                  ? "bg-[#19C76B] text-[#071A12]"
                  : "bg-[var(--surface-2)] text-[var(--muted-foreground)]"
              }`}
            >
              {t.label}
            </button>
          ))}
          <button
            type="button"
            onClick={addGuest}
            disabled={!draft.name.trim()}
            className="ml-auto h-9 rounded-full bg-[var(--foreground)] px-3 text-xs font-bold text-[var(--background)] disabled:opacity-40"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}
