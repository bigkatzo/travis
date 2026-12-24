"use client";

import { cn } from "@/lib/utils";

type MotifProps = {
  className?: string;
  tone?: "light" | "dark" | "brand";
};

function tones(tone: MotifProps["tone"] = "brand") {
  if (tone === "light") {
    return { fill: "rgba(246,245,239,0.92)", accent: "#FFDA55", mid: "rgba(246,245,239,0.55)", line: "rgba(246,245,239,0.75)" };
  }
  if (tone === "dark") {
    return { fill: "#073B30", accent: "#19C76B", mid: "#0a4a3c", line: "#073B30" };
  }
  return { fill: "#19C76B", accent: "#FFDA55", mid: "#0d6b4a", line: "#073B30" };
}

/** Classic palm — tall trunk, arching fronds. */
export function PalmTree({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg
      viewBox="0 0 100 140"
      className={cn("overflow-visible", className)}
      aria-hidden
      fill="none"
    >
      <path
        d="M48 136 C48 100 50 78 52 58"
        stroke={c.mid}
        strokeWidth="7"
        strokeLinecap="round"
      />
      {/* Fronds */}
      <path
        d="M52 58 C34 54 14 44 8 28 C28 34 42 46 52 58"
        fill={c.fill}
      />
      <path
        d="M52 58 C70 52 90 40 96 24 C78 32 64 46 52 58"
        fill={c.fill}
      />
      <path
        d="M52 60 C36 68 16 78 10 94 C28 86 42 72 52 60"
        fill={c.fill}
        opacity="0.9"
      />
      <path
        d="M52 60 C68 66 88 78 94 96 C78 86 64 72 52 60"
        fill={c.fill}
        opacity="0.92"
      />
      <path
        d="M52 56 C44 40 40 22 44 10 C50 24 52 40 52 56"
        fill={c.fill}
      />
      <circle cx="52" cy="58" r="4.5" fill={c.accent} />
      {/* Coconuts under crown */}
      <circle cx="46" cy="66" r="4" fill={c.mid} />
      <circle cx="56" cy="68" r="3.5" fill={c.mid} />
    </svg>
  );
}

/** Coconut pair. */
export function Coconut({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 64 64" className={cn("overflow-visible", className)} aria-hidden>
      <ellipse cx="26" cy="38" rx="15" ry="17" fill={c.mid} />
      <ellipse cx="40" cy="34" rx="14" ry="16" fill={c.fill} />
      <ellipse cx="36" cy="28" rx="6" ry="4" fill={c.accent} opacity="0.85" />
      <circle cx="22" cy="32" r="1.8" fill={c.accent} opacity="0.75" />
      <circle cx="28" cy="28" r="1.5" fill={c.accent} opacity="0.7" />
      <circle cx="20" cy="40" r="1.3" fill={c.accent} opacity="0.55" />
    </svg>
  );
}

/** Mountain range with snow caps. */
export function Mountains({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 200 100" className={cn("overflow-visible", className)} aria-hidden>
      <path d="M0 100 L44 42 L68 62 L108 16 L156 72 L200 40 V100 Z" fill={c.mid} opacity="0.5" />
      <path d="M0 100 L56 50 L84 72 L126 26 L200 80 V100 Z" fill={c.fill} />
      <path d="M108 16 L120 34 L126 26 L138 44 L108 16 Z" fill={c.accent} />
      <path d="M56 50 L66 60 L72 54 L78 62 L56 50 Z" fill={c.accent} opacity="0.85" />
    </svg>
  );
}

/** Crossed skis with tips — readable at small sizes. */
export function SkiMark({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 80 80" className={cn("overflow-visible", className)} aria-hidden>
      <circle cx="40" cy="40" r="32" fill={c.mid} opacity="0.15" />
      {/* Left ski */}
      <path
        d="M22 62 C26 48 32 28 38 16"
        stroke={c.fill}
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path d="M34 14 L42 16 L38 22 Z" fill={c.fill} />
      {/* Right ski */}
      <path
        d="M58 62 C54 48 48 28 42 16"
        stroke={c.fill}
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path d="M46 14 L38 16 L42 22 Z" fill={c.fill} />
      {/* Bindings */}
      <path d="M30 42 H50" stroke={c.accent} strokeWidth="4" strokeLinecap="round" />
      <path d="M32 50 H48" stroke={c.accent} strokeWidth="3" strokeLinecap="round" opacity="0.7" />
      {/* Snow dots */}
      <circle cx="18" cy="22" r="2.2" fill={c.accent} />
      <circle cx="62" cy="20" r="1.8" fill={c.accent} opacity="0.85" />
      <circle cx="54" cy="66" r="2" fill={c.accent} opacity="0.7" />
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
        opacity="0.7"
      />
      <path d="M220 30 L236 36 L220 46 L224 36 Z" fill={c.accent} />
    </svg>
  );
}

/** Suitcase with handle — journey start. */
export function Suitcase({ className, tone = "brand" }: MotifProps) {
  const c = tones(tone);
  return (
    <svg viewBox="0 0 64 64" className={cn("overflow-visible", className)} aria-hidden>
      <path
        d="M24 22 V17 A8 8 0 0 1 40 17 V22"
        stroke={c.mid}
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <rect x="10" y="22" width="44" height="32" rx="9" fill={c.fill} />
      <rect x="10" y="34" width="44" height="4" fill={c.mid} opacity="0.45" />
      <rect x="28" y="36" width="8" height="10" rx="2" fill={c.accent} />
      <circle cx="18" cy="48" r="2" fill={c.accent} opacity="0.7" />
      <circle cx="46" cy="48" r="2" fill={c.accent} opacity="0.7" />
    </svg>
  );
}
