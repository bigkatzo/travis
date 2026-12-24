"use client";

import { cn } from "@/lib/utils";

type MotifProps = {
  className?: string;
  tone?: "light" | "dark" | "brand";
};

function tones(tone: MotifProps["tone"] = "brand") {
  if (tone === "light") {
    return {
      fill: "#F6F5EF",
      accent: "#FFDA55",
      mid: "#D4E8DC",
      deep: "#041f19",
      husk: "#C9A86C",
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
    husk: "#8B6914",
    huskDark: "#5C4510",
  };
}

/**
 * Palm tree — curved trunk, long drooping fronds, coconuts at the crown.
 * Reads as a palm at small and large sizes.
 */
export function PalmTree({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 120 160" className={cn("overflow-visible", className)} aria-hidden>
      {/* Trunk — S-curve */}
      <path
        d="M62 156 C58 130 48 108 52 82 C55 62 68 52 70 40"
        fill="none"
        stroke={c.deep}
        strokeWidth="10"
        strokeLinecap="round"
      />
      <path
        d="M62 156 C58 130 48 108 52 82 C55 62 68 52 70 40"
        fill="none"
        stroke={c.mid}
        strokeWidth="5"
        strokeLinecap="round"
        opacity="0.55"
      />
      {/* Coconuts at crown */}
      <ellipse cx="64" cy="48" rx="7" ry="8" fill={c.husk} />
      <ellipse cx="74" cy="50" rx="6.5" ry="7.5" fill={c.huskDark} />
      <ellipse cx="56" cy="52" rx="6" ry="7" fill={c.huskDark} />
      {/* Drooping fronds — long ribbons, not petals */}
      <path
        d="M70 42 C48 38 22 48 8 72 C28 62 50 52 70 44"
        fill={c.fill}
      />
      <path
        d="M70 42 C92 36 112 42 118 64 C100 54 84 46 70 44"
        fill={c.fill}
      />
      <path
        d="M68 46 C42 56 18 78 10 108 C32 90 52 68 68 50"
        fill={c.mid}
      />
      <path
        d="M72 46 C96 54 114 74 116 104 C98 86 84 66 72 50"
        fill={c.mid}
      />
      <path
        d="M70 40 C58 22 42 8 28 4 C48 14 62 28 70 42"
        fill={c.fill}
      />
      <path
        d="M70 40 C84 20 102 8 116 6 C98 16 82 28 70 42"
        fill={c.fill}
        opacity="0.92"
      />
      {/* Midrib lines for frond clarity */}
      <path d="M70 44 C40 54 22 70 12 88" stroke={c.deep} strokeWidth="1.2" opacity="0.35" fill="none" />
      <path d="M70 44 C98 52 110 68 114 88" stroke={c.deep} strokeWidth="1.2" opacity="0.35" fill="none" />
    </svg>
  );
}

/**
 * Coconut — husk texture + three “face” pores so it reads instantly.
 */
export function Coconut({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 72 72" className={cn("overflow-visible", className)} aria-hidden>
      <ellipse cx="36" cy="40" rx="24" ry="26" fill={c.husk} />
      <ellipse cx="36" cy="40" rx="24" ry="26" fill="none" stroke={c.huskDark} strokeWidth="3" />
      {/* Fiber arcs */}
      <path d="M18 32 C28 28 36 30 44 26" stroke={c.huskDark} strokeWidth="2" fill="none" opacity="0.55" />
      <path d="M20 48 C30 44 42 46 52 42" stroke={c.huskDark} strokeWidth="2" fill="none" opacity="0.45" />
      <path d="M22 38 C32 36 40 38 50 34" stroke={c.huskDark} strokeWidth="1.5" fill="none" opacity="0.4" />
      {/* Three pores — classic coconut face */}
      <circle cx="30" cy="34" r="2.8" fill={c.deep} />
      <circle cx="42" cy="34" r="2.8" fill={c.deep} />
      <circle cx="36" cy="44" r="2.8" fill={c.deep} />
      {/* Shine */}
      <ellipse cx="26" cy="28" rx="6" ry="4" fill={c.accent} opacity="0.35" />
    </svg>
  );
}

/** Mountain range — sharp peaks, clear snow caps. */
export function Mountains({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 220 110" className={cn("overflow-visible", className)} aria-hidden>
      {/* Back range */}
      <path
        d="M0 110 L36 58 L58 78 L98 28 L132 62 L168 40 L220 88 V110 Z"
        fill={c.mid}
        opacity="0.55"
      />
      {/* Front peaks */}
      <path d="M0 110 L48 52 L78 78 L120 22 L170 78 L220 48 V110 Z" fill={c.fill} />
      {/* Snow caps */}
      <path d="M120 22 L132 40 L120 36 L108 42 Z" fill={c.accent} />
      <path d="M48 52 L58 64 L48 60 L40 66 Z" fill={c.accent} opacity="0.9" />
      <path d="M168 40 L178 52 L168 48 L160 54 Z" fill={c.accent} opacity="0.75" />
      {/* Ridge lines */}
      <path d="M120 36 L150 78" stroke={c.deep} strokeWidth="1.5" opacity="0.25" fill="none" />
      <path d="M48 60 L70 78" stroke={c.deep} strokeWidth="1.2" opacity="0.2" fill="none" />
    </svg>
  );
}

/**
 * Crossed skis + poles — X layout with tip curls, bindings, and baskets.
 * Intentionally not an “A”: skis cross mid-shaft and keep separate tip curls.
 */
export function SkiMark({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 120 120" className={cn("overflow-visible", className)} aria-hidden>
      {/* Soft snow */}
      <ellipse cx="60" cy="108" rx="42" ry="8" fill={c.mid} opacity="0.22" />

      {/* Pole left — behind skis */}
      <path d="M22 98 L38 22" stroke={c.deep} strokeWidth="2.8" strokeLinecap="round" />
      <ellipse cx="24" cy="94" rx="7" ry="3.5" fill="none" stroke={c.accent} strokeWidth="2.2" />
      <circle cx="38" cy="22" r="3.2" fill={c.accent} />

      {/* Pole right — behind skis */}
      <path d="M98 98 L82 22" stroke={c.deep} strokeWidth="2.8" strokeLinecap="round" />
      <ellipse cx="96" cy="94" rx="7" ry="3.5" fill="none" stroke={c.accent} strokeWidth="2.2" />
      <circle cx="82" cy="22" r="3.2" fill={c.accent} />

      {/* Ski A: bottom-left → top-right, with tip curl at top */}
      <path
        d="M26 96 L78 28"
        fill="none"
        stroke={c.fill}
        strokeWidth="8"
        strokeLinecap="round"
      />
      {/* Tip curl (reads as ski tip, not peak join) */}
      <path
        d="M78 28 C86 18 96 20 94 30"
        fill="none"
        stroke={c.fill}
        strokeWidth="7"
        strokeLinecap="round"
      />
      {/* Binding on ski A */}
      <rect
        x="44"
        y="58"
        width="18"
        height="9"
        rx="2"
        fill={c.accent}
        transform="rotate(-38 53 62.5)"
      />

      {/* Ski B: bottom-right → top-left, with tip curl at top */}
      <path
        d="M94 96 L42 28"
        fill="none"
        stroke={c.fill}
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d="M42 28 C34 18 24 20 26 30"
        fill="none"
        stroke={c.fill}
        strokeWidth="7"
        strokeLinecap="round"
      />
      {/* Binding on ski B */}
      <rect
        x="58"
        y="58"
        width="18"
        height="9"
        rx="2"
        fill={c.accent}
        transform="rotate(38 67 62.5)"
      />

      {/* Snow dots */}
      <circle cx="16" cy="40" r="2.2" fill={c.accent} />
      <circle cx="104" cy="44" r="2" fill={c.accent} opacity="0.85" />
      <circle cx="30" cy="18" r="1.6" fill={c.accent} opacity="0.7" />
      <circle cx="90" cy="16" r="1.8" fill={c.accent} opacity="0.75" />
    </svg>
  );
}

/** Soft plane trail / contrail arc. */
export function FlightTrail({ className, tone = "light" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 240 80" className={cn("overflow-visible", className)} aria-hidden fill="none">
      <path
        d="M8 62 C60 12 120 8 180 28 C200 36 220 40 232 38"
        stroke={c.fill}
        strokeWidth="2.5"
        strokeDasharray="2 10"
        strokeLinecap="round"
        opacity="0.75"
      />
      <path d="M218 28 L238 36 L218 48 L224 36 Z" fill={c.accent} />
    </svg>
  );
}

/** Soft dune / ground blob for section composition. */
export function GroundBlob({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 400 80" className={cn("overflow-visible", className)} aria-hidden preserveAspectRatio="none">
      <path
        d="M0 80 C60 30 120 20 200 36 C280 52 340 28 400 44 V80 Z"
        fill={c.fill}
        opacity="0.18"
      />
      <path
        d="M0 80 C80 48 160 40 240 52 C300 60 360 44 400 56 V80 Z"
        fill={c.mid}
        opacity="0.22"
      />
    </svg>
  );
}
