"use client";

import { useState } from "react";
import { chipActive, chipBase, chipIdle, confirmBtn } from "./chip-styles";

const LENGTH_OPTIONS = [
  { id: "3", label: "3-4 days", days: 4 },
  { id: "5", label: "5-7 days", days: 6 },
  { id: "10", label: "10+ days", days: 10 },
] as const;

const FLEX_OPTIONS = [
  { id: "strict", label: "Exact dates" },
  { id: "flexible_1_2", label: "+/- 1-2 days" },
  { id: "open", label: "Flexible" },
] as const;

export type DateFlexibilityAnswer = {
  durationDays?: number;
  dateFlexibility?: string;
  dateLabel?: string;
};

type Props = {
  prompt?: string;
  confirmLabel?: string;
  onSubmit: (answer: DateFlexibilityAnswer) => void;
};

export function DateFlexibilityWidget({
  prompt,
  confirmLabel = "Continue",
  onSubmit,
}: Props) {
  const [lengthId, setLengthId] = useState<string | null>(null);
  const [flexId, setFlexId] = useState<string | null>(null);
  const [dateLabel, setDateLabel] = useState("");

  const canConfirm = Boolean(lengthId || flexId || dateLabel.trim());

  return (
    <div className="w-full">
      {prompt ? (
        <p className="mb-2 text-[12px] font-semibold text-[var(--muted-foreground)]">
          {prompt}
        </p>
      ) : null}

      <p className="mb-2 text-[12px] font-semibold text-[var(--muted-foreground)]">
        Length
      </p>
      <div className="flex flex-wrap gap-2">
        {LENGTH_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`${chipBase} ${lengthId === opt.id ? chipActive : chipIdle}`}
            onClick={() => setLengthId(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <p className="mb-2 mt-3 text-[12px] font-semibold text-[var(--muted-foreground)]">
        Flexibility
      </p>
      <div className="flex flex-wrap gap-2">
        {FLEX_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`${chipBase} ${flexId === opt.id ? chipActive : chipIdle}`}
            onClick={() => setFlexId(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <label className="mt-3 block">
        <span className="mb-1.5 block text-[12px] font-semibold text-[var(--muted-foreground)]">
          Dates (optional)
        </span>
        <input
          className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-[15px] outline-none focus:border-[color-mix(in_srgb,var(--travis-green)_45%,var(--border))]"
          placeholder="May 2027"
          value={dateLabel}
          onChange={(e) => setDateLabel(e.target.value)}
        />
      </label>

      <button
        type="button"
        className={confirmBtn}
        disabled={!canConfirm}
        onClick={() => {
          const length = LENGTH_OPTIONS.find((o) => o.id === lengthId);
          onSubmit({
            durationDays: length?.days,
            dateFlexibility: flexId || undefined,
            dateLabel: dateLabel.trim() || undefined,
          });
        }}
      >
        {confirmLabel}
      </button>
    </div>
  );
}
