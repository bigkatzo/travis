"use client";

import Link from "next/link";
import { useRef, type ReactNode } from "react";
import {
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useTransform,
} from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import { LandingBotGathering } from "@/components/landing/LandingBotGathering";
import { LandingChromeLock } from "@/components/landing/LandingChromeLock";
import { ScrollVoyager } from "@/components/landing/ScrollVoyager";
import { FlightTrail, HorizonGlow } from "@/components/landing/TravelMotifs";
import {
  HeroProductPreview,
  MockExplore,
  MockGroupChat,
  MockOrganize,
  MockVote,
} from "@/components/landing/ProductMocks";

const EASE = [0.16, 1, 0.3, 1] as const;

const VOICE = [
  "Start trip.",
  "Invite friends.",
  "The group votes.",
  "Explore together.",
  "Let Travis organize.",
  "Find. Agree. Book. Go.",
];

const BENEFITS = [
  {
    id: "group-chat",
    title: "Get the trip out of the group chat.",
    body: "One place for the plan — not fifty unread messages.",
    band: "canvas" as const,
    Mock: MockGroupChat,
  },
  {
    id: "explore",
    title: "Explore together.",
    body: "Flights, stays, and nights out — everyone sees the same options.",
    band: "sky" as const,
    Mock: MockExplore,
  },
  {
    id: "organize",
    title: "Let Travis organize.",
    body: "Start trip. Invite friends. Travis keeps the plan moving.",
    band: "canvas" as const,
    Mock: MockOrganize,
  },
  {
    id: "flow",
    title: "Find. Agree. Book. Go.",
    body: "The group votes. You leave with a trip, not another thread.",
    band: "forest" as const,
    Mock: MockVote,
  },
];

