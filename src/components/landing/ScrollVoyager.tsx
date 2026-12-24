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

/** Fixed-side UFO that banks through the page as you scroll. Hidden on small screens in flow. */
export function ScrollVoyager() {
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const smooth = useSpring(scrollYProgress, { stiffness: 80, damping: 28, mass: 0.4 });
  const y = useTransform(smooth, [0, 1], ["12vh", "78vh"]);
  const x = useTransform(smooth, [0, 0.2, 0.45, 0.7, 1], ["4vw", "6vw", "2vw", "7vw", "3vw"]);
  const rotate = useTransform(smooth, [0, 0.25, 0.5, 0.75, 1], [-6, -18, -4, -20, -8]);
  const [stage, setStage] = useState(0);

  useEffect(() => {
    if (reduce) return;
    return smooth.on("change", (v) => {
      const i = Math.min(STAGES.length - 1, Math.floor(v * STAGES.length));
      setStage(i);
    });
  }, [smooth, reduce]);

  if (reduce) return null;

  const current = STAGES[stage];

  return (
    <motion.div
      className="pointer-events-none fixed right-2 top-0 z-20 hidden md:block lg:right-6"
      style={{ y, x, rotate }}
      aria-hidden
    >
      <Voyager
        size={88}
        expression={current.expression}
        pose={current.pose}
        animate={false}
        color="#19C76B"
      />
    </motion.div>
  );
}
