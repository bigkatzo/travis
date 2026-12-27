"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Official Travis hull (evenodd) from the brand kit: green body + ring. */
const HULL =
  "M64 19 C84.3 19 100.2 32.8 104.5 52.6 Q105 54.5 107.2 55.2 C117 58.8 123 64 123 70 C123 76.2 115.9 82.3 103.7 86 Q101.6 86.6 100.6 88.5 C93.4 102.5 80.6 110 64 110 C47.4 110 34.6 102.5 27.4 88.5 Q26.4 86.6 24.3 86 C12.1 82.3 5 76.2 5 70 C5 64 11 58.8 20.8 55.2 Q23 54.5 23.5 52.6 C27.8 32.8 43.7 19 64 19 Z M22.2 63 C16.1 65.5 13 68 13 70 C13 72.1 16.5 74.9 23.3 77.4 Q22 70 22.2 63 Z M105.8 63 C111.9 65.5 115 68 115 70 C115 72.1 111.5 74.9 104.7 77.4 Q106 70 105.8 63 Z";

const TRAVIS_GREEN = "#19C76B";
const DEEP_FOREST = "#073B30";

type Props = {
  size?: number;
  className?: string;
  label?: string;
};

function Spark({
  cx,
  cy,
  r = 3.2,
  variant,
  motion,
}: {
  cx: number;
  cy: number;
  r?: number;
  variant: "a" | "b" | "c";
  motion: boolean;
}) {
  return (
    <g
      className={cn(
        "dizzy-travis__spark",
        `dizzy-travis__spark--${variant}`,
        motion && "is-motion",
      )}
    >
      <path
        d={`M${cx} ${cy - r} L${cx + r * 0.28} ${cy - r * 0.28} L${cx + r} ${cy} L${cx + r * 0.28} ${cy + r * 0.28} L${cx} ${cy + r} L${cx - r * 0.28} ${cy + r * 0.28} L${cx - r} ${cy} L${cx - r * 0.28} ${cy - r * 0.28} Z`}
        fill={DEEP_FOREST}
      />
    </g>
  );
}

/**
 * Playful dizzy Travis for error pages: official green mark, spiral eyes,
 * tiny orbiting sparkles, gentle wobble (respects prefers-reduced-motion).
 */
export function DizzyTravis({
  size = 112,
  className,
  label = "Dizzy Travis",
}: Props) {
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduce(mq.matches);
    const onChange = () => setReduce(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const motion = !reduce;

  return (
    <span
      className={cn("dizzy-travis relative inline-flex select-none", className)}
      style={{ width: size, height: size * 1.08 }}
      role="img"
      aria-label={label}
    >
      <style>{`
        @keyframes dizzy-wobble {
          0%, 100% { transform: rotate(-18deg) translateY(0); }
          25% { transform: rotate(-11deg) translateY(-5px); }
          50% { transform: rotate(-22deg) translateY(-1px); }
          75% { transform: rotate(-14deg) translateY(-6px); }
        }
        @keyframes dizzy-spark-a {
          0%, 100% { transform: translate(0, 0) scale(0.9); opacity: 0.55; }
          50% { transform: translate(5px, -4px) scale(1.15); opacity: 1; }
        }
        @keyframes dizzy-spark-b {
          0%, 100% { transform: translate(0, 0) scale(0.85); opacity: 0.45; }
          50% { transform: translate(-6px, -3px) scale(1.12); opacity: 1; }
        }
        @keyframes dizzy-spark-c {
          0%, 100% { transform: translate(0, 0) scale(0.88); opacity: 0.5; }
          50% { transform: translate(3px, -5px) scale(1.18); opacity: 1; }
        }
        .dizzy-travis__body {
          transform-origin: 64px 72px;
          transform: rotate(-18deg);
        }
        .dizzy-travis__body.is-motion {
          animation: dizzy-wobble 3.6s ease-in-out infinite;
        }
        .dizzy-travis__spark.is-motion {
          transform-box: fill-box;
          transform-origin: center;
        }
        .dizzy-travis__spark--a.is-motion { animation: dizzy-spark-a 2.4s ease-in-out infinite; }
        .dizzy-travis__spark--b.is-motion { animation: dizzy-spark-b 2.8s ease-in-out infinite 0.35s; }
        .dizzy-travis__spark--c.is-motion { animation: dizzy-spark-c 2.2s ease-in-out infinite 0.7s; }
        @media (prefers-reduced-motion: reduce) {
          .dizzy-travis__body.is-motion,
          .dizzy-travis__spark.is-motion {
            animation: none !important;
          }
          .dizzy-travis__spark { opacity: 0.8; }
        }
      `}</style>

      <svg
        viewBox="8 0 112 128"
        width={size}
        height={size * 1.08}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden
        className="overflow-visible drop-shadow-[0_14px_28px_rgba(25,199,107,0.28)]"
      >
        {/* Tiny stars parked above the head with a soft float */}
        <Spark cx={64} cy={9} r={3.8} variant="a" motion={motion} />
        <Spark cx={88} cy={20} r={3} variant="b" motion={motion} />
        <Spark cx={40} cy={20} r={2.8} variant="c" motion={motion} />

        <g className={cn("dizzy-travis__body", motion && "is-motion")}>
          <path d={HULL} fill={TRAVIS_GREEN} fillRule="evenodd" />

          {/* Exact v1 spiral eyes, scaled ~1.4x around each center (stroke scales with them). */}
          <g fill="none" stroke={DEEP_FOREST} strokeLinecap="round" strokeLinejoin="round">
            <g transform="translate(50 56) scale(1.4) translate(-50 -56)">
              <path
                d="M44.5 52.5 C47.2 50.2 51.8 50.4 53.8 53.2 C55.6 55.8 54.2 59.2 51.2 60.4 C48.6 61.4 45.8 60.2 45.2 57.6 C44.8 55.8 46.2 54.4 48 54.6 C49.4 54.8 50.2 55.8 50 57"
                strokeWidth={2.4}
              />
            </g>
            <g transform="translate(78 56) scale(1.4) translate(-78 -56)">
              <path
                d="M72.5 52.5 C75.2 50.2 79.8 50.4 81.8 53.2 C83.6 55.8 82.2 59.2 79.2 60.4 C76.6 61.4 73.8 60.2 73.2 57.6 C72.8 55.8 74.2 54.4 76 54.6 C77.4 54.8 78.2 55.8 78 57"
                strokeWidth={2.4}
              />
            </g>
          </g>

          <circle cx={40} cy={68} r={1.6} fill={DEEP_FOREST} opacity={0.22} />
          <circle cx={88} cy={68} r={1.6} fill={DEEP_FOREST} opacity={0.22} />
        </g>
      </svg>
    </span>
  );
}
