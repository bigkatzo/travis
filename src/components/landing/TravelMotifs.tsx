"use client";

import { useId } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/** Keep in sync with HeroVoyager fly-in duration. */
const VOYAGER_INTRO_DURATION = 1.25;

type MotifProps = {
  className?: string;
  tone?: "light" | "dark" | "brand";
};

type FlightTrailProps = MotifProps & {
  /** Draw the dashed path in sync with the hero UFO intro. */
  animateDraw?: boolean;
};

function tones(tone: MotifProps["tone"] = "brand") {
  if (tone === "light") {
    return {
      fill: "rgba(246,245,239,0.88)",
      accent: "#FFDA55",
      mid: "rgba(212,232,220,0.55)",
      deep: "rgba(4,31,25,0.55)",
      husk: "#C4A574",
      huskDark: "#8B6914",
    };
  }
  if (tone === "dark") {
    return {
      fill: "#073B30",
      accent: "#19C76B",
      mid: "#0a4a3c",
      deep: "#041f19",
      husk: "#3d2e1a",
      huskDark: "#2a1f12",
    };
  }
  return {
    fill: "#19C76B",
    accent: "#FFDA55",
    mid: "#0d6b4a",
    deep: "#073B30",
    husk: "#A67C3D",
    huskDark: "#6B4F24",
  };
}

/** Premium palm — layered fronds, soft trunk shading, no sticker outline. */
export function PalmTree({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  const uid = useId();
  const trunk = `${uid}-trunk`;
  const frond = `${uid}-frond`;
  return (
    <svg viewBox="0 0 120 160" className={cn("overflow-visible", className)} aria-hidden>
      <defs>
        <linearGradient id={trunk} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={c.mid} />
          <stop offset="100%" stopColor={c.deep} />
        </linearGradient>
        <linearGradient id={frond} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c.fill} />
          <stop offset="100%" stopColor={c.mid} />
        </linearGradient>
      </defs>
      <path
        d="M62 156 C58 128 50 106 54 80 C57 60 68 50 70 38"
        fill="none"
        stroke={`url(#${trunk})`}
        strokeWidth="11"
        strokeLinecap="round"
      />
      <ellipse cx="64" cy="46" rx="6" ry="7" fill={c.husk} opacity="0.9" />
      <ellipse cx="73" cy="48" rx="5.5" ry="6.5" fill={c.huskDark} opacity="0.85" />
      <path d="M70 40 C46 34 18 48 6 78 C30 64 52 50 70 42" fill={`url(#${frond})`} />
      <path d="M70 40 C94 32 114 42 118 70 C98 58 84 46 70 42" fill={`url(#${frond})`} opacity="0.95" />
      <path d="M68 44 C40 58 16 84 8 116 C34 94 54 68 68 48" fill={c.mid} opacity="0.85" />
      <path d="M72 44 C98 56 116 80 118 112 C96 92 84 66 72 48" fill={c.mid} opacity="0.8" />
      <path d="M70 38 C56 18 38 6 22 2 C46 14 62 28 70 40" fill={c.fill} opacity="0.9" />
      <path d="M70 38 C86 16 106 6 118 4 C98 14 82 28 70 40" fill={c.fill} opacity="0.88" />
    </svg>
  );
}

