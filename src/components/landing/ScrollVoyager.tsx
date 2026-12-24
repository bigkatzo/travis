"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import type { VoyagerExpression, VoyagerPose } from "@/lib/types";

const STAGES: Array<{ expression: VoyagerExpression; pose: VoyagerPose }> = [
  { expression: "idle", pose: "lift-off" },
  { expression: "thinking", pose: "cruise" },
  { expression: "searching", pose: "bank" },
  { expression: "found", pose: "hover" },
  { expression: "celebrating", pose: "lift-off" },
  { expression: "waiting", pose: "cruise" },
  { expression: "idle", pose: "hover" },
];

/** Fixed-side UFO that banks through the page as you scroll. Hidden on small screens. */
export function ScrollVoyager() {
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const smooth = useSpring(scrollYProgress, { stiffness: 70, damping: 26, mass: 0.45 });
  const y = useTransform(smooth, [0, 1], ["10vh", "82vh"]);
  const x = useTransform(smooth, [0, 0.18, 0.4, 0.65, 0.85, 1], ["3vw", "7vw", "1vw", "8vw", "2vw", "5vw"]);
  const rotate = useTransform(smooth, [0, 0.2, 0.45, 0.7, 1], [-4, -22, -6, -24, -10]);
  const scale = useTransform(smooth, [0, 0.5, 1], [0.92, 1.05, 0.95]);
  const [stage, setStage] = useState(0);

  useEffect(() => {
    if (reduce) return;
    return smooth.on("change", (v) => {
      const clamped = Math.max(0, Math.min(1, v));
      const i = Math.min(STAGES.length - 1, Math.floor(clamped * STAGES.length));
      setStage(i);
    });
  }, [smooth, reduce]);

  if (reduce) return null;

  const current = STAGES[stage] ?? STAGES[0];

  return (
    <motion.div
      className="pointer-events-none fixed right-2 top-0 z-20 hidden md:block lg:right-6"
      style={{ y, x, rotate, scale }}
      aria-hidden
    >
      <Voyager
        size={96}
        expression={current.expression}
        pose={current.pose}
        animate={false}
        color="#19C76B"
      />
    </motion.div>
  );
}
