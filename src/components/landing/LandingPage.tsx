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
import { ScrollVoyager } from "@/components/landing/ScrollVoyager";
import {
  Coconut,
  FlightTrail,
  Mountains,
  PalmTree,
  SkiMark,
} from "@/components/landing/TravelMotifs";
import type { VoyagerExpression, VoyagerPose } from "@/lib/types";

const EASE = [0.16, 1, 0.3, 1] as const;

/** Marquee — plain traveler language only. */
const VOICE = [
  "Start trip.",
  "Invite friends.",
  "The group votes.",
  "Explore together.",
  "Let Travis organize.",
  "Find. Agree. Book. Go.",
  "Everyone on the same wavelength.",
];

/**
 * Scroll benefits — one clear headline each.
 * Order is the story visitors read as they scroll.
 */
const BENEFITS: Array<{
  id: string;
  title: string;
  body: string;
  expression: VoyagerExpression;
  pose: VoyagerPose;
  motif: "palm" | "mountain" | "ski" | "coconut";
  band: "canvas" | "forest" | "sky";
}> = [
  {
    id: "group-chat",
    title: "Get the trip out of the group chat.",
    body: "One place for the plan — not fifty unread messages.",
    expression: "thinking",
    pose: "cruise",
    motif: "coconut",
    band: "canvas",
  },
  {
    id: "explore",
    title: "Explore together.",
    body: "Flights, stays, and nights out — everyone sees the same options.",
    expression: "searching",
    pose: "bank",
    motif: "palm",
    band: "sky",
  },
  {
    id: "organize",
    title: "Let Travis organize.",
    body: "Start trip. Invite friends. Travis keeps the plan moving.",
    expression: "found",
    pose: "hover",
    motif: "mountain",
    band: "canvas",
  },
  {
    id: "flow",
    title: "Find. Agree. Book. Go.",
    body: "The group votes. You leave with a trip, not another thread.",
    expression: "celebrating",
    pose: "lift-off",
    motif: "ski",
    band: "forest",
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
      initial={reduce ? false : { opacity: 0, y: 40 }}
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
      ? "bg-[var(--travis-green)] text-white shadow-[0_12px_32px_rgba(25,199,107,0.35)] hover:brightness-105"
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

function BenefitMotif({ kind, tone }: { kind: (typeof BENEFITS)[number]["motif"]; tone: "brand" | "light" }) {
  if (kind === "palm") return <PalmTree className="h-36 w-28 sm:h-44 sm:w-36" tone={tone} />;
  if (kind === "mountain") return <Mountains className="h-24 w-56 sm:h-28 sm:w-72" tone={tone} />;
  if (kind === "ski") return <SkiMark className="h-28 w-28 sm:h-32 sm:w-32" tone={tone} />;
  return <Coconut className="h-20 w-20 sm:h-24 sm:w-24" tone={tone} />;
}

function BenefitSection({
  item,
  index,
}: {
  item: (typeof BENEFITS)[number];
  index: number;
}) {
  const reduce = useReducedMotion();
  const flip = index % 2 === 1;
  const onDark = item.band === "forest" || item.band === "sky";
  const bg =
    item.band === "forest"
      ? "linear-gradient(155deg, #041f19 0%, #073B30 55%, #0d6b4a 120%)"
      : item.band === "sky"
        ? "linear-gradient(160deg, #e8f4fc 0%, #d4ecfa 40%, #c5e4f7 100%)"
        : undefined;

  return (
    <section
      id={item.id}
      data-benefit={item.id}
      className="relative flex min-h-[85dvh] items-center overflow-hidden px-5 py-20 sm:px-8 sm:py-24"
      style={bg ? { background: bg } : undefined}
    >
      <div
        className={`pointer-events-none absolute ${flip ? "left-[-4%] sm:left-[4%]" : "right-[-4%] sm:right-[4%]"} top-[18%] opacity-40 sm:opacity-50`}
        aria-hidden
      >
        <BenefitMotif kind={item.motif} tone={onDark && item.band === "forest" ? "light" : "brand"} />
      </div>

      <div className="relative z-10 mx-auto grid w-full max-w-5xl items-center gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
        <Reveal className={flip ? "lg:order-2 lg:text-right" : undefined}>
          <motion.div
            animate={reduce ? undefined : { y: [0, -12, 0], rotate: flip ? [8, 14, 8] : [-8, -14, -8] }}
            transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
            className={`inline-block ${flip ? "lg:ml-auto" : ""}`}
          >
            <Voyager
              size={120}
              expression={item.expression}
              pose={item.pose}
              color={item.band === "forest" ? "#FFDA55" : "#19C76B"}
            />
          </motion.div>
        </Reveal>
        <Reveal delay={0.08} className={flip ? "lg:order-1" : undefined}>
          <h2
            className={`font-display text-[clamp(2.25rem,5.5vw,3.75rem)] font-bold leading-[1.05] tracking-tight ${
              item.band === "forest"
                ? "text-white"
                : "text-[var(--deep-forest)]"
            }`}
          >
            {item.title}
          </h2>
          <p
            className={`mt-4 max-w-md text-lg leading-relaxed sm:text-xl ${
              item.band === "forest"
                ? "text-white/80"
                : "text-[var(--muted-foreground)]"
            } ${flip ? "lg:ml-auto" : ""}`}
          >
            {item.body}
          </p>
        </Reveal>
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
  const y = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : 100]);
  const opacity = useTransform(scrollYProgress, [0, 0.7], [1, 0]);
  const motifY = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : 140]);

  return (
    <section
      ref={ref}
      className="relative isolate min-h-[100dvh] overflow-hidden"
      style={{
        background:
          "radial-gradient(ellipse 110% 85% at 85% -15%, rgba(25,199,107,0.5), transparent 52%), radial-gradient(ellipse 70% 55% at -5% 95%, rgba(101,184,245,0.22), transparent 48%), radial-gradient(ellipse 55% 45% at 45% 70%, rgba(255,218,85,0.08), transparent 50%), linear-gradient(168deg, #020f0c 0%, #041f19 26%, #073B30 55%, #0d6b4a 86%, #19C76B 128%)",
      }}
    >
      <div className="landing-noise pointer-events-none absolute inset-0 opacity-45" aria-hidden />

      <motion.div style={{ y: motifY }} className="pointer-events-none absolute inset-0" aria-hidden>
        <PalmTree className="absolute -left-6 bottom-[10%] h-52 w-40 opacity-45 sm:left-6 sm:h-72 sm:w-56" tone="light" />
        <PalmTree className="absolute left-[22%] bottom-[6%] hidden h-40 w-32 opacity-25 lg:block" tone="light" />
        <Mountains className="absolute -right-6 bottom-0 h-40 w-80 opacity-35 sm:h-52 sm:w-[30rem]" tone="light" />
        <SkiMark className="absolute right-[14%] top-[20%] h-16 w-16 opacity-30 sm:h-20 sm:w-20" tone="light" />
        <Coconut className="absolute left-[10%] top-[30%] h-11 w-11 opacity-35" tone="light" />
        <FlightTrail className="absolute left-[18%] top-[16%] hidden w-[min(440px,48vw)] opacity-45 md:block" tone="light" />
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
        className="relative z-10 mx-auto flex min-h-[calc(100dvh-68px)] max-w-5xl flex-col items-center justify-center px-5 pb-24 pt-4 text-center sm:px-8"
      >
        <motion.div
          initial={reduce ? false : { opacity: 0, scale: 0.92, y: 28 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.9, ease: EASE }}
          className="flex w-full flex-col items-center"
        >
          <motion.div
            animate={reduce ? undefined : { y: [0, -10, 0] }}
            transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
          >
            <Voyager size={148} expression="idle" pose="lift-off" color="#19C76B" />
          </motion.div>
          <h1 className="mt-1 font-display text-[clamp(3.75rem,14vw,8rem)] font-extrabold leading-[0.88] tracking-[-0.045em] text-white">
            Travis
          </h1>
          <p className="mt-4 max-w-lg font-display text-xl font-semibold tracking-tight text-[#FFDA55] sm:text-2xl">
            Travel, made multiplayer.
          </p>
          <p className="mt-3 max-w-md text-base text-white/85 sm:text-lg">
            Everyone on the same wavelength.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <CtaLink href="/app" variant="on-dark" className="min-w-[168px]">
              Start trip
            </CtaLink>
            <CtaLink href="#group-chat" variant="ghost-dark" className="min-w-[140px]">
              See how
            </CtaLink>
          </div>
        </motion.div>
      </motion.div>

      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24"
        style={{ background: "linear-gradient(to bottom, transparent, var(--canvas))" }}
      />
    </section>
  );
}

