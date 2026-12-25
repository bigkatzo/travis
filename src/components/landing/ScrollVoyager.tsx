"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import type { VoyagerExpression, VoyagerPose } from "@/lib/types";

/** Expression tracks the story as you scroll through benefits. */
const STAGES: Array<{ expression: VoyagerExpression; pose: VoyagerPose }> = [
  { expression: "idle", pose: "lift-off" },
  { expression: "thinking", pose: "cruise" },
  { expression: "searching", pose: "bank" },
  { expression: "found", pose: "hover" },
  { expression: "celebrating", pose: "lift-off" },
  { expression: "waiting", pose: "cruise" },
  { expression: "idle", pose: "hover" },
];

/**
 * Desktop-only UFO guide — banks along the right edge after the hero,
 * reacting to scroll progress. Hidden while the hero is in view so it
 * doesn't compete with the hero Voyager. Also fades out over the Meet
 * Travis purple showcase (#meet-travis) so the centerpiece stays uncluttered.
 */
export function ScrollVoyager() {
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const smooth = useSpring(scrollYProgress, { stiffness: 70, damping: 26, mass: 0.45 });
  const y = useTransform(smooth, [0.08, 1], ["18vh", "78vh"]);
  const x = useTransform(smooth, [0.08, 0.35, 0.6, 0.85, 1], ["4vw", "1vw", "6vw", "2vw", "5vw"]);
  const rotate = useTransform(smooth, [0.08, 0.3, 0.55, 0.8, 1], [-8, -22, -6, -20, -10]);
  const scrollOpacity = useTransform(smooth, [0, 0.08, 0.12, 0.92, 1], [0, 0, 1, 1, 0.35]);
  const scale = useTransform(smooth, [0.08, 0.5, 1], [0.88, 1.02, 0.94]);
  const [stage, setStage] = useState(0);
  const [meetVisible, setMeetVisible] = useState(false);
  const opacity = useTransform(scrollOpacity, (v) => (meetVisible ? 0 : v));

  useEffect(() => {
    if (reduce) return;
    return smooth.on("change", (v) => {
      const clamped = Math.max(0, Math.min(1, v));
      const i = Math.min(STAGES.length - 1, Math.floor(clamped * STAGES.length));
      setStage(i);
    });
  }, [smooth, reduce]);

  useEffect(() => {
    const el = document.getElementById("meet-travis");
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => setMeetVisible(Boolean(entry?.isIntersecting)),
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  if (reduce) return null;

  const current = STAGES[stage] ?? STAGES[0];

  return (
    <motion.div
      className="pointer-events-none fixed right-3 top-0 z-20 hidden md:block lg:right-8"
      style={{ y, x, rotate, scale, opacity }}
      aria-hidden
    >
      <div className="relative">
        <div
          className="absolute left-1/2 top-full h-16 w-px -translate-x-1/2 opacity-40"
          style={{
            background: "linear-gradient(to bottom, rgba(25,199,107,0.5), transparent)",
          }}
        />
        <Voyager
          size={72}
          expression={current.expression}
          pose={current.pose}
          animate={false}
          color="#19C76B"
        />
      </div>
    </motion.div>
  );
}
