"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import { useBodyScrollLock } from "@/lib/scroll-lock";
import type { VoyagerExpression } from "@/lib/types";

const TRAVIS_GREEN = "#19C76B";

const GLANCE_CYCLE: VoyagerExpression[] = [
  "idle",
  "searching",
  "idle",
  "thinking",
  "idle",
  "searching",
  "idle",
];

/**
 * Shared minimalist Travis brand splash — flat #19C76B, white Voyager + wordmark,
 * gentle pulse + glancing eyes (reduced-motion safe).
 *
 * Use for every generic/green Travis loading screen. Do not use for per-trip
 * custom splashes (Madrid / Oktoberhouse /plan splash, invite join welcome).
 */
export function TravisBrandSplash({
  className = "",
  lockScroll = false,
}: {
  className?: string;
  /** When true, locks body scroll while this splash is mounted (timed overlays). */
  lockScroll?: boolean;
}) {
  const [glance, setGlance] = useState(0);
  const reduce = useReducedMotion();
  useBodyScrollLock(lockScroll);

  useEffect(() => {
    if (reduce) return;
    const id = window.setInterval(() => {
      setGlance((i) => (i + 1) % GLANCE_CYCLE.length);
    }, 420);
    return () => window.clearInterval(id);
  }, [reduce]);

  const expression = reduce ? "idle" : GLANCE_CYCLE[glance];

  return (
    <div
      className={`flex flex-col items-center justify-center ${className}`}
      style={{ background: TRAVIS_GREEN }}
      data-scroll-lock={lockScroll ? "open" : undefined}
      role="status"
      aria-label="Loading Travis"
    >
      <motion.div
        className="flex flex-col items-center"
        animate={reduce ? { scale: 1 } : { scale: [1, 1.06, 1] }}
        transition={
          reduce
            ? undefined
            : {
                duration: 1.6,
                repeat: Infinity,
                ease: "easeInOut",
              }
        }
      >
        <Voyager
          size={120}
          expression={expression}
          pose="hover"
          color="#FFFFFF"
          eyeColor={TRAVIS_GREEN}
          animate={false}
          label="Travis"
        />
        <h1 className="mt-5 font-display text-4xl font-extrabold tracking-tight text-white">
          Travis
        </h1>
      </motion.div>
    </div>
  );
}

/** Timed full-screen brand splash used on `/app` first paint. */
export function AppSplash({ onDone }: { onDone: () => void }) {
  const [show, setShow] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => {
      setShow(false);
      setTimeout(onDone, 350);
    }, 2400);
    return () => clearTimeout(t);
  }, [onDone]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="fixed inset-0 z-50"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
        >
          <TravisBrandSplash className="h-full w-full" lockScroll />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
