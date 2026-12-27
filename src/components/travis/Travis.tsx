"use client";

import { useEffect, useId, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { TravisExpression, TravisPose } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Eye path data from the Travis brand kit (evenodd subpaths in source SVGs). */
const EYE_PATHS: Record<TravisExpression, { left: string; right: string }> = {
  idle: {
    left: "M50 47 A6 6 0 0 1 56 53 V65 A6 6 0 0 1 44 65 V53 A6 6 0 0 1 50 47 Z",
    right: "M78 47 A6 6 0 0 1 84 53 V65 A6 6 0 0 1 72 65 V53 A6 6 0 0 1 78 47 Z",
  },
  thinking: {
    left: "M48.867 44.049 C52.168 43.761 55.078 46.203 55.367 49.504 L56.587 63.45 C56.876 66.752 54.434 69.662 51.133 69.951 C47.832 70.239 44.922 67.797 44.633 64.496 L43.413 50.55 C43.124 47.248 45.566 44.338 48.867 44.049 Z",
    right:
      "M79.169 51.682 C82.451 52.143 84.737 55.177 84.276 58.458 L83.608 63.212 C83.146 66.493 80.112 68.779 76.831 68.318 C73.549 67.857 71.263 64.823 71.724 61.542 L72.392 56.788 C72.854 53.507 75.888 51.221 79.169 51.682 Z",
  },
  searching: {
    left: "M57 45 C60.314 45 63 47.686 63 51 L63 63 C63 66.314 60.314 69 57 69 C53.686 69 51 66.314 51 63 L51 51 C51 47.686 53.686 45 57 45 Z",
    right:
      "M85 45 C88.314 45 91 47.686 91 51 L91 63 C91 66.314 88.314 69 85 69 C81.686 69 79 66.314 79 63 L79 51 C79 47.686 81.686 45 85 45 Z",
  },
  found: {
    left: "M42.5 63 Q42.5 55 48 52 Q50 51 52 52 Q57.5 55 57.5 63 Q55.5 66 52.5 63 Q50 55 47.5 63 Q44.5 66 42.5 63 Z",
    right:
      "M78 47 C81.314 47 84 49.686 84 53 L84 65 C84 68.314 81.314 71 78 71 C74.686 71 72 68.314 72 65 L72 53 C72 49.686 74.686 47 78 47 Z",
  },
  concerned: {
    left: "M53.158 49.672 C56.327 50.641 58.11 53.995 57.141 57.164 L54.334 66.344 C53.366 69.513 50.011 71.297 46.842 70.328 C43.673 69.359 41.89 66.005 42.859 62.836 L45.666 53.656 C46.634 50.487 49.989 48.703 53.158 49.672 Z",
    right:
      "M74.842 49.672 C78.011 48.703 81.366 50.487 82.334 53.656 L85.141 62.836 C86.11 66.005 84.327 69.359 81.158 70.328 C77.989 71.297 74.634 69.513 73.666 66.344 L70.859 57.164 C69.89 53.995 71.673 50.641 74.842 49.672 Z",
  },
  waiting: {
    left: "M50 55.76 C53.314 55.76 56 58.446 56 61.76 L56 62.24 C56 65.554 53.314 68.24 50 68.24 C46.686 68.24 44 65.554 44 62.24 L44 61.76 C44 58.446 46.686 55.76 50 55.76 Z",
    right:
      "M78 55.76 C81.314 55.76 84 58.446 84 61.76 L84 62.24 C84 65.554 81.314 68.24 78 68.24 C74.686 68.24 72 65.554 72 62.24 L72 61.76 C72 58.446 74.686 55.76 78 55.76 Z",
  },
  celebrating: {
    left: "M41 63 Q41 55 48 52 Q50 51 52 52 Q59 55 59 63 Q57 66 54 63 Q50 55 46 63 Q43 66 41 63 Z",
    right:
      "M69 63 Q69 55 76 52 Q78 51 80 52 Q87 55 87 63 Q85 66 82 63 Q78 55 74 63 Q71 66 69 63 Z",
  },
  sleeping: {
    left: "M59 63 C59 64.381 57.881 65.5 56.5 65.5 L43.5 65.5 C42.119 65.5 41 64.381 41 63 C41 61.619 42.119 60.5 43.5 60.5 L56.5 60.5 C57.881 60.5 59 61.619 59 63 Z",
    right:
      "M87 63 C87 64.381 85.881 65.5 84.5 65.5 L71.5 65.5 C70.119 65.5 69 64.381 69 63 C69 61.619 70.119 60.5 71.5 60.5 L84.5 60.5 C85.881 60.5 87 61.619 87 63 Z",
  },
};

const POSE_ROTATE: Record<TravisPose, number> = {
  hover: -9,
  cruise: -9,
  bank: -22,
  "lift-off": -4,
};

/** Hull only — eyes are drawn separately so they can blink and change expression. */
const HULL =
  "M64 19 C84.3 19 100.2 32.8 104.5 52.6 Q105 54.5 107.2 55.2 C117 58.8 123 64 123 70 C123 76.2 115.9 82.3 103.7 86 Q101.6 86.6 100.6 88.5 C93.4 102.5 80.6 110 64 110 C47.4 110 34.6 102.5 27.4 88.5 Q26.4 86.6 24.3 86 C12.1 82.3 5 76.2 5 70 C5 64 11 58.8 20.8 55.2 Q23 54.5 23.5 52.6 C27.8 32.8 43.7 19 64 19 Z M22.2 63 C16.1 65.5 13 68 13 70 C13 72.1 16.5 74.9 23.3 77.4 Q22 70 22.2 63 Z M105.8 63 C111.9 65.5 115 68 115 70 C115 72.1 111.5 74.9 104.7 77.4 Q106 70 105.8 63 Z";

const TRAVIS_GREEN = "#19C76B";
const DEEP_FOREST = "#073B30";
const CANVAS = "#F6F5EF";

/** Eyes must contrast the hull — never the same fill as the body. */
function contrastEyeColor(body: string): string {
  const c = body.trim().toLowerCase();
  if (c === DEEP_FOREST.toLowerCase() || c === "#000" || c === "#000000") {
    return CANVAS;
  }
  // Lavender / sky accents on dark bands → light eyes read better
  if (c === "#a58bf6" || c === "#65b8f5") {
    return CANVAS;
  }
  // Travis Green, Sunshine, and other light bodies → Deep Forest face
  return DEEP_FOREST;
}

type Props = {
  expression?: TravisExpression;
  pose?: TravisPose;
  size?: number;
  className?: string;
  /** Hull fill. Default Travis Green. */
  color?: string;
  /** Override eye fill. Default: Deep Forest on green, Canvas on dark. */
  eyeColor?: string;
  animate?: boolean;
  label?: string;
};

export function Travis({
  expression = "idle",
  pose = "hover",
  size = 96,
  className,
  color = TRAVIS_GREEN,
  eyeColor,
  animate = true,
  label = "Travis the Voyager",
}: Props) {
  const reduce = useReducedMotion();
  const uid = useId();
  const [blink, setBlink] = useState(false);
  const eyes = EYE_PATHS[expression];
  const rotate = POSE_ROTATE[pose];
  const face = eyeColor ?? contrastEyeColor(color);

  useEffect(() => {
    if (!animate || reduce || expression === "sleeping") return;
    let timeout: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timeout = setTimeout(
        () => {
          setBlink(true);
          timeout = setTimeout(() => {
            setBlink(false);
            schedule();
          }, 120);
        },
        2400 + Math.random() * 3200,
      );
    };
    schedule();
    return () => clearTimeout(timeout);
  }, [animate, reduce, expression]);

  const motionOn = animate && !reduce;
  const showSleep = blink || expression === "sleeping";

  return (
    // `span` (not `div`) so Travis is valid inside <p> / inline chips (EveryoneHappySection).
    <motion.span
      className={cn("travis inline-flex select-none", className)}
      style={{ width: size, height: size }}
      aria-label={label}
      role="img"
      animate={
        motionOn
          ? pose === "lift-off"
            ? { y: [0, -18, -8], rotate: [rotate - 4, rotate + 2, rotate] }
            : pose === "bank"
              ? { y: [0, -6, 0], rotate: [rotate + 8, rotate, rotate - 4, rotate] }
              : pose === "cruise"
                ? { x: [0, 10, 0], y: [0, -4, 0], rotate: [rotate, rotate - 2, rotate] }
                : {
                    y: [0, -7, 0],
                    x: [0, 3, 0, -3, 0],
                    rotate: [rotate, rotate + 2, rotate - 1, rotate],
                  }
          : { y: 0, x: 0, rotate }
      }
      transition={
        motionOn
          ? pose === "lift-off"
            ? { duration: 0.85, ease: [0.22, 1, 0.36, 1] }
            : {
                duration: pose === "cruise" ? 4.5 : 3.6,
                repeat: Infinity,
                ease: "easeInOut",
              }
          : undefined
      }
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 128 128"
        xmlns="http://www.w3.org/2000/svg"
        overflow="visible"
      >
        <defs>
          <filter id={`${uid}-soft`} x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="4" stdDeviation="3" floodColor="#073B30" floodOpacity="0.18" />
          </filter>
        </defs>
        <g filter={`url(#${uid}-soft)`}>
          <g style={{ transformOrigin: "64px 64px" }}>
            <path id="hull" d={HULL} fill={color} fillRule="evenodd" />
            <ellipse
              cx="64"
              cy="70"
              rx="52"
              ry="10"
              fill="none"
              stroke={color}
              strokeOpacity="0.28"
              strokeWidth="2"
              className={motionOn ? "travis-ring" : undefined}
            />
            {/* Face: contrasting fill — never same as hull */}
            <g id="eyes" style={{ transformOrigin: "64px 56px" }}>
              <path
                id="left-eye"
                d={showSleep ? EYE_PATHS.sleeping.left : eyes.left}
                fill={face}
              />
              <path
                id="right-eye"
                d={showSleep ? EYE_PATHS.sleeping.right : eyes.right}
                fill={face}
              />
            </g>
          </g>
        </g>
      </svg>
    </motion.span>
  );
}

export function TravisFab({
  onClick,
  expression = "idle",
}: {
  onClick?: () => void;
  expression?: TravisExpression;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="travis-fab fixed bottom-24 right-4 z-40 flex flex-col items-center gap-1 rounded-full p-1 transition active:scale-95 [@media(hover:hover)]:hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--travis-green)] md:bottom-8 lg:bottom-7 lg:right-[22px]"
      aria-label="Open Travis assistant"
    >
      <Travis size={64} expression={expression} pose="hover" />
      <span className="travis-fab-label rounded-full bg-[var(--deep-forest)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--canvas)] lg:hidden">
        Travis
      </span>
    </button>
  );
}
