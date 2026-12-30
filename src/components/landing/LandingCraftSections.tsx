"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Travis } from "@/components/travis/Travis";
import {
  DestinationWash,
  SHOW_DESTINATION_SILHOUETTES,
} from "@/components/landing/DestinationSilhouettes";

const EASE = [0.16, 1, 0.3, 1] as const;
/** Early reveal — matches LandingPage Reveal (amount 0.12–0.2, gentle y). */
const REVEAL_VIEWPORT = { once: true, amount: 0.15 } as const;
const BAND_PAD =
  "scroll-mt-[3.75rem] px-5 py-14 sm:px-8 sm:py-16 md:scroll-mt-[4.75rem] lg:py-20";
/** Auto-advance prompt cards; manual tap pauses then resumes after idle. */
const PROMPT_CYCLE_MS = 5200;
const PROMPT_RESUME_MS = 10000;

function CheckIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
      className={className}
    >
      <path
        d="M3.5 8.2 6.4 11.1 12.5 4.8"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Avatar({
  initials,
  color,
  size = 28,
}: {
  initials: string;
  color: string;
  size?: number;
}) {
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-bold text-white"
      style={{
        width: size,
        height: size,
        background: color,
        fontSize: size * 0.36,
      }}
    >
      {initials}
    </span>
  );
}

const PROMPTS = [
  {
    id: "flights",
    label: "Find nonstop flights to Madrid under $650",
    reply: "Found a nonstop that fits. Ready when you are.",
    card: {
      airline: "Iberia",
      route: "TLV → MAD",
      price: "$618",
      meta: "Nonstop · 4h 55m",
      badge: "Added to group votes",
    },
  },
  {
    id: "rebook",
    label: "Watch our stay and rebook if a better one opens",
    reply: "Watching Madrid stays under $180/nt near Retiro.",
    card: {
      airline: "Casa Luz",
      route: "Retiro · Whole apt",
      price: "$164/nt",
      meta: "3 beds · cancel free",
      badge: "Watching for upgrades",
    },
  },
  {
    id: "activity",
    label: "Book a Saturday dinner + evening plan",
    reply: "Locked a table and a nearby show. Synced to the trip.",
    card: {
      airline: "Botín · 8:30pm",
      route: "Dinner + flamenco",
      price: "$42 ea",
      meta: "7 seats · walking distance",
      badge: "Pinned to Saturday",
    },
  },
] as const;

