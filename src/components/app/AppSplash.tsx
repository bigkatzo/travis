"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import { useBodyScrollLock } from "@/lib/scroll-lock";
import type { VoyagerExpression } from "@/lib/types";

const GLANCE_CYCLE: VoyagerExpression[] = [
  "idle",
  "searching",
  "idle",
  "thinking",
  "idle",
  "searching",
  "idle",
];

export function AppSplash({ onDone }: { onDone: () => void }) {
  const [show, setShow] = useState(true);
  const [glance, setGlance] = useState(0);
  const reduce = useReducedMotion();
  useBodyScrollLock(show);

  useEffect(() => {
    const t = setTimeout(() => {
      setShow(false);
      setTimeout(onDone, 350);
    }, 2400);
    return () => clearTimeout(t);
  }, [onDone]);

  useEffect(() => {
    if (!show || reduce) return;
    const id = window.setInterval(() => {
      setGlance((i) => (i + 1) % GLANCE_CYCLE.length);
    }, 420);
    return () => window.clearInterval(id);
  }, [show, reduce]);

  const expression = reduce ? "idle" : GLANCE_CYCLE[glance];

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center"
          data-scroll-lock="open"
          style={{ background: "#19C76B" }}
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
        >
          <motion.div
            className="flex flex-col items-center"
            animate={reduce ? { scale: 1 } : { scale: [1, 1.06, 1] }}
            transition={
              reduce
                ? undefined
                : {
                    duration: 1.6,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }
            }
          >
            <Voyager
              size={120}
              expression={expression}
              pose="hover"
              color="#FFFFFF"
              eyeColor="#19C76B"
              animate={false}
              label="Travis"
            />
            <h1 className="mt-5 font-display text-4xl font-extrabold tracking-tight text-white">
              Travis
            </h1>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
