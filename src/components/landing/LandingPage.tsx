"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
} from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import { HeroVoyager } from "@/components/landing/HeroVoyager";
import { LandingChromeLock } from "@/components/landing/LandingChromeLock";
import { ScrollVoyager } from "@/components/landing/ScrollVoyager";
import { FlightTrail } from "@/components/landing/TravelMotifs";
import { HeroProductPreview } from "@/components/landing/ProductMocks";
import {
  ClosingAndFooter,
  EveryoneHappySection,
  GroupChatSection,
  TellTravisSection,
} from "@/components/landing/LandingCraftSections";

const EASE = [0.16, 1, 0.3, 1] as const;
const GET_BANNER_KEY = "travis_landing_get_banner_dismissed";
/** Matches `landing-band-canvas` so the hero → purple ribbon → next band has zero seam. */
const HERO_FADE_TO = "#F6F5EF";

const VOICE = [
  "Drop Travis in the chat",
  "Vote together",
  "Split the tab",
  "Book as one",
  "Travis in control",
];

function CtaLink({
  href,
  children,
  variant = "primary",
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "get-app" | "secondary" | "on-dark";
  className?: string;
}) {
  const styles =
    variant === "primary"
      ? "bg-[var(--travis-green)] text-white shadow-[0_6px_20px_rgba(25,199,107,0.28)] hover:brightness-105"
      : variant === "get-app"
        ? "bg-[var(--travis-green)] text-[#0B1215] shadow-[0_4px_18px_rgba(25,199,107,0.38)] hover:brightness-105"
        : variant === "secondary"
          ? "border border-black/[0.04] bg-white text-[#0B1215] shadow-[0_6px_20px_rgba(15,23,42,0.08)] hover:bg-white/95"
          : "bg-white text-[var(--deep-forest)] shadow-[0_12px_32px_rgba(0,0,0,0.25)] hover:bg-[#F6F5EF]";
  return (
    <Link
      href={href}
      className={`inline-flex h-12 min-w-[148px] items-center justify-center rounded-full px-7 text-[15px] font-bold tracking-tight transition ${styles} ${className}`}
    >
      {children}
    </Link>
  );
}

function GetAppBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(GET_BANNER_KEY) !== "1") setVisible(true);
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      sessionStorage.setItem(GET_BANNER_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="sticky top-0 z-30 border-b border-black/[0.06] bg-[#D8E9FF]/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 sm:gap-3.5 sm:px-8 sm:py-3">
        <div
          className="flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-[var(--travis-green)] shadow-[0_2px_8px_rgba(25,199,107,0.35)] sm:size-11 sm:rounded-[12px]"
          aria-hidden
        >
          <Voyager size={26} expression="idle" pose="hover" color="#FFFFFF" animate={false} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-[13px] font-bold leading-tight tracking-tight text-[#0B1215] sm:text-sm">
            Travis
          </p>
          <p className="truncate text-[11px] leading-tight text-[#4B5563] sm:text-xs">
            Your group&apos;s travel agent
          </p>
        </div>
        <Link
          href="/app"
          className="inline-flex h-8 shrink-0 items-center justify-center rounded-full bg-[var(--travis-green)] px-4 text-[13px] font-bold tracking-tight text-[#0B1215] shadow-[0_3px_12px_rgba(25,199,107,0.35)] hover:brightness-105 sm:h-9 sm:px-5"
        >
          Get
        </Link>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss download prompt"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[#0B1215]/55 transition hover:bg-black/[0.05] hover:text-[#0B1215]"
        >
          <span aria-hidden className="text-lg leading-none">
            ×
          </span>
        </button>
      </div>
    </div>
  );
}