function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-12% 0px" });
  const reduce = useReducedMotion();

  return (
    <motion.div
      ref={ref}
      className={className}
      initial={reduce ? false : { opacity: 0, y: 36 }}
      animate={inView || reduce ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.8, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

function CtaLink({
  href,
  children,
  variant = "primary",
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "on-dark" | "ghost-dark";
  className?: string;
}) {
  const styles =
    variant === "primary"
      ? "bg-[var(--travis-green)] text-white hover:brightness-105"
      : variant === "on-dark"
        ? "bg-white text-[var(--deep-forest)] shadow-[0_12px_32px_rgba(0,0,0,0.25)] hover:bg-[#F6F5EF]"
        : "border border-white/35 bg-white/10 text-white backdrop-blur-md hover:bg-white/18";
  return (
    <Link
      href={href}
      className={`inline-flex h-12 min-w-[148px] items-center justify-center rounded-full px-7 text-[15px] font-bold tracking-tight transition ${styles} ${className}`}
    >
      {children}
    </Link>
  );
}

function BenefitSection({
  item,
  index,
}: {
  item: (typeof BENEFITS)[number];
  index: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const flip = index % 2 === 1;
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const visualY = useTransform(scrollYProgress, [0, 1], [reduce ? 0 : 48, reduce ? 0 : -32]);
  const textY = useTransform(scrollYProgress, [0, 1], [reduce ? 0 : 24, reduce ? 0 : -12]);

  const bandClass =
    item.band === "forest"
      ? "landing-band-forest"
      : item.band === "sky"
        ? "landing-band-sky"
        : "landing-band-canvas";

  const titleColor = item.band === "forest" ? "text-white" : "text-[var(--deep-forest)]";
  const bodyColor = item.band === "forest" ? "text-white/80" : "text-[var(--muted-foreground)]";
  const Mock = item.Mock;

  return (
    <section
      ref={ref}
      id={item.id}
      data-benefit={item.id}
      className={`relative flex min-h-[92dvh] items-center overflow-hidden px-5 py-16 sm:px-8 sm:py-24 ${bandClass}`}
    >
      <HorizonGlow
        variant={
          item.band === "forest" ? "forest" : item.band === "sky" ? "sky" : "green"
        }
      />

      <div className="relative z-10 mx-auto grid w-full max-w-6xl items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
        <motion.div
          style={{ y: visualY }}
          className={`relative scale-[1.02] sm:scale-105 ${flip ? "lg:order-2" : ""} ${index === 0 ? "pb-12 sm:pb-16" : ""}`}
        >
          <Mock />
        </motion.div>

        <motion.div style={{ y: textY }} className={flip ? "lg:order-1" : undefined}>
          <Reveal>
            <p
              className={`text-xs font-bold uppercase tracking-[0.22em] ${
                item.band === "forest" ? "text-[#FFDA55]" : "text-[var(--travis-green)]"
              }`}
            >
              {String(index + 1).padStart(2, "0")}
            </p>
            <h2
              className={`mt-3 font-display text-[clamp(2.35rem,5.2vw,3.75rem)] font-bold leading-[1.05] tracking-tight ${titleColor}`}
            >
              {item.title}
            </h2>
            <p className={`mt-5 max-w-md text-lg leading-relaxed sm:text-xl ${bodyColor}`}>
              {item.body}
            </p>
          </Reveal>
        </motion.div>
      </div>
    </section>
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
          "radial-gradient(ellipse 90% 70% at 85% -10%, rgba(25,199,107,0.45), transparent 50%), radial-gradient(ellipse 60% 50% at 0% 100%, rgba(101,184,245,0.18), transparent 45%), radial-gradient(ellipse 40% 35% at 55% 60%, rgba(255,218,85,0.06), transparent 50%), linear-gradient(165deg, #020f0c 0%, #041f19 28%, #073B30 58%, #0c5c47 100%)",
      }}
    >
      <div className="landing-noise pointer-events-none absolute inset-0 opacity-40" aria-hidden />

      <motion.div style={{ y: drift }} className="pointer-events-none absolute inset-0" aria-hidden>
        <FlightTrail
          className="absolute left-[2%] top-[32%] hidden w-[min(400px,38vw)] opacity-30 lg:block xl:left-[4%] xl:top-[30%] xl:w-[min(420px,36vw)]"
          tone="light"
        />
        <div
          className="absolute inset-x-0 bottom-0 h-40 opacity-40"
          style={{
            background:
              "linear-gradient(to top, rgba(2,15,12,0.55), transparent), radial-gradient(ellipse 80% 100% at 80% 100%, rgba(101,184,245,0.12), transparent 55%)",
          }}
        />
      </motion.div>

      <header className="relative z-10 flex items-center justify-between px-5 pt-5 sm:px-8 sm:pt-6">
        <Link href="/" className="flex items-center gap-2.5 text-white">
          <Voyager size={34} expression="idle" pose="hover" color="#19C76B" />
          <span className="font-display text-lg font-bold tracking-tight">Travis</span>
        </Link>
        <CtaLink href="/app" variant="ghost-dark" className="h-9 min-w-0 px-4 text-sm">
          Open app
        </CtaLink>
      </header>

      <motion.div
        style={{ y, opacity }}
        className="relative z-10 mx-auto grid min-h-[calc(100dvh-68px)] w-full max-w-6xl items-center gap-10 px-5 pb-28 pt-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-8 lg:pb-20 lg:pt-4 sm:px-8"
      >
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: EASE }}
          className="flex flex-col items-center text-center lg:items-start lg:text-left"
        >
          <div className="flex flex-col items-center lg:flex-row lg:items-center lg:gap-3 xl:gap-4">
            <motion.div
              animate={reduce ? undefined : { y: [0, -10, 0], rotate: [-4, -2, -4] }}
              transition={{ duration: 4.8, repeat: Infinity, ease: "easeInOut" }}
              className="mb-1 shrink-0 lg:mb-0 lg:translate-y-3"
            >
              <span className="inline-flex lg:hidden">
                <Voyager size={112} expression="idle" pose="lift-off" color="#19C76B" />
              </span>
              {/* Desktop: match capital "T" cap height (~116–128px box next to 7rem Travis) */}
              <span className="hidden lg:inline-flex xl:hidden">
                <Voyager size={116} expression="idle" pose="lift-off" color="#19C76B" />
              </span>
              <span className="hidden xl:inline-flex">
                <Voyager size={128} expression="idle" pose="lift-off" color="#19C76B" />
              </span>
            </motion.div>
            <h1 className="font-display text-[clamp(3.5rem,12vw,7rem)] font-extrabold leading-[0.9] tracking-[-0.045em] text-white">
              Travis
            </h1>
          </div>
          <p className="mt-4 max-w-md font-display text-xl font-semibold tracking-tight text-[#FFDA55] sm:text-2xl">
            Travel, made multiplayer.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
            <CtaLink href="/app" variant="primary" className="min-w-[168px]">
              Start trip
            </CtaLink>
            <CtaLink href="#group-chat" variant="ghost-dark" className="min-w-[140px]">
              See how
            </CtaLink>
          </div>
        </motion.div>

        <div className="hidden justify-center lg:flex lg:justify-end">
          <HeroProductPreview />
        </div>

        <div className="mx-auto w-full max-w-sm lg:hidden">
          <HeroProductPreview />
        </div>
      </motion.div>

      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28"
        style={{ background: "linear-gradient(to bottom, transparent, var(--canvas))" }}
      />
    </section>
  );
}

