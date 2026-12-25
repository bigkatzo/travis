"use client";

import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

export type DestinationVariant = "ski" | "beach" | "forest" | "city";

/** Flip to `true` to re-enable destination washes + silhouettes on the landing page. */
export const SHOW_DESTINATION_SILHOUETTES = false;

const DRIFT: Record<DestinationVariant, { x: number[]; duration: number }> = {
  ski: { x: [0, 10, 0], duration: 28 },
  beach: { x: [0, -12, 0], duration: 32 },
  forest: { x: [0, 8, 0], duration: 36 },
  city: { x: [0, -9, 0], duration: 30 },
};

/** Whisper-quiet edge silhouettes — GPU-friendly drift, never blocks interaction. */
export function DestinationSilhouette({
  variant,
  className,
}: {
  variant: DestinationVariant;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const drift = DRIFT[variant];

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0 z-0 select-none overflow-hidden",
        className,
      )}
      aria-hidden
    >
      <motion.div
        className="w-[120%] -translate-x-[10%]"
        animate={reduce ? undefined : { x: drift.x }}
        transition={
          reduce
            ? undefined
            : { duration: drift.duration, repeat: Infinity, ease: "easeInOut" }
        }
      >
        {variant === "ski" ? <SkiSvg /> : null}
        {variant === "beach" ? <BeachSvg /> : null}
        {variant === "forest" ? <ForestSvg /> : null}
        {variant === "city" ? <CitySvg /> : null}
      </motion.div>
    </div>
  );
}

/** Soft pastel wash + optional corner sun for destination bands. */
export function DestinationWash({
  variant,
  className,
}: {
  variant: DestinationVariant;
  className?: string;
}) {
  const washes: Record<DestinationVariant, string> = {
    ski: "linear-gradient(180deg, #E8F2FF 0%, #F4F8FC 42%, #FFFFFF 100%)",
    beach: "linear-gradient(180deg, #E6F7F4 0%, #F3FAF8 45%, #FFFFFF 100%)",
    forest: "linear-gradient(180deg, #E8F7EE 0%, #F4FBF6 45%, #FFFFFF 100%)",
    city: "linear-gradient(180deg, #F0EBFF 0%, #F7F4FC 45%, #FFFFFF 100%)",
  };

  return (
    <div className={cn("pointer-events-none absolute inset-0 z-0", className)} aria-hidden>
      <div className="absolute inset-0" style={{ background: washes[variant] }} />
      {variant === "beach" ? (
        <div
          className="absolute -right-[8%] -top-[12%] h-[42%] w-[42%] rounded-full opacity-50"
          style={{
            background:
              "radial-gradient(circle, rgba(253,224,171,0.45) 0%, rgba(253,224,171,0) 68%)",
          }}
        />
      ) : null}
      <DestinationSilhouette variant={variant} />
    </div>
  );
}

function SkiSvg() {
  return (
    <svg viewBox="0 0 1440 220" className="block h-[min(22vw,180px)] w-full" preserveAspectRatio="xMidYMax slice">
      {/* Back ridge */}
      <path
        d="M0 220 V148 C180 118 280 92 420 108 C560 124 640 70 780 88 C920 106 1020 58 1180 78 C1280 90 1360 120 1440 132 V220 Z"
        fill="#93C5FD"
        fillOpacity="0.08"
      />
      {/* Mid ridge */}
      <path
        d="M0 220 V168 C160 142 260 128 400 146 C540 164 620 112 760 128 C900 144 1000 108 1160 126 C1280 140 1360 158 1440 168 V220 Z"
        fill="#60A5FA"
        fillOpacity="0.13"
      />
      {/* Front ridge */}
      <path
        d="M0 220 V186 C140 170 240 164 380 178 C520 192 600 156 740 168 C880 180 980 158 1140 172 C1280 184 1360 192 1440 196 V220 Z"
        fill="#60A5FA"
        fillOpacity="0.18"
      />
    </svg>
  );
}

function BeachSvg() {
  return (
    <svg viewBox="0 0 1440 160" className="block h-[min(18vw,140px)] w-full" preserveAspectRatio="xMidYMax slice">
      <path
        d="M0 160 V92 C120 78 240 108 360 96 C480 84 600 58 720 72 C840 86 960 110 1080 98 C1200 86 1320 64 1440 78 V160 Z"
        fill="#5EEAD4"
        fillOpacity="0.08"
      />
      <path
        d="M0 160 V108 C140 96 260 120 400 112 C540 104 660 82 800 94 C940 106 1060 124 1200 114 C1320 106 1380 98 1440 104 V160 Z"
        fill="#2DD4BF"
        fillOpacity="0.13"
      />
      <path
        d="M0 160 V126 C160 118 280 136 420 130 C560 124 700 112 840 120 C980 128 1120 140 1260 134 C1360 130 1400 126 1440 128 V160 Z"
        fill="#2DD4BF"
        fillOpacity="0.18"
      />
    </svg>
  );
}

