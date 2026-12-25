"use client";

import { useId, useRef, type CSSProperties } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

const EASE = [0.16, 1, 0.3, 1] as const;
const EYE_COLOR = "#073B30";

type BotDesign = "voyager" | "explorer" | "alien";

/** Hull silhouettes from brand-kit SVGs (eyes drawn separately). */
const HULL: Record<BotDesign, string> = {
  voyager:
    "M64 19 C84.3 19 100.2 32.8 104.5 52.6 Q105 54.5 107.2 55.2 C117 58.8 123 64 123 70 C123 76.2 115.9 82.3 103.7 86 Q101.6 86.6 100.6 88.5 C93.4 102.5 80.6 110 64 110 C47.4 110 34.6 102.5 27.4 88.5 Q26.4 86.6 24.3 86 C12.1 82.3 5 76.2 5 70 C5 64 11 58.8 20.8 55.2 Q23 54.5 23.5 52.6 C27.8 32.8 43.7 19 64 19 Z M22.2 63 C16.1 65.5 13 68 13 70 C13 72.1 16.5 74.9 23.3 77.4 Q22 70 22.2 63 Z M105.8 63 C111.9 65.5 115 68 115 70 C115 72.1 111.5 74.9 104.7 77.4 Q106 70 105.8 63 Z",
  explorer:
    "M59 15 C62 12.5 66 12.5 69 15 L116 46 C121.5 49.5 122 54 116 56.5 C100 62.8 82 65 64 65 C46 65 28 62.8 12 56.5 C6 54 6.5 49.5 12 46 Z M27 66 C39 70 51 72 64 72 C77 72 89 70 101 66 C104.5 73 105 81 102 90 C96.5 104.5 83 114 64 114 C45 114 31.5 104.5 26 90 C23 81 23.5 73 27 66 Z",
  alien:
    "M64 35 C71 35 78 36.3 84 39 Q86 40 87.5 37.2 L94 25 C90.6 21.8 89.7 17 91.9 12.8 C95 6.7 102.5 4.8 108.2 8.4 C114 12 115.4 19.8 110.7 24.6 C108.1 27.4 104.2 29 100.2 28.2 L94.3 41.4 Q93.1 44 96 46.3 C106.2 55 112 67.8 112 82 C112 102.8 93.1 114 64 114 C34.9 114 16 102.8 16 82 C16 67.8 21.8 55 32 46.3 Q34.9 44 33.7 41.4 L27.8 28.2 C23.8 29 19.9 27.4 17.3 24.6 C12.6 19.8 14 12 19.8 8.4 C25.5 4.8 33 6.7 36.1 12.8 C38.3 17 37.4 21.8 34 25 L40.5 37.2 Q42 40 44 39 C50 36.3 57 35 64 35 Z",
};

/** Celebrating eye paths from brand-kit celebrating.svg for each design. */
const CELEBRATING_EYES: Record<BotDesign, { left: string; right: string }> = {
  voyager: {
    left: "M41 63 Q41 55 48 52 Q50 51 52 52 Q59 55 59 63 Q57 66 54 63 Q50 55 46 63 Q43 66 41 63 Z",
    right:
      "M69 63 Q69 55 76 52 Q78 51 80 52 Q87 55 87 63 Q85 66 82 63 Q78 55 74 63 Q71 66 69 63 Z",
  },
  explorer: {
    left: "M41.5 94.5 Q41.5 86.5 48.5 83.5 Q50.5 82.5 52.5 83.5 Q59.5 86.5 59.5 94.5 Q57.5 97.5 54.5 94.5 Q50.5 86.5 46.5 94.5 Q43.5 97.5 41.5 94.5 Z",
    right:
      "M68.5 94.5 Q68.5 86.5 75.5 83.5 Q77.5 82.5 79.5 83.5 Q86.5 86.5 86.5 94.5 Q84.5 97.5 81.5 94.5 Q77.5 86.5 73.5 94.5 Q70.5 97.5 68.5 94.5 Z",
  },
  alien: {
    left: "M41 78.5 Q41 70.5 48 67.5 Q50 66.5 52 67.5 Q59 70.5 59 78.5 Q57 81.5 54 78.5 Q50 70.5 46 78.5 Q43 81.5 41 78.5 Z",
    right:
      "M69 78.5 Q69 70.5 76 67.5 Q78 66.5 80 67.5 Q87 70.5 87 78.5 Q85 81.5 82 78.5 Q78 70.5 74 78.5 Q71 81.5 69 78.5 Z",
  },
};

const LABELS: Record<BotDesign, string> = {
  voyager: "Travis the Voyager",
  explorer: "Travis the Explorer",
  alien: "Travis the Alien",
};

type TravisBotProps = {
  design: BotDesign;
  color: string;
  size: number;
  className?: string;
  style?: CSSProperties;
};

/** Single Travis bot silhouette from brand-kit vectors, recolorable. */
export function TravisBot({ design, color, size, className, style }: TravisBotProps) {
  const uid = useId();
  const eyes = CELEBRATING_EYES[design];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      xmlns="http://www.w3.org/2000/svg"
      overflow="visible"
      className={cn("select-none", className)}
      style={style}
      role="img"
      aria-label={LABELS[design]}
    >
      <defs>
        <filter id={`${uid}-soft`} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="5" stdDeviation="4" floodColor="#073B30" floodOpacity="0.2" />
        </filter>
      </defs>
      <g filter={`url(#${uid}-soft)`}>
        <path d={HULL[design]} fill={color} fillRule="evenodd" />
        <path d={eyes.left} fill={EYE_COLOR} />
        <path d={eyes.right} fill={EYE_COLOR} />
      </g>
    </svg>
  );
}