export function LandingPage() {
  const reduce = useReducedMotion();

  return (
    <div className="relative overflow-x-clip bg-[var(--canvas)]">
      <ScrollVoyager />
      <Hero />

      <div className="overflow-hidden border-y border-[var(--deep-forest)] bg-[var(--deep-forest)] py-3.5 text-[#FFDA55]">
        <div
          className={`flex gap-10 whitespace-nowrap text-sm font-semibold tracking-wide ${
            reduce ? "" : "landing-marquee"
          }`}
        >
          {[...VOICE, ...VOICE].map((line, i) => (
            <span key={`${line}-${i}`} className="inline-flex items-center gap-10">
              {line}
              <span className="text-[var(--travis-green)]">✦</span>
            </span>
          ))}
        </div>
      </div>

      {BENEFITS.map((item, index) => (
        <BenefitSection key={item.id} item={item} index={index} />
      ))}

      {/* Closing — user language */}
      <section
        id="start"
        data-benefit="closing"
        className="relative mx-auto flex min-h-[70dvh] max-w-3xl flex-col items-center justify-center px-5 py-20 text-center sm:px-8"
      >
        <Coconut className="pointer-events-none absolute left-3 top-10 h-14 w-14 opacity-45 sm:left-10" tone="brand" />
        <PalmTree className="pointer-events-none absolute -right-2 bottom-6 h-36 w-28 opacity-30 sm:right-6" tone="brand" />
        <Reveal>
          <motion.div
            animate={reduce ? undefined : { y: [0, -8, 0] }}
            transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
            className="inline-block"
          >
            <Voyager size={80} expression="idle" pose="hover" />
          </motion.div>
          <h2 className="mt-5 font-display text-4xl font-bold text-[var(--deep-forest)] sm:text-5xl">
            Start trip.
          </h2>
          <p className="mt-4 text-lg text-[var(--muted-foreground)] sm:text-xl">
            Invite friends. The group votes. Book when everyone&apos;s in.
          </p>
          <div className="mt-9 flex justify-center">
            <CtaLink href="/app" variant="primary" className="min-w-[180px]">
              Start trip
            </CtaLink>
          </div>
        </Reveal>
      </section>

      <footer className="relative border-t border-[var(--border)] px-5 py-10 text-center text-sm text-[var(--muted-foreground)] sm:px-8">
        <FlightTrail className="pointer-events-none mx-auto mb-4 h-10 w-48 opacity-35" tone="dark" />
        <p className="font-display text-base font-semibold text-[var(--deep-forest)]">Travis</p>
        <p className="mt-1">Travel, made multiplayer.</p>
        <p className="mt-3 text-xs">
          <Link href="/brand/preview/index.html" className="underline-offset-2 hover:underline">
            Brand assets
          </Link>
          {" · "}
          <Link href="/app" className="underline-offset-2 hover:underline">
            Open app
          </Link>
        </p>
      </footer>
    </div>
  );
}
