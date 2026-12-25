"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";

/** Shared with FlightTrail draw-in so the dashed path tracks the UFO arc. */
const VOYAGER_INTRO_DURATION = 1.2;

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * Hero lockup Voyager — UFO fly-in on load, then a calm weightless hover.
 * Sizes stay locked to the Travis "T" (112 mobile / 116 lg / 128 xl).
 * Transforms only (GPU-composited); respects prefers-reduced-motion.
 */
export function HeroVoyager() {
  const reduce = useReducedMotion();
  const [landed, setLanded] = useState(false);

  return (
    <div className="relative mb-1 shrink-0 lg:mb-0 lg:translate-y-3">
      {/* Soft UFO beam / hover-shadow — green radial, no layout impact */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[86%] z-0 h-9 w-[90%] -translate-x-1/2 rounded-[100%]"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(25,199,107,0.62) 0%, rgba(25,199,107,0.28) 38%, rgba(25,199,107,0.08) 58%, transparent 72%)",
          filter: "blur(7px)",
          willChange: "transform, opacity",
        }}
        initial={reduce ? false : { opacity: 0, scale: 0.32 }}
        animate={
          reduce
            ? { opacity: 0.55, scale: 1 }
            : landed
              ? { opacity: [0.45, 0.82, 0.45], scale: [0.88, 1.12, 0.88] }
              : { opacity: [0, 0.32, 0.6], scale: [0.32, 1.14, 1] }
        }
        transition={
          reduce
            ? { duration: 0 }
            : landed
              ? { duration: 3.6, repeat: Infinity, ease: "easeInOut" }
              : { duration: VOYAGER_INTRO_DURATION, times: [0, 0.68, 1], ease: EASE }
        }
      />

      <motion.div
        className="relative z-10"
        style={{ transformOrigin: "50% 55%", willChange: "transform" }}
        initial={reduce ? false : { opacity: 0 }}
        animate={
          reduce
            ? { x: 0, y: 0, scale: 1, rotate: -2, opacity: 1 }
            : landed
              ? {
                  x: 0,
                  y: [0, -6, 0],
                  scale: 1,
                  rotate: [-2.5, 2.5, -2.5],
                  opacity: 1,
                }
              : {
                  x: [-72, 16, 0],
                  y: [-132, -24, 0],
                  scale: [0.68, 1.04, 1],
                  rotate: [-30, 7, -2],
                  opacity: [0, 1, 1],
                }
        }
        transition={
          reduce
            ? { duration: 0 }
            : landed
              ? { duration: 3.8, repeat: Infinity, ease: "easeInOut" }
              : {
                  duration: VOYAGER_INTRO_DURATION,
                  times: [0, 0.7, 1],
                  ease: EASE,
                }
        }
        onAnimationComplete={() => {
          if (!reduce && !landed) setLanded(true);
        }}
      >
        <span className="inline-flex lg:hidden">
          <Voyager size={112} expression="idle" pose="lift-off" color="#19C76B" animate={false} />
        </span>
        {/* Desktop: match capital "T" cap height (~116–128px box next to 7rem Travis) */}
        <span className="hidden lg:inline-flex xl:hidden">
          <Voyager size={116} expression="idle" pose="lift-off" color="#19C76B" animate={false} />
        </span>
        <span className="hidden xl:inline-flex">
          <Voyager size={128} expression="idle" pose="lift-off" color="#19C76B" animate={false} />
        </span>
      </motion.div>
    </div>
  );
}
