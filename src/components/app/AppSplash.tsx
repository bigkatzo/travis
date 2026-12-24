"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import { useBodyScrollLock } from "@/lib/scroll-lock";

export function AppSplash({ onDone }: { onDone: () => void }) {
  const [show, setShow] = useState(true);
  useBodyScrollLock(show);

  useEffect(() => {
    const t = setTimeout(() => {
      setShow(false);
      setTimeout(onDone, 350);
    }, 2200);
    return () => clearTimeout(t);
  }, [onDone]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center"
          data-scroll-lock="open"
          style={{
            background:
              "linear-gradient(160deg, #073B30 0%, #0d5c48 50%, #19C76B 100%)",
          }}
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
        >
          <Voyager size={120} expression="idle" pose="lift-off" />
          <motion.h1
            className="mt-5 font-display text-4xl font-extrabold text-white"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
          >
            Travis
          </motion.h1>
          <motion.p
            className="mt-2 text-[#FFDA55]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.45 }}
          >
            Travel, made multiplayer.
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
