"use client";

import type { CSSProperties } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";

/** Keep in sync with FlightTrail draw-in + CSS `--voyager-intro-delay`. */
const VOYAGER_INTRO_DURATION = 1.25;

const LAND_EASE = [0.22, 1, 0.36, 1] as const;
const SETTLE_EASE = [0.37, 0, 0.63, 1] as const;

/**
 * Hero lockup Voyager — UFO fly-in on an outer wrapper, then a seamless
 * CSS sine-wave hover on an inner wrapper (zero snap at settle).
 * Sizes stay locked to the Travis "T" (112 mobile / 116 lg / 128 xl).
 */
export function HeroVoyager() {
  const reduce = useReducedMotion();
  const delayStyle = {
    ["--voyager-intro-delay"]: `${VOYAGER_INTRO_DURATION}s`,
  } as CSSProperties;

  return (
    <div className="relative mb-1 shrink-0 lg:mb-0 lg:translate-y-3" style={delayStyle}>
      {/* Outer: one-shot fly-in only — settles at identity with soft deceleration */}
      <motion.div
        className="relative z-10"
        style={{ transformOrigin: "50% 55%", willChange: "transform" }}
        initial={reduce ? false : { opacity: 0 }}
        animate={
          reduce
            ? { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }
            : {
                x: [-72, 10, 0],
                y: [-132, -20, 0],
                scale: [0.68, 1.03, 1],
                rotate: [-28, 5, 0],
                opacity: [0, 1, 1],
              }
        }
        transition={
          reduce
            ? { duration: 0 }
            : {
                duration: VOYAGER_INTRO_DURATION,
                times: [0, 0.68, 1],
                ease: [LAND_EASE, SETTLE_EASE],
              }
        }
      >
        {/* Soft UFO beam — same sine timing as hover, delayed until settle */}
        <div
          aria-hidden
          className={
            reduce
              ? "pointer-events-none absolute left-1/2 top-[86%] z-0 h-9 w-[92%] -translate-x-1/2 rounded-[100%] opacity-55"
              : "voyager-ovni-glow pointer-events-none absolute left-1/2 top-[86%] z-0 h-9 w-[92%] rounded-[100%]"
          }
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(25,199,107,0.7) 0%, rgba(25,199,107,0.32) 36%, rgba(25,199,107,0.1) 56%, transparent 72%)",
            filter: "blur(8px)",
          }}
        />

        {/* Inner: continuous weightless hover — identity until intro delay, then sine float */}
        <div className={reduce ? "relative z-10" : "voyager-ovni-hover relative z-10"}>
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
        </div>
      </motion.div>
    </div>
  );
}
