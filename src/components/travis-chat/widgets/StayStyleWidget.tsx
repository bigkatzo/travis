"use client";

import { useState } from "react";
import { chipActive, chipBase, chipIdle, confirmBtn } from "./chip-styles";

const STAYS = [
  { id: "boutique_hotel", label: "Boutique hotel" },
  { id: "airbnb_villa", label: "Airbnb / Villa" },
  { id: "resort", label: "Resort" },
  { id: "mix", label: "Mix" },
] as const;

const BUDGETS = [
  { id: "smart", label: "Smart" },
  { id: "balanced", label: "Balanced" },
  { id: "splurge", label: "Splurge" },
] as const;

export type StayStyleAnswer = {
  stayStyle?: string;
  budgetFeel?: string;
};

type Props = {
  prompt?: string;
  confirmLabel?: string;
  onSubmit: (answer: StayStyleAnswer) => void;
};

export function StayStyleWidget({
  prompt,
  confirmLabel = "Continue",
  onSubmit,
}: Props) {
  const [stay, setStay] = useState<string | null>(null);
  const [budget, setBudget] = useState<string | null>(null);

  return (
    <div className="w-full">
      {prompt ? (
        <p className="mb-2 text-[12px] font-semibold text-[var(--muted-foreground)]">
          {prompt}
        </p>
      ) : null}

      <p className="mb-2 text-[12px] font-semibold text-[var(--muted-foreground)]">
        Stay
      </p>
      <div className="flex flex-wrap gap-2">
        {STAYS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`${chipBase} ${stay === opt.id ? chipActive : chipIdle}`}
            onClick={() => setStay(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <p className="mb-2 mt-3 text-[12px] font-semibold text-[var(--muted-foreground)]">
        Budget feel
      </p>
      <div className="flex flex-wrap gap-2">
        {BUDGETS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`${chipBase} ${budget === opt.id ? chipActive : chipIdle}`}
            onClick={() => setBudget(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <button
        type="button"
        className={confirmBtn}
        disabled={!stay && !budget}
        onClick={() =>
          onSubmit({
            stayStyle: stay || undefined,
            budgetFeel: budget || undefined,
          })
        }
      >
        {confirmLabel}
      </button>
    </div>
  );
}
