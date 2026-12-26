"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import type { VoyagerExpression } from "@/lib/types";
import { TravisChatComposer } from "./TravisChatComposer";

type StarterChip = {
  label: string;
  prompt: string;
};

type Props = {
  headline?: string;
  subtitle?: string;
  expression?: VoyagerExpression;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  /** When omitted, rotates through DEST_PLACEHOLDERS while the input is empty. */
  placeholder?: string;
  starters?: readonly StarterChip[];
  minLength?: number;
};

/** Fun, varied destination prompts for the Start Trip hero. */
export const DEST_PLACEHOLDERS = [
  "Madrid in May for 7 friends...",
  "Two weeks in Madagascar with the crew...",
  "Romantic long weekend in Paris...",
  "Ski week in Aspen for 6...",
  "Island hopping in Greece this July...",
  "Tokyo food & ramen tour for 4...",
  "Weekend escape in Tulum for 8...",
  "Road trip along the Amalfi Coast...",
  "New Year's Eve in Rio with the group...",
] as const;

const ROTATE_MS = 3200;

/**
 * Opening hero used by Create Trip (and any empty Travis chat surface).
 * Composer + optional starter chips; not tied to /app/create routing.
 */
export function TravisChatHero({
  headline = "Where are we headed?",
  subtitle = "Tell me the place, dates, and who's coming. I'll put it together.",
  expression = "celebrating",
  value,
  onChange,
  onSend,
  placeholder,
  starters = [],
  minLength = 8,
}: Props) {
  const reduceMotion = useReducedMotion();
  const [rotatingIndex, setRotatingIndex] = useState(0);
  const [visible, setVisible] = useState(true);
  const isEmpty = value.trim().length === 0;
  const shouldRotate = !placeholder && isEmpty;
  const livePlaceholder =
    placeholder ?? DEST_PLACEHOLDERS[rotatingIndex % DEST_PLACEHOLDERS.length];

  useEffect(() => {
    if (!shouldRotate) return;
    let cancelled = false;
    let fadeTimer = 0;
    const tick = window.setInterval(() => {
      if (cancelled) return;
      if (reduceMotion) {
        setRotatingIndex((i) => (i + 1) % DEST_PLACEHOLDERS.length);
        return;
      }
      setVisible(false);
      fadeTimer = window.setTimeout(() => {
        if (cancelled) return;
        setRotatingIndex((i) => (i + 1) % DEST_PLACEHOLDERS.length);
        setVisible(true);
      }, 180);
    }, ROTATE_MS);
    return () => {
      cancelled = true;
      window.clearInterval(tick);
      if (fadeTimer) window.clearTimeout(fadeTimer);
    };
  }, [shouldRotate, reduceMotion]);

  const voyagerFloat = reduceMotion
    ? undefined
    : {
        y: [0, -5, 0],
        transition: {
          duration: 2.4,
          repeat: Infinity,
          ease: "easeInOut" as const,
        },
      };

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-col items-center pt-6 text-center sm:pt-10">
        <motion.div
          className="relative"
          initial={reduceMotion ? false : { scale: 0.92, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        >
          <motion.div className="relative" animate={voyagerFloat}>
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-1/2 h-[5.5rem] w-[5.5rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color-mix(in_srgb,#19C76B_22%,transparent)] blur-2xl"
            />
            <Voyager size={72} expression={expression} pose="hover" />
          </motion.div>
        </motion.div>
        <h1 className="mt-5 font-display text-[2rem] font-bold tracking-tight text-[var(--foreground)] sm:text-[2.25rem]">
          {headline}
        </h1>
        {subtitle ? (
          <p className="mt-2 max-w-[20rem] text-[15px] font-medium leading-snug text-[var(--muted-foreground)]">
            {subtitle}
          </p>
        ) : null}
      </div>

      <div className="mt-8 w-full">
        {/*
          Keep a fixed placeholder string length class via min-height on composer;
          only the placeholder text opacity crossfades — no layout shift.
        */}
        <div
          className={
            shouldRotate
              ? `[&_textarea]:transition-opacity [&_textarea]:duration-200 [&_textarea]:ease-out ${
                  visible ? "[&_textarea]:opacity-100" : "[&_textarea]:opacity-55"
                }`
              : undefined
          }
        >
          <TravisChatComposer
            value={value}
            onChange={onChange}
            onSend={onSend}
            placeholder={livePlaceholder}
            minLength={minLength}
            autoFocus
          />
        </div>

        {starters.length > 0 ? (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {starters.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => onChange(chip.prompt)}
                className="rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-[13px] font-semibold text-[var(--foreground)] transition hover:border-[color-mix(in_srgb,var(--travis-green)_40%,var(--border))] hover:bg-[color-mix(in_srgb,var(--travis-green)_8%,var(--card))] active:scale-[0.98]"
              >
                {chip.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
