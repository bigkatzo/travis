"use client";

import { useState, type FormEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Travis } from "@/components/travis/Travis";

type Props = {
  initialName?: string;
  onSubmit: (name: string) => void;
  onDismiss?: () => void;
};

/**
 * Minimal Captain name capture before login / trip create.
 * Role tag is always Captain (never Leader).
 */
export function CreateCaptainNameGate({
  initialName = "",
  onSubmit,
  onDismiss,
}: Props) {
  const reduceMotion = useReducedMotion();
  const [name, setName] = useState(initialName);
  const [note, setNote] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim().replace(/\s+/g, " ");
    if (trimmed.length < 2) {
      setNote("What should we call you, Captain?");
      return;
    }
    if (/^(captain|leader|user|guest|traveler|me)$/i.test(trimmed)) {
      setNote("Your real first name works best.");
      return;
    }
    onSubmit(trimmed);
  }

  return (
    <div className="relative flex min-h-[50vh] flex-col items-center justify-center">
      <motion.div
        className="absolute inset-x-0 top-1/2 z-10 mx-auto w-full max-w-[360px] -translate-y-1/2 rounded-[1.5rem] border border-[var(--border)] bg-[color-mix(in_srgb,var(--card)_92%,transparent)] px-5 py-6 shadow-[var(--shadow-soft)] backdrop-blur-md"
        {...(reduceMotion
          ? {}
          : {
              initial: { opacity: 0, y: 12, scale: 0.98 },
              animate: { opacity: 1, y: 0, scale: 1 },
              transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] },
            })}
      >
        <div className="text-center">
          <Travis size={48} expression="idle" pose="hover" />
          <h2 className="mt-3 font-display text-xl font-bold tracking-tight">
            Captain, what&apos;s your name?
          </h2>
          <p className="mt-1 text-[14px] text-[var(--muted-foreground)]">
            So the crew knows who&apos;s organizing.
          </p>
        </div>

        <form className="mt-5 space-y-3" onSubmit={handleSubmit}>
          <input
            className="h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--background)] px-4 text-[15px] outline-none ring-[var(--foreground)] focus:ring-2"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNote(null);
            }}
            placeholder="First name"
            autoComplete="given-name"
            autoFocus
            required
          />
          <button
            type="submit"
            className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
          >
            Continue
          </button>
        </form>

        <div
          className="mt-2 min-h-[1.1rem] text-center text-[12px] font-medium text-[var(--muted-foreground)]"
          aria-live="polite"
        >
          {note || "\u00A0"}
        </div>

        {onDismiss ? (
          <p className="mt-1 text-center text-[12px] text-[var(--muted-foreground)]">
            <button
              type="button"
              className="font-semibold text-[var(--foreground)] underline-offset-2 hover:underline"
              onClick={onDismiss}
            >
              Back
            </button>
          </p>
        ) : null}
      </motion.div>
    </div>
  );
}