/** 1:1 chat demo — tappable prompts drive the preview. */
export function TellTravisSection() {
  const reduce = useReducedMotion();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prompt = PROMPTS[active] ?? PROMPTS[0];

  const selectPrompt = useCallback((index: number) => {
    setActive(index);
    setPaused(true);
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => setPaused(false), PROMPT_RESUME_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    };
  }, []);

  useEffect(() => {
    if (reduce || paused) return;
    const id = window.setInterval(() => {
      setActive((i) => (i + 1) % PROMPTS.length);
    }, PROMPT_CYCLE_MS);
    return () => window.clearInterval(id);
  }, [reduce, paused]);

  return (
    <section
      id="tell-travis"
      data-header-theme="light"
      className={`relative overflow-hidden ${BAND_PAD} ${
        SHOW_DESTINATION_SILHOUETTES ? "bg-transparent" : ""
      }`}
      style={
        SHOW_DESTINATION_SILHOUETTES
          ? undefined
          : {
              background:
                "radial-gradient(ellipse 70% 50% at 50% 0%, rgba(216,233,255,0.7), transparent 60%), #F6F5EF",
            }
      }
    >
      {SHOW_DESTINATION_SILHOUETTES ? <DestinationWash variant="beach" /> : null}
      <div className="relative z-10 mx-auto grid w-full max-w-5xl items-center gap-8 sm:gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:gap-14 lg:py-2">
        <div>
          <motion.p
            initial={reduce ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={REVEAL_VIEWPORT}
            transition={{ duration: 0.5, ease: EASE }}
            className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--travis-green)]"
          >
            02
          </motion.p>
          <motion.h2
            initial={reduce ? false : { opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={REVEAL_VIEWPORT}
            transition={{ duration: 0.55, delay: reduce ? 0 : 0.05, ease: EASE }}
            className="mt-3 font-display text-[clamp(2.2rem,5vw,3.4rem)] font-bold leading-[1.05] tracking-tight text-[#0B1215]"
          >
            Tell Travis what you want.
          </motion.h2>
          <motion.p
            initial={reduce ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={REVEAL_VIEWPORT}
            transition={{ duration: 0.5, delay: reduce ? 0 : 0.08, ease: EASE }}
            className="mt-4 max-w-sm text-base text-[#4B5563] sm:text-lg"
          >
            Share your dates, budget, and vibe. Travis handles the back-and-forth so everyone is happy.
          </motion.p>

          <div
            className="mt-7 flex flex-col gap-2.5"
            role="radiogroup"
            aria-label="Example prompts for Travis"
          >
            {PROMPTS.map((p, i) => {
              const isActive = i === active;
              return (
                <motion.div
                  key={p.id}
                  initial={reduce ? false : { opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={REVEAL_VIEWPORT}
                  transition={{ duration: 0.45, delay: reduce ? 0 : 0.06 * i, ease: EASE }}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    onClick={() => selectPrompt(i)}
                    className={`group flex min-h-[3.75rem] w-full items-start gap-3 rounded-2xl border px-4 py-3.5 text-left transition-[border-color,background-color,box-shadow,color] duration-150 ease-out ${
                      isActive
                        ? "border-[var(--travis-green)]/35 bg-white shadow-[0_10px_28px_rgba(15,23,42,0.08)]"
                        : "border-transparent bg-white/50 hover:border-black/[0.06] hover:bg-white"
                    }`}
                  >
                    <span
                      className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 transition-[border-color,background-color] duration-150 ${
                        isActive
                          ? "border-[var(--travis-green)] bg-[var(--travis-green)]"
                          : "border-[#D1D5DB] bg-transparent"
                      }`}
                      aria-hidden
                    >
                      {isActive ? (
                        <span className="size-1.5 rounded-full bg-white" />
                      ) : null}
                    </span>
                    <span
                      className={`font-display text-[15px] font-semibold leading-snug tracking-tight sm:text-base ${
                        isActive ? "text-[#0B1215]" : "text-[#4B5563]"
                      }`}
                    >
                      &ldquo;{p.label}&rdquo;
                    </span>
                  </button>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Chat demo card with Travis peeking */}
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={REVEAL_VIEWPORT}
          transition={{ duration: 0.55, ease: EASE }}
          className="relative mx-auto w-full max-w-[400px] pt-10"
        >
          <motion.div
            className="absolute left-1/2 top-0 z-20 -translate-x-1/2"
            animate={reduce ? undefined : { y: [0, -6, 0] }}
            transition={{ duration: 3.6, repeat: Infinity, ease: "easeInOut" }}
          >
            <Travis size={72} expression="found" pose="hover" color="#19C76B" />
          </motion.div>

          <div
            className="relative overflow-hidden rounded-[28px] border border-black/[0.05] bg-white p-4 shadow-[0_28px_64px_rgba(15,23,42,0.12)] sm:p-5"
            style={{
              backgroundImage:
                "radial-gradient(circle at 1px 1px, rgba(101,184,245,0.22) 1px, transparent 0)",
              backgroundSize: "18px 18px",
              backgroundColor: "#FFFFFF",
            }}
          >
            <div className="rounded-[22px] bg-[#F8FAFC]/95 p-4 backdrop-blur-sm sm:p-5">
              <div className="mb-4 flex items-center gap-2">
                <span className="grid size-8 place-items-center rounded-full bg-[var(--travis-green)]/15">
                  <Travis size={22} expression="idle" pose="hover" color="#19C76B" animate={false} />
                </span>
                <div>
                  <p className="font-display text-sm font-bold text-[#0B1215]">Travis</p>
                  <p className="text-[11px] text-[#6B7280]">Always on</p>
                </div>
              </div>

              {/* Fixed height prevents preview card jump when prompt copy length changes */}
              <div className="relative min-h-[218px] sm:min-h-[208px]">
                <AnimatePresence initial={false}>
                  <motion.div
                    key={prompt.id}
                    initial={reduce ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={reduce ? undefined : { opacity: 0 }}
                    transition={{ duration: 0.18, ease: "easeOut" }}
                    className="absolute inset-x-0 top-0 flex flex-col gap-3"
                  >
                    <div className="flex justify-end">
                      <div className="max-w-[88%] rounded-[18px] rounded-br-md bg-[#0B1215] px-3.5 py-2.5 text-[13px] font-medium leading-snug text-white">
                        {prompt.label}
                      </div>
                    </div>

                    <div className="flex items-end gap-2">
                      <span className="mb-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-[var(--travis-green)]">
                        <Travis size={18} expression="idle" pose="hover" color="#FFFFFF" animate={false} />
                      </span>
                      <div className="max-w-[88%] rounded-[18px] rounded-bl-md bg-white px-3.5 py-2.5 text-[13px] font-medium leading-snug text-[#0B1215] shadow-[0_4px_14px_rgba(15,23,42,0.06)]">
                        {prompt.reply}
                      </div>
                    </div>

                    <div className="ml-9 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_8px_24px_rgba(15,23,42,0.07)]">
                      <div className="flex items-start justify-between gap-3 px-3.5 pb-2 pt-3.5">
                        <div>
                          <p className="font-display text-sm font-bold text-[#0B1215]">
                            {prompt.card.airline}
                          </p>
                          <p className="mt-0.5 text-[12px] font-semibold text-[#0B1215]/80">
                            {prompt.card.route}
                          </p>
                          <p className="mt-1 text-[11px] text-[#6B7280]">{prompt.card.meta}</p>
                        </div>
                        <p className="font-display text-lg font-extrabold tracking-tight text-[#0B1215]">
                          {prompt.card.price}
                        </p>
                      </div>
                      <div className="mx-3.5 mb-3.5 inline-flex items-center gap-1.5 rounded-full bg-[#E8F7EE] px-2.5 py-1 text-[11px] font-bold text-[var(--travis-green)]">
                        <CheckIcon className="size-3.5" />
                        {prompt.card.badge}
                      </div>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

const GROUP_MESSAGES = [
  { who: "A", color: "#65B8F5", text: "I can only fly Thu night" },
  { who: "M", color: "#A58BF6", text: "Keep stays under $180/nt" },
  { who: "J", color: "#FF9B62", text: "Need a spot near Retiro" },
] as const;

const VOTE_PICKS = [
  { name: "Iberia nonstop", meta: "$618 · Thu 21:40", votes: "6/7" },
  { name: "Casa Luz", meta: "$164/nt · Retiro", votes: "5/7" },
  { name: "Botín · Sat", meta: "Dinner · 8pm", votes: "6/7" },
] as const;

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path
        fill="#25D366"
        d="M12 2C6.48 2 2 6.48 2 12c0 1.76.46 3.41 1.26 4.84L2 22l5.33-1.4A9.93 9.93 0 0 0 12 22c5.52 0 10-4.48 10-10S17.52 2 12 2Z"
      />
      <path
        fill="#fff"
        d="M16.7 14.35c-.22-.11-1.3-.64-1.5-.71-.2-.08-.35-.11-.5.11-.14.22-.57.71-.7.86-.13.14-.26.16-.48.05-.22-.11-.93-.34-1.77-1.1-.65-.58-1.1-1.3-1.22-1.52-.13-.22-.01-.34.1-.45.1-.1.22-.26.33-.39.11-.13.15-.22.22-.37.07-.14.04-.27-.02-.38-.06-.11-.5-1.2-.68-1.64-.18-.43-.36-.37-.5-.38h-.42c-.15 0-.38.05-.58.27-.2.22-.76.74-.76 1.81s.78 2.1.89 2.25c.11.14 1.53 2.34 3.71 3.28 2.18.94 2.18.63 2.57.59.4-.04 1.28-.52 1.46-1.03.18-.5.18-.94.13-1.03-.05-.1-.2-.16-.42-.27Z"
      />
    </svg>
  );
}

function SmsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path
        fill="#34C759"
        d="M19.5 3.5h-15A2.5 2.5 0 0 0 2 6v9.2c0 1.38 1.12 2.5 2.5 2.5H8l3.2 3.55a1 1 0 0 0 1.6 0L16 17.7h3.5A2.5 2.5 0 0 0 22 15.2V6a2.5 2.5 0 0 0-2.5-2.5Z"
      />
    </svg>
  );
}

function TelegramIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <circle cx="12" cy="12" r="10" fill="#2AABEE" />
      <path
        fill="#fff"
        d="M16.9 8.15c.12-.06.26 0 .3.13.1.4.9 4.55 1.24 6.72.14.9-.04 1.2-.6 1.24-.55.04-.96-.32-1.5-.64-.86-.51-1.35-.82-2.18-1.32-.97-.58-.34-1.1.22-1.68.14-.15 2.7-2.47 2.75-2.68.01-.03 0-.12-.08-.1-.12.04-1.95 1.24-3.64 2.4-.5.34-.95.5-1.4.49-.46-.01-1.35-.26-2.01-.48-.81-.26-1.45-.4-1.4-.85.03-.23.35-.47.97-.72 3.77-1.64 6.28-2.72 7.53-3.24.47-.2.93-.25 1.12-.26Z"
      />
    </svg>
  );
}

const CHAT_CHANNELS = [
  { id: "whatsapp", label: "WhatsApp", Icon: WhatsAppIcon },
  { id: "sms", label: "SMS", Icon: SmsIcon },
  { id: "telegram", label: "Telegram", Icon: TelegramIcon },
] as const;

/** Group chat drop-in — hero CTA scrolls here via #group-chat. */
export function GroupChatSection() {
  const reduce = useReducedMotion();

  return (
    <section
      id="group-chat"
      data-header-theme="light"
      className={`relative overflow-hidden ${BAND_PAD} ${
        SHOW_DESTINATION_SILHOUETTES ? "bg-transparent" : ""
      }`}
      style={
        SHOW_DESTINATION_SILHOUETTES
          ? undefined
          : {
              background:
                "radial-gradient(ellipse 60% 45% at 80% 20%, rgba(165,139,246,0.12), transparent 55%), radial-gradient(ellipse 50% 40% at 10% 80%, rgba(25,199,107,0.08), transparent 50%), #EEF6FF",
            }
      }
    >
      {SHOW_DESTINATION_SILHOUETTES ? <DestinationWash variant="city" /> : null}
      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col items-center">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={REVEAL_VIEWPORT}
          transition={{ duration: 0.55, ease: EASE }}
          className="max-w-xl text-center"
        >
          <p className="mb-3 font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--travis-green)]">
            01
          </p>
          <h2 className="font-display text-[clamp(2.2rem,5vw,3.5rem)] font-bold leading-[1.05] tracking-tight text-[#0B1215]">
            Drop Travis into the chat.
          </h2>
          <p className="mt-4 text-base text-[#4B5563] sm:text-lg">
            Works right where your friends already talk.
          </p>
          <ul
            className="mt-5 flex flex-wrap items-center justify-center gap-2"
            aria-label="Works in WhatsApp, SMS, and Telegram"
          >
            {CHAT_CHANNELS.map(({ id, label, Icon }) => (
              <li
                key={id}
                className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.06] bg-white/90 px-3 py-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
              >
                <Icon className="size-[15px] shrink-0" />
                <span className="text-[12px] font-semibold tracking-tight text-[#0B1215]">
                  {label}
                </span>
              </li>
            ))}
          </ul>
        </motion.div>

        <motion.div
          initial={reduce ? false : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={REVEAL_VIEWPORT}
          transition={{ duration: 0.55, delay: reduce ? 0 : 0.06, ease: EASE }}
          className="relative mt-10 w-full max-w-[420px] sm:mt-11"
        >
          <div className="overflow-hidden rounded-[28px] border border-black/[0.06] bg-white shadow-[0_32px_72px_rgba(15,23,42,0.14)]">
            {/* Thread header */}
            <div className="flex items-center gap-3 border-b border-black/[0.05] px-4 py-3.5">
              <div className="flex -space-x-2">
                {GROUP_MESSAGES.map((m) => (
                  <Avatar key={m.who} initials={m.who} color={m.color} size={30} />
                ))}
                <span className="inline-grid size-[30px] place-items-center rounded-full bg-[var(--travis-green)] ring-2 ring-white">
                  <Travis size={18} expression="idle" pose="hover" color="#FFFFFF" animate={false} />
                </span>
              </div>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-[#0B1215]">Madrid Crew · 7</p>
                <p className="text-[11px] text-[#6B7280]">Travis is on it</p>
              </div>
            </div>

            <div className="space-y-3 bg-[#F7F8FA] px-4 py-4">
              {GROUP_MESSAGES.map((m, i) => (
                <motion.div
                  key={m.text}
                  className="flex items-end gap-2"
                  initial={reduce ? false : { opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={REVEAL_VIEWPORT}
                  transition={{ duration: 0.4, delay: reduce ? 0 : 0.05 * i, ease: EASE }}
                >
                  <Avatar initials={m.who} color={m.color} size={26} />
                  <div className="max-w-[82%] rounded-[18px] rounded-bl-md bg-white px-3.5 py-2.5 text-[13px] font-medium leading-snug text-[#0B1215] shadow-[0_2px_8px_rgba(15,23,42,0.05)]">
                    {m.text}
                  </div>
                </motion.div>
              ))}

              <motion.div
                className="flex items-end gap-2"
                initial={reduce ? false : { opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={REVEAL_VIEWPORT}
                transition={{ duration: 0.45, delay: reduce ? 0 : 0.22, ease: EASE }}
              >
                <span className="mb-0.5 inline-grid size-[26px] shrink-0 place-items-center rounded-full bg-[var(--travis-green)]">
                  <Travis size={16} expression="thinking" pose="cruise" color="#FFFFFF" animate={false} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="mb-1.5 text-[11px] font-bold text-[var(--travis-green)]">Travis</p>
                  <div className="rounded-[18px] rounded-bl-md bg-white px-3.5 py-2.5 text-[13px] font-medium leading-snug text-[#0B1215] shadow-[0_2px_8px_rgba(15,23,42,0.05)]">
                    On it. Matched picks are below, synced to your trip.
                  </div>

                  <div className="mt-2.5 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_10px_28px_rgba(15,23,42,0.08)]">
                    <div className="flex items-center justify-between gap-2 border-b border-black/[0.04] px-3 py-2.5">
                      <p className="font-display text-xs font-bold text-[#0B1215]">Matched picks</p>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F7EE] px-2 py-0.5 text-[10px] font-bold text-[var(--travis-green)]">
                        <CheckIcon className="size-3" />
                        Synced to Travis
                      </span>
                    </div>
                    <ul className="divide-y divide-black/[0.04]">
                      {VOTE_PICKS.map((pick, i) => (
                        <motion.li
                          key={pick.name}
                          className="flex items-center justify-between gap-3 px-3 py-2.5"
                          initial={reduce ? false : { opacity: 0, y: 10 }}
                          whileInView={{ opacity: 1, y: 0 }}
                          viewport={REVEAL_VIEWPORT}
                          transition={{
                            duration: 0.4,
                            delay: reduce ? 0 : 0.28 + i * 0.06,
                            ease: EASE,
                          }}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-bold text-[#0B1215]">
                              {pick.name}
                            </p>
                            <p className="text-[11px] text-[#6B7280]">{pick.meta}</p>
                          </div>
                          <span className="shrink-0 rounded-full bg-[#0B1215] px-2.5 py-1 text-[10px] font-bold text-white">
                            {pick.votes} voted
                          </span>
                        </motion.li>
                      ))}
                    </ul>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>

          <div className="mt-7 flex justify-center sm:mt-8">
            <Link
              href="/app"
              className="inline-flex h-12 min-w-[180px] items-center justify-center rounded-full bg-[var(--travis-green)] px-7 text-[15px] font-bold tracking-tight text-white shadow-[0_8px_24px_rgba(25,199,107,0.32)] transition hover:brightness-105"
            >
              Drop Travis in
            </Link>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

function InlineChip({
  children,
  className = "",
  rotate = -3,
}: {
  children: ReactNode;
  className?: string;
  rotate?: number;
}) {
  return (
    <span
      className={`mx-1.5 inline-flex translate-y-[-0.12em] items-center gap-1.5 rounded-full border border-black/[0.06] bg-white px-2 py-0.5 align-middle shadow-[0_6px_18px_rgba(15,23,42,0.1)] sm:mx-2 sm:px-2.5 sm:py-1 ${className}`}
      style={{ transform: `rotate(${rotate}deg)` }}
    >
      {children}
    </span>
  );
}

/** Punctuation after a rotated chip — keeps a hair of clearance from the pill edge. */
function ChipPunctuation({ children }: { children: string }) {
  return <span className="inline tracking-tight">{children}</span>;
}

/** Editorial statement with floating inline UI chips. */
export function EveryoneHappySection() {
  const reduce = useReducedMotion();

  return (
    <section
      id="everyone-happy"
      data-header-theme="dark"
      className={`relative overflow-hidden bg-[#19C76B] ${BAND_PAD}`}
    >
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={REVEAL_VIEWPORT}
        transition={{ duration: 0.55, ease: EASE }}
        className="relative z-10 mx-auto max-w-3xl text-center"
      >
        <div className="font-display text-[clamp(1.65rem,4.2vw,2.65rem)] font-bold leading-[1.35] tracking-tight text-[#FFFFFF]">
          {"Everyone talks to "}
          <InlineChip
            rotate={-4}
            className="!mx-2.5 !gap-1.5 border-black/[0.08] bg-[#FFFFFF] shadow-[0_8px_22px_rgba(15,23,42,0.14)] sm:!mx-3"
          >
            <Travis size={24} expression="idle" pose="hover" color="#19C76B" animate={false} />
            <span className="font-display text-[16px] font-bold tracking-tight text-[#0F172A] sm:text-[18px]">
              Travis
            </span>
          </InlineChip>
          <ChipPunctuation>:</ChipPunctuation>
          {" dates, must-haves, "}
          <InlineChip
            rotate={3}
            className="!mx-2.5 border-black/[0.08] bg-[#FFFFFF] shadow-[0_8px_22px_rgba(15,23,42,0.14)] sm:!mx-3"
          >
            <span className="font-display text-[14px] font-bold tracking-tight text-[#0F172A] sm:text-[15px]">
              Budget · $180/nt
            </span>
          </InlineChip>
          <ChipPunctuation>.</ChipPunctuation>
          {" No herding cats. Travis in control. "}
          <InlineChip
            rotate={-2.5}
            className="!gap-1 border-black/[0.08] bg-[#FFFFFF] shadow-[0_8px_22px_rgba(15,23,42,0.14)]"
          >
            <CheckIcon className="size-4 text-[#0B8F4B]" />
            <span className="font-display text-[14px] font-bold tracking-tight text-[#0B8F4B] sm:text-[15px]">
              7/7 happy · Booked
            </span>
          </InlineChip>
        </div>
      </motion.div>
    </section>
  );
}

function FooterLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  const className =
    "text-[13px] text-white/55 transition hover:text-white";
  if (href.startsWith("/demo/")) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  }
  if (href.startsWith("http") || href.startsWith("mailto:")) {
    return (
      <a href={href} className={className} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  if (href.startsWith("#")) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

const FOOTER_COLS = [
  {
    title: "Product",
    links: [
      { label: "Try Now", href: "/app" },
      { label: "Madrid Demo", href: "/demo/madrid" },
      { label: "Group Chat", href: "#group-chat" },
      { label: "Get the app", href: "/app" },
    ],
  },
  {
    title: "Features",
    links: [
      { label: "Flights", href: "#tell-travis" },
      { label: "Stays", href: "#tell-travis" },
      { label: "Votes", href: "#group-chat" },
      { label: "Split Tab", href: "#tell-travis" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "#everyone-happy" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
  {
    title: "Socials",
    links: [
      { label: "X", href: "https://x.com" },
      { label: "Instagram", href: "https://instagram.com" },
      { label: "WhatsApp", href: "https://wa.me" },
    ],
  },
] as const;

/** Dark consumer footer (#0B1215). Closing CTA lives on LandingPage with LandingBotGathering. */
export function DarkFooter() {
  return (
    <footer
      data-header-theme="dark"
      className="scroll-mt-[3.75rem] bg-[#0B1215] px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-12 text-white sm:px-8 sm:pb-[calc(3rem+env(safe-area-inset-bottom))] sm:pt-14 md:scroll-mt-[4.75rem]"
    >
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-col gap-9 sm:gap-10 lg:flex-row lg:items-start lg:justify-between lg:gap-16">
          <div className="max-w-xs">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <Travis size={36} expression="idle" pose="hover" color="#19C76B" animate={false} />
              <span className="font-display text-xl font-bold tracking-tight text-white">
                Travis
              </span>
            </Link>
            <p className="mt-4 font-display text-sm font-semibold tracking-tight text-white/70">
              Travel, made multiplayer.
            </p>
            <p className="mt-6 text-xs text-white/35">© 2026 Travis</p>
          </div>

          <div className="grid flex-1 grid-cols-2 gap-8 sm:gap-10 lg:grid-cols-4">
            {FOOTER_COLS.map((col) => (
              <div key={col.title}>
                <p className="font-display text-xs font-bold uppercase tracking-[0.16em] text-white/40">
                  {col.title}
                </p>
                <ul className="mt-4 space-y-2.5">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <FooterLink href={link.href}>{link.label}</FooterLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}

/** @deprecated Prefer DarkFooter + LandingBotGathering CTA on LandingPage. */
export function ClosingAndFooter() {
  return <DarkFooter />;
}