function Hero() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end start"],
  });
  const y = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : 80]);
  const opacity = useTransform(scrollYProgress, [0, 0.75], [1, 0]);
  const drift = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : 120]);

  return (
    <section
      ref={ref}
      className="relative isolate min-h-[100dvh] overflow-hidden"
      style={{
        background:
          "radial-gradient(ellipse 95% 60% at 82% -12%, rgba(255,255,255,0.85), transparent 55%), radial-gradient(ellipse 55% 42% at 12% 12%, rgba(255,255,255,0.55), transparent 58%), radial-gradient(ellipse 40% 35% at 88% 48%, rgba(219,234,254,0.65), transparent 60%), linear-gradient(180deg, #CFE4FF 0%, #DBEAFE 26%, #E8F2FF 52%, #EEF6FF 72%, #F3F6F2 90%, #F6F5EF 100%)",
      }}
    >
      <div className="landing-noise pointer-events-none absolute inset-0 opacity-[0.14]" aria-hidden />

      <motion.div style={{ y: drift }} className="pointer-events-none absolute inset-0" aria-hidden>
        <FlightTrail
          animateDraw
          className="absolute left-[2%] top-[32%] hidden w-[min(400px,38vw)] opacity-20 lg:block xl:left-[4%] xl:top-[30%] xl:w-[min(420px,36vw)]"
          tone="dark"
        />
      </motion.div>

      <header className="relative z-10 flex items-center justify-between px-5 pt-4 sm:px-8 sm:pt-5">
        <Link href="/" className="flex items-center gap-2.5 text-[#0B1215]">
          <Voyager size={34} expression="idle" pose="hover" color="#19C76B" />
          <span className="font-display text-lg font-bold tracking-tight">Travis</span>
        </Link>
        <CtaLink href="/app" variant="get-app" className="h-9 min-w-0 px-4 text-sm sm:px-5">
          Try Now
        </CtaLink>
      </header>

      <motion.div
        style={{ y, opacity }}
        className="relative z-10 mx-auto grid min-h-[calc(100dvh-68px)] w-full max-w-6xl items-center gap-10 px-5 pb-28 pt-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-8 lg:pb-20 lg:pt-4 sm:px-8"
      >
        <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
          <div className="flex flex-col items-center lg:flex-row lg:items-center lg:gap-3 xl:gap-4">
            <HeroVoyager />
            <motion.h1
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: reduce ? 0 : 0.52, ease: EASE }}
              className="font-display text-[clamp(3.5rem,12vw,7rem)] font-extrabold leading-[0.9] tracking-[-0.045em] text-[#0B1215]"
            >
              Travis
            </motion.h1>
          </div>
          <motion.p
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: reduce ? 0 : 0.66, ease: EASE }}
            className="mt-4 max-w-md font-display text-xl font-semibold tracking-tight text-[#374151] sm:text-2xl"
          >
            Travel, made multiplayer.
          </motion.p>
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, delay: reduce ? 0 : 0.78, ease: EASE }}
            className="mt-9 flex flex-wrap items-center justify-center gap-3 lg:justify-start"
          >
            <CtaLink href="/app" variant="primary" className="min-w-[168px]">
              Start trip
            </CtaLink>
            <CtaLink href="#group-chat" variant="secondary" className="min-w-[168px]">
              Add to your chat
            </CtaLink>
          </motion.div>
        </div>

        <div className="hidden justify-center lg:flex lg:justify-end">
          <HeroProductPreview />
        </div>

        <div className="mx-auto w-full max-w-sm lg:hidden">
          <HeroProductPreview />
        </div>
      </motion.div>

      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 sm:h-28"
        style={{
          background: `linear-gradient(to bottom, transparent 0%, ${HERO_FADE_TO} 100%)`,
        }}
      />
    </section>
  );
}

export function LandingPage() {
  const reduce = useReducedMotion();

  return (
    <div className="landing-root relative overflow-x-clip bg-[var(--canvas)]">
      <LandingChromeLock />
      <GetAppBanner />
      <ScrollVoyager />
      <Hero />

      {/* Zero-height overlay: tilted ribbon sits on the continuous hero→canvas seam (no cream box). */}
      <div className="relative z-20 h-0">
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 -translate-y-1/2 overflow-x-clip py-3 sm:py-4">
          <div className="pointer-events-auto -mx-6 w-[calc(100%+3rem)] -rotate-[1.5deg] border-y border-[#5B3CE8] bg-[#6D4AFF] py-4 text-white sm:py-5">
            <div
              className={`flex gap-10 whitespace-nowrap font-display text-xl font-extrabold italic leading-none tracking-[-0.03em] text-white sm:gap-12 sm:text-2xl lg:text-[28px] ${
                reduce ? "" : "landing-marquee"
              }`}
            >
              {[...VOICE, ...VOICE].map((line, i) => (
                <span key={`${line}-${i}`} className="inline-flex items-center gap-10 sm:gap-12">
                  {line}
                  <span
                    aria-hidden
                    className="text-[0.85em] font-bold not-italic text-[rgba(255,255,255,0.42)]"
                  >
                    ·
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Spacer so the first craft section clears the tilted marquee overlay */}
      <div className="h-10 sm:h-12" aria-hidden />

      <TellTravisSection />
      <GroupChatSection />
      <EveryoneHappySection />
      <ClosingAndFooter />
    </div>
  );
}
