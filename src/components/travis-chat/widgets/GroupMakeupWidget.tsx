"use client";

import { useState } from "react";
import { chipActive, chipBase, chipIdle, confirmBtn } from "./chip-styles";

const MAKEUP = [
  { id: "friends", label: "Friends" },
  { id: "couples", label: "Couples" },
  { id: "family", label: "Family" },
  { id: "solo", label: "Solo" },
  { id: "celebration", label: "Celebration" },
] as const;

export type GroupMakeupAnswer = {
  travelerCount: number;
  groupMakeup?: string;
};

type Props = {
  prompt?: string;
  confirmLabel?: string;
  initialCount?: number;
  onSubmit: (answer: GroupMakeupAnswer) => void;
};

export function GroupMakeupWidget({
  prompt,
  confirmLabel = "Continue",
  initialCount = 4,
  onSubmit,
}: Props) {
  const [count, setCount] = useState(Math.max(1, initialCount));
  const [makeup, setMakeup] = useState<string | null>(null);

  return (
    <div className="w-full">
      {prompt ? (
        <p className="mb-2 text-[12px] font-semibold text-[var(--muted-foreground)]">
          {prompt}
        </p>
      ) : null}

      <div className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--background)] px-4 py-3">
        <span className="text-[14px] font-semibold text-[var(--muted-foreground)]">
          People
        </span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Fewer people"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--muted)] text-[15px] font-bold transition active:scale-95 travis-disabled-control"
            disabled={count <= 1}
            onClick={() => setCount((n) => Math.max(1, n - 1))}
          >
            −
          </button>
          <span className="min-w-[1.5rem] text-center text-[16px] font-bold tabular-nums">
            {count}
          </span>
          <button
            type="button"
            aria-label="More people"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--muted)] text-[15px] font-bold transition active:scale-95 travis-disabled-control"
            disabled={count >= 24}
            onClick={() => setCount((n) => Math.min(24, n + 1))}
          >
            +
          </button>
        </div>
      </div>

      <p className="mb-2 mt-3 text-[12px] font-semibold text-[var(--muted-foreground)]">
        Group
      </p>
      <div className="flex flex-wrap gap-2">
        {MAKEUP.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`${chipBase} ${makeup === opt.id ? chipActive : chipIdle}`}
            onClick={() => {
              setMakeup(opt.id);
              if (opt.id === "solo") setCount(1);
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <button
        type="button"
        className={confirmBtn}
        onClick={() =>
          onSubmit({
            travelerCount: count,
            groupMakeup: makeup || undefined,
          })
        }
      >
        {confirmLabel}
      </button>
    </div>
  );
}