/** Coconut husk — fiber texture, soft highlight. No cartoon face. */
export function Coconut({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  const uid = useId();
  const grad = `${uid}-coco`;
  return (
    <svg viewBox="0 0 72 72" className={cn("overflow-visible", className)} aria-hidden>
      <defs>
        <radialGradient id={grad} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor={c.husk} />
          <stop offset="70%" stopColor={c.huskDark} />
          <stop offset="100%" stopColor="#4A3418" />
        </radialGradient>
      </defs>
      <ellipse cx="36" cy="40" rx="23" ry="25" fill={`url(#${grad})`} />
      <path d="M18 34 C28 30 38 32 48 28" stroke="#5C4510" strokeWidth="1.6" fill="none" opacity="0.35" />
      <path d="M20 46 C32 42 42 44 52 40" stroke="#5C4510" strokeWidth="1.4" fill="none" opacity="0.28" />
      <ellipse cx="26" cy="30" rx="7" ry="4.5" fill="#F6F5EF" opacity="0.18" />
    </svg>
  );
}

/** Mountain range with soft depth and snow. */
export function Mountains({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  const uid = useId();
  const front = `${uid}-mtn`;
  return (
    <svg viewBox="0 0 220 110" className={cn("overflow-visible", className)} aria-hidden>
      <defs>
        <linearGradient id={front} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c.fill} />
          <stop offset="100%" stopColor={c.mid} />
        </linearGradient>
      </defs>
      <path
        d="M0 110 L36 58 L58 78 L98 28 L132 62 L168 40 L220 88 V110 Z"
        fill={c.mid}
        opacity="0.45"
      />
      <path d="M0 110 L48 52 L78 78 L120 22 L170 78 L220 48 V110 Z" fill={`url(#${front})`} />
      <path d="M120 22 L134 42 L120 38 L106 44 Z" fill={c.accent} opacity="0.95" />
      <path d="M48 52 L60 66 L48 62 L38 68 Z" fill={c.accent} opacity="0.85" />
      <path d="M168 40 L180 54 L168 50 L158 56 Z" fill={c.accent} opacity="0.7" />
    </svg>
  );
}

/** Crossed skis — soft snow, refined tips. */
export function SkiMark({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 120 120" className={cn("overflow-visible", className)} aria-hidden>
      <ellipse cx="60" cy="108" rx="40" ry="7" fill={c.mid} opacity="0.2" />
      <path d="M24 96 L40 24" stroke={c.deep} strokeWidth="2.4" strokeLinecap="round" opacity="0.7" />
      <path d="M96 96 L80 24" stroke={c.deep} strokeWidth="2.4" strokeLinecap="round" opacity="0.7" />
      <ellipse cx="26" cy="92" rx="6" ry="3" fill="none" stroke={c.accent} strokeWidth="2" />
      <ellipse cx="94" cy="92" rx="6" ry="3" fill="none" stroke={c.accent} strokeWidth="2" />
      <path d="M28 94 L76 30" fill="none" stroke={c.fill} strokeWidth="7.5" strokeLinecap="round" />
      <path d="M76 30 C84 20 94 22 92 32" fill="none" stroke={c.fill} strokeWidth="6.5" strokeLinecap="round" />
      <path d="M92 94 L44 30" fill="none" stroke={c.fill} strokeWidth="7.5" strokeLinecap="round" />
      <path d="M44 30 C36 20 26 22 28 32" fill="none" stroke={c.fill} strokeWidth="6.5" strokeLinecap="round" />
      <rect x="44" y="58" width="16" height="8" rx="2" fill={c.accent} transform="rotate(-36 52 62)" />
      <rect x="58" y="58" width="16" height="8" rx="2" fill={c.accent} transform="rotate(36 66 62)" />
    </svg>
  );
}

export function FlightTrail({ className, tone = "light", animateDraw = false }: FlightTrailProps) {
  const c = tones(tone);
  const reduce = useReducedMotion();
  const draw = animateDraw && !reduce;
  const uid = useId();
  const clipId = `${uid}-trail-clip`;
  // Approximate path length for stroke-dashoffset draw-in of the dashed trail.
  const pathLen = 290;

  return (
    <svg viewBox="0 0 240 80" className={cn("overflow-visible", className)} aria-hidden fill="none">
      <defs>
        <clipPath id={clipId}>
          <motion.rect
            x="0"
            y="0"
            height="80"
            initial={draw ? { width: 0 } : false}
            animate={{ width: 240 }}
            transition={
              draw
                ? { duration: VOYAGER_INTRO_DURATION, ease: [0.16, 1, 0.3, 1] }
                : { duration: 0 }
            }
          />
        </clipPath>
      </defs>
      <g clipPath={draw ? `url(#${clipId})` : undefined}>
        <motion.path
          d="M8 62 C60 12 120 8 180 28 C200 36 220 40 232 38"
          stroke={c.fill}
          strokeWidth="2"
          strokeDasharray="2 10"
          strokeLinecap="round"
          opacity={0.55}
          initial={draw ? { strokeDashoffset: pathLen } : false}
          animate={{ strokeDashoffset: 0 }}
          transition={
            draw
              ? { duration: VOYAGER_INTRO_DURATION, ease: [0.16, 1, 0.3, 1] }
              : { duration: 0 }
          }
        />
      </g>
      <motion.path
        d="M218 28 L236 36 L218 46 L224 36 Z"
        fill={c.accent}
        initial={draw ? { opacity: 0, scale: 0.6 } : false}
        animate={{ opacity: 0.9, scale: 1 }}
        transition={
          draw
            ? { duration: 0.28, delay: VOYAGER_INTRO_DURATION * 0.82, ease: [0.16, 1, 0.3, 1] }
            : { duration: 0 }
        }
        style={{ transformOrigin: "224px 36px" }}
      />
    </svg>
  );
}

/** Soft horizon atmosphere for section backgrounds — not a sticker. */
export function HorizonGlow({
  className,
  variant = "green",
}: {
  className?: string;
  variant?: "green" | "sky" | "forest" | "sun";
}) {
  const bg =
    variant === "sky"
      ? "radial-gradient(ellipse 80% 60% at 70% 20%, rgba(101,184,245,0.35), transparent 60%), radial-gradient(ellipse 50% 40% at 20% 80%, rgba(25,199,107,0.12), transparent 55%)"
      : variant === "forest"
        ? "radial-gradient(ellipse 70% 50% at 50% 0%, rgba(25,199,107,0.28), transparent 65%), radial-gradient(ellipse 40% 35% at 90% 70%, rgba(255,218,85,0.12), transparent 50%)"
        : variant === "sun"
          ? "radial-gradient(ellipse 60% 45% at 80% 15%, rgba(255,218,85,0.28), transparent 55%), radial-gradient(ellipse 50% 40% at 10% 90%, rgba(25,199,107,0.15), transparent 50%)"
          : "radial-gradient(ellipse 70% 55% at 30% 10%, rgba(25,199,107,0.2), transparent 60%), radial-gradient(ellipse 45% 35% at 90% 85%, rgba(101,184,245,0.14), transparent 55%)";

  return (
    <div className={cn("pointer-events-none absolute inset-0", className)} style={{ background: bg }} aria-hidden />
  );
}