type ClusterMember = {
  design: BotDesign;
  color: string;
  /** Desktop size in px; mobile scales via container. */
  size: number;
  /** Final left position as % of cluster width (bot center). */
  left: number;
  /** Final top offset in px (desktop); scales slightly on mobile via CSS. */
  top: number;
  /** Inward tilt — positive = clockwise. */
  rotate: number;
  zIndex: number;
  /** Extra spread on enter (px away from center) before converging. */
  spreadX: number;
  floatDelay: number;
  floatDuration: number;
};

/**
 * Everyone's bots coming together for the trip.
 * Design → color lock: Voyager green, Explorer yellow, Alien purple.
 * Extra companion Voyagers may use coral / sky blue at the edges.
 */
const CLUSTER: ClusterMember[] = [
  {
    design: "voyager",
    color: "#FF6B57", // coral companion
    size: 52,
    left: 8,
    top: 42,
    rotate: 16,
    zIndex: 1,
    spreadX: -48,
    floatDelay: 0.05,
    floatDuration: 4.6,
  },
  {
    design: "explorer",
    color: "#F5B731", // yellow
    size: 70,
    left: 20,
    top: 22,
    rotate: 11,
    zIndex: 3,
    spreadX: -36,
    floatDelay: 0.18,
    floatDuration: 4.1,
  },
  {
    design: "alien",
    color: "#8B6DFF", // purple
    size: 68,
    left: 34,
    top: 8,
    rotate: 6,
    zIndex: 5,
    spreadX: -22,
    floatDelay: 0.28,
    floatDuration: 4.4,
  },
  {
    design: "voyager",
    color: "#12C46A", // Travis green lead
    size: 108,
    left: 50,
    top: 0,
    rotate: -4,
    zIndex: 6,
    spreadX: 0,
    floatDelay: 0.12,
    floatDuration: 3.8,
  },
  {
    design: "explorer",
    color: "#F5B731", // yellow
    size: 72,
    left: 66,
    top: 8,
    rotate: -8,
    zIndex: 5,
    spreadX: 22,
    floatDelay: 0.22,
    floatDuration: 4.3,
  },
  {
    design: "alien",
    color: "#8B6DFF", // purple
    size: 66,
    left: 80,
    top: 24,
    rotate: -12,
    zIndex: 3,
    spreadX: 36,
    floatDelay: 0.14,
    floatDuration: 4.0,
  },
  {
    design: "voyager",
    color: "#3B9EFF", // sky companion
    size: 54,
    left: 92,
    top: 44,
    rotate: -16,
    zIndex: 1,
    spreadX: 48,
    floatDelay: 0.08,
    floatDuration: 4.7,
  },
];

type LandingBotGatheringProps = {
  className?: string;
};

export function LandingBotGathering({ className }: LandingBotGatheringProps) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-10% 0px" });
  const reduce = useReducedMotion();
  const gathered = reduce || inView;

  return (
    <div
      ref={ref}
      className={cn(
        "relative mx-auto h-[148px] w-full max-w-[min(100%,340px)] overflow-visible pt-2 sm:h-[172px] sm:max-w-[420px]",
        className,
      )}
      aria-hidden={false}
      role="img"
      aria-label="Travis bots gathering for the trip"
    >
      {CLUSTER.map((bot, i) => {
        const floatY = bot.size > 90 ? 10 : bot.size > 65 ? 8 : 6;
        const tiltNudge = bot.spreadX >= 0 ? -2 : 2;
        return (
          <motion.div
            key={`${bot.design}-${bot.color}-${i}`}
            className="absolute"
            style={{
              left: `${bot.left}%`,
              top: bot.top,
              zIndex: bot.zIndex,
              width: bot.size,
              height: bot.size,
              marginLeft: -bot.size / 2,
            }}
            initial={
              reduce
                ? false
                : {
                    opacity: 0,
                    x: bot.spreadX,
                    y: 18 + Math.abs(bot.spreadX) * 0.12,
                    scale: bot.spreadX === 0 ? 0.88 : 0.74,
                    rotate:
                      bot.rotate + (bot.spreadX === 0 ? 0 : bot.spreadX > 0 ? -10 : 10),
                  }
            }
            animate={
              gathered
                ? { opacity: 1, x: 0, y: 0, scale: 1, rotate: bot.rotate }
                : undefined
            }
            transition={
              reduce
                ? undefined
                : {
                    duration: 0.85,
                    ease: EASE,
                    delay: 0.05 * i,
                  }
            }
          >
            <motion.div
              animate={
                reduce || !gathered
                  ? undefined
                  : {
                      y: [0, -floatY, 0],
                      rotate: [0, tiltNudge, 0],
                    }
              }
              transition={
                reduce || !gathered
                  ? undefined
                  : {
                      duration: bot.floatDuration,
                      ease: "easeInOut",
                      delay: 0.7 + bot.floatDelay,
                      repeat: Infinity,
                    }
              }
            >
              <TravisBot design={bot.design} color={bot.color} size={bot.size} />
            </motion.div>
          </motion.div>
        );
      })}
    </div>
  );
}

/** Alias for callers that prefer the cluster naming. */
export const TravisBotCluster = LandingBotGathering;