function ForestSvg() {
  return (
    <svg viewBox="0 0 1440 200" className="block h-[min(20vw,160px)] w-full" preserveAspectRatio="xMidYMax slice">
      {/* Far hills */}
      <path
        d="M0 200 V130 C160 112 300 96 460 118 C620 140 740 100 900 116 C1060 132 1200 108 1440 124 V200 Z"
        fill="#34D399"
        fillOpacity="0.08"
      />
      {/* Near hills */}
      <path
        d="M0 200 V150 C180 136 320 128 480 146 C640 164 780 132 940 148 C1100 164 1260 148 1440 158 V200 Z"
        fill="#19C76B"
        fillOpacity="0.13"
      />
      {/* Conifer treeline — denser at edges, dips in center */}
      <g fill="#19C76B" fillOpacity="0.17">
        {[
          [18, 128, 22],
          [48, 122, 26],
          [82, 130, 20],
          [112, 124, 24],
          [148, 132, 18],
          [178, 126, 22],
          [210, 134, 16],
          [238, 128, 20],
          [1180, 130, 18],
          [1210, 124, 22],
          [1244, 132, 16],
          [1272, 126, 24],
          [1308, 134, 18],
          [1338, 128, 22],
          [1372, 122, 26],
          [1408, 130, 20],
          [280, 140, 14],
          [320, 144, 12],
          [1080, 142, 12],
          [1120, 138, 14],
          [360, 148, 10],
          [1040, 146, 10],
        ].map(([x, y, h], i) => (
          <path
            key={`tree-${i}`}
            d={`M${x} ${y + h} L${x + h * 0.55} ${y} L${x + h * 1.1} ${y + h} Z`}
          />
        ))}
      </g>
    </svg>
  );
}

function CitySvg() {
  return (
    <svg viewBox="0 0 1440 180" className="block h-[min(18vw,150px)] w-full" preserveAspectRatio="xMidYMax slice">
      {/* Back skyline */}
      <g fill="#A78BFA" fillOpacity="0.08">
        <rect x="40" y="88" width="54" height="92" rx="8" />
        <rect x="110" y="62" width="70" height="118" rx="9" />
        <rect x="196" y="96" width="48" height="84" rx="7" />
        <rect x="320" y="74" width="62" height="106" rx="8" />
        <rect x="400" y="50" width="80" height="130" rx="10" />
        <rect x="500" y="90" width="44" height="90" rx="7" />
        <rect x="620" y="68" width="58" height="112" rx="8" />
        <rect x="700" y="42" width="76" height="138" rx="10" />
        <rect x="800" y="86" width="50" height="94" rx="7" />
        <rect x="920" y="58" width="68" height="122" rx="9" />
        <rect x="1010" y="78" width="56" height="102" rx="8" />
        <rect x="1140" y="48" width="74" height="132" rx="10" />
        <rect x="1240" y="84" width="52" height="96" rx="7" />
        <rect x="1320" y="66" width="64" height="114" rx="8" />
      </g>
      {/* Front skyline */}
      <g fill="#8B5CF6" fillOpacity="0.15">
        <rect x="70" y="108" width="46" height="72" rx="7" />
        <rect x="150" y="86" width="58" height="94" rx="8" />
        <rect x="260" y="116" width="40" height="64" rx="6" />
        <rect x="360" y="96" width="52" height="84" rx="7" />
        <rect x="440" y="74" width="66" height="106" rx="8" />
        <rect x="560" y="110" width="42" height="70" rx="6" />
        <rect x="660" y="90" width="54" height="90" rx="7" />
        <rect x="760" y="68" width="62" height="112" rx="8" />
        <rect x="880" y="102" width="48" height="78" rx="7" />
        <rect x="980" y="82" width="56" height="98" rx="8" />
        <rect x="1100" y="94" width="50" height="86" rx="7" />
        <rect x="1200" y="72" width="64" height="108" rx="8" />
        <rect x="1300" y="100" width="44" height="80" rx="6" />
      </g>
    </svg>
  );
}
