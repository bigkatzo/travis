"use client";

import { useState } from "react";
import type { IntakeChipOption } from "@/lib/trips/intake-types";
import { chipActive, chipBase, chipIdle, confirmBtn } from "./chip-styles";

export type DynamicChipsAnswer = {
  selected: string[];
};

type Props = {
  prompt?: string;
  options: IntakeChipOption[];
  multi?: boolean;
  confirmLabel?: string;
  onSubmit: (answer: DynamicChipsAnswer) => void;
};

export function DynamicChipsWidget({
  prompt,
  options,
  multi = true,
  confirmLabel = "Looks good",
  onSubmit,
}: Props) {
  const [selected, setSelected] = useState<string[]>([]);

  function toggle(label: string) {
    setSelected((prev) => {
      if (multi) {
        return prev.includes(label)
          ? prev.filter((x) => x !== label)
          : [...prev, label];
      }
      return prev.includes(label) ? [] : [label];
    });
  }

  return (
    <div className="w-full">
      {prompt ? (
        <p className="mb-2 text-[12px] font-semibold text-[var(--muted-foreground)]">
          {prompt}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const on = selected.includes(opt.label);
          return (
            <button
              key={opt.id}
              type="button"
              className={`${chipBase} ${on ? chipActive : chipIdle}`}
              onClick={() => toggle(opt.label)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className={confirmBtn}
        disabled={selected.length === 0}
        onClick={() => onSubmit({ selected })}
      >
        {confirmLabel}
      </button>
    </div>
  );
}
