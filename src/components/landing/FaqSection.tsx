"use client";

import { useId, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

const EASE = [0.16, 1, 0.3, 1] as const;
const REVEAL_VIEWPORT = { once: true, amount: 0.08, margin: "0px 0px -8% 0px" } as const;
const BAND_PAD =
  "scroll-mt-[3.75rem] px-5 py-14 sm:px-8 sm:py-16 md:scroll-mt-[4.75rem] lg:py-20";

const FAQS = [
  {
    id: "free",
    question: "Is Travis free?",
    answer:
      "Yes. Planning, voting, and splitting expenses in the same currency are free for the whole group. We earn partner commissions when your group books, so the trip itself stays free.",
  },
  {
    id: "download",
    question: "Does everyone need to download the app?",
    answer:
      "Not at all. Travis works in the app, on the web from one shared trip link, and right inside WhatsApp, Discord, Telegram, and SMS. Friends can jump in and vote without signing up.",
  },
  {
    id: "book",
    question: "Can Travis actually book flights and hotels?",
    answer:
      "Yes. Travis finds live flights, stays, and experiences and can book them for you through travel partners, either with a ready-to-pay checkout link or opt-in Travis Vault checkout. Every booking lands straight in your group's Tab.",
  },
  {
    id: "prices",
    question: "Where does it get its prices?",
    answer:
      "Straight from major airlines, hotels, villas, and experience partners. Prices refresh as your group decides and show up per person in everyone's currency.",
  },
  {
    id: "approval",
    question: "Does it require my approval before spending money?",
    answer:
      "You choose how much control Travis gets. By default nothing is ever charged without your go-ahead, and you can set spend caps, Passkey approvals, or hit a one-tap Kill Switch anytime in Travis Vault.",
  },
] as const;

function PlusIcon({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden
      className={`relative grid size-8 shrink-0 place-items-center rounded-full border-2 transition-[background-color,border-color,transform,color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] sm:size-9 ${
        open
          ? "rotate-45 border-[var(--travis-green)] bg-[var(--travis-green)] text-white"
          : "rotate-0 border-[var(--travis-green)]/30 bg-[#E8F7EE] text-[var(--travis-green)]"
      }`}
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className="size-3.5 sm:size-4"
      >
        <path
          d="M8 3.25v9.5M3.25 8h9.5"
          stroke="currentColor"
          strokeWidth="2.25"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

/**
 * Marketing FAQ accordion. Lands after Lock it in, before the closing CTA.
 * One item open at a time; all start collapsed.
 */
export function FaqSection() {
  const reduce = useReducedMotion();
  const baseId = useId();
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <section
      id="faq"
      data-benefit="faq"
      data-header-theme="light"
      className={`relative overflow-hidden ${BAND_PAD}`}
      style={{
        background:
          "radial-gradient(ellipse 70% 45% at 50% 0%, rgba(232,247,238,0.7), transparent 58%), #F6F5EF",
      }}
    >
      <div className="relative z-10 mx-auto w-full max-w-3xl">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={REVEAL_VIEWPORT}
          transition={{ duration: 0.55, ease: EASE }}
          className="text-center"
        >
          <p className="mb-3 font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--travis-green)]">
            FAQ
          </p>
          <h2 className="font-display text-[clamp(2.35rem,5.2vw,3.5rem)] font-bold leading-[1.05] tracking-tight text-[var(--deep-forest)]">
            Good questions.
          </h2>
        </motion.div>

        <div className="mt-8 flex flex-col gap-3 sm:mt-10 sm:gap-3.5">
          {FAQS.map((item, index) => {
            const open = openId === item.id;
            const panelId = `${baseId}-panel-${item.id}`;
            const buttonId = `${baseId}-button-${item.id}`;

            return (
              <motion.div
                key={item.id}
                initial={reduce ? false : { opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={REVEAL_VIEWPORT}
                transition={{
                  duration: 0.45,
                  delay: reduce ? 0 : 0.04 * index,
                  ease: EASE,
                }}
                className={`overflow-hidden rounded-[22px] border transition-[border-color,box-shadow,background-color] duration-200 ${
                  open
                    ? "border-[var(--travis-green)]/30 bg-white shadow-[0_14px_36px_rgba(15,23,42,0.08)]"
                    : "border-black/[0.05] bg-white/90 shadow-[0_6px_20px_rgba(15,23,42,0.04)] hover:border-black/[0.08] hover:bg-white"
                }`}
              >
                <h3 className="m-0">
                  <button
                    type="button"
                    id={buttonId}
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => setOpenId(open ? null : item.id)}
                    className="flex min-h-14 w-full items-center gap-3.5 px-4 py-4 text-left outline-none transition-[background-color] focus-visible:bg-[#E8F7EE]/55 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--travis-green)] sm:min-h-[3.75rem] sm:gap-4 sm:px-5 sm:py-[1.125rem]"
                  >
                    <span className="min-w-0 flex-1 font-display text-[15px] font-bold leading-snug tracking-tight text-[#0B1215] sm:text-lg">
                      {item.question}
                    </span>
                    <PlusIcon open={open} />
                  </button>
                </h3>

                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  className="grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                  style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
                >
                  <div className="min-h-0 overflow-hidden">
                    <p
                      className={`px-4 pb-4 text-[14px] leading-relaxed tracking-tight text-[#4B5563] transition-opacity duration-200 sm:px-5 sm:pb-5 sm:text-[15px] sm:leading-relaxed ${
                        open ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      {item.answer}
                    </p>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