export function LandingPage() {
  const reduce = useReducedMotion();

  return (
    <div className="landing-root relative overflow-x-clip bg-[var(--canvas)]">
      <LandingChromeLock />
      <ScrollVoyager />
      <Hero />

      <div className="overflow-hidden border-y border-[#5B3CE8] bg-[#6D4AFF] py-4 text-white">
        <div
          className={`flex gap-12 whitespace-nowrap font-display text-[13px] font-semibold tracking-[-0.01em] sm:text-sm sm:tracking-[-0.015em] ${
            reduce ? "" : "landing-marquee"
          }`}
        >
          {[...VOICE, ...VOICE].map((line, i) => (
            <span key={`${line}-${i}`} className="inline-flex items-center gap-12">
              {line}
              <span aria-hidden className="text-[rgba(255,255,255,0.45)]">
                ·
              </span>
            </span>
          ))}
        </div>
      </div>

      {BENEFITS.map((item, index) => (
        <BenefitSection key={item.id} item={item} index={index} />
      ))}

      <section
        id="start"
        data-benefit="closing"
        className="landing-band-soft relative flex min-h-[78dvh] flex-col items-center justify-center overflow-x-clip px-5 py-24 text-center sm:px-8"
      >
        <Reveal className="relative z-10 w-full max-w-lg">
          <LandingBotGathering className="mb-2" />
          <h2 className="mt-6 font-display text-4xl font-bold text-[var(--deep-forest)] sm:text-5xl">
            Start trip.
          </h2>
          <p className="mt-4 text-lg text-[var(--muted-foreground)] sm:text-xl">
            Invite friends. The group votes.
          </p>
          <div className="mt-9 flex justify-center">
            <CtaLink href="/app" variant="primary" className="min-w-[180px]">
              Start trip
            </CtaLink>
          </div>
        </Reveal>
      </section>

      <footer className="relative border-t border-[var(--border)] px-5 py-10 text-center text-sm text-[var(--muted-foreground)] sm:px-8">
        <FlightTrail className="pointer-events-none mx-auto mb-4 h-10 w-48 opacity-40" tone="dark" />
        <p className="font-display text-base font-semibold text-[var(--deep-forest)]">Travis</p>
        <p className="mt-1">Travel, made multiplayer.</p>
        <p className="mt-3 text-xs">
          <a href="/brand/preview/index.html" className="underline-offset-2 hover:underline">
            Brand assets
          </a>
          {" · "}
          <Link href="/app" className="underline-offset-2 hover:underline">
            Open app
          </Link>
        </p>
      </footer>
    </div>
  );
}
