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
  GroundBlob,
  Mountains,
  PalmTree,
  SkiMark,
} from "@/components/landing/TravelMotifs";
import type { VoyagerExpression, VoyagerPose } from "@/lib/types";

const EASE = [0.16, 1, 0.3, 1] as const;

const VOICE = [
  "Start trip.",
  "Invite friends.",
  "The group votes.",
  "Explore together.",
  "Let Travis organize.",
  "Find. Agree. Book. Go.",
  "Everyone on the same wavelength.",
];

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
  const inView = useInView(ref, { once: true, margin: "-14% 0px" });
  const reduce = useReducedMotion();

  return (
    <motion.div
      ref={ref}
      className={className}
      initial={reduce ? false : { opacity: 0, y: 48 }}
      animate={inView || reduce ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.85, ease: EASE, delay }}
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

/** Motif stage — large, readable travel art with Voyager in the scene. */
function MotifStage({
  motif,
  expression,
  pose,
  band,
  flip,
}: {
  motif: (typeof BENEFITS)[number]["motif"];
  expression: VoyagerExpression;
  pose: VoyagerPose;
  band: (typeof BENEFITS)[number]["band"];
  flip: boolean;
}) {
  const reduce = useReducedMotion();
  const light = band === "forest";
  const voyagerColor = band === "forest" ? "#FFDA55" : "#19C76B";
  const motifTone = light ? "light" : "brand";

  return (
    <div className={`relative mx-auto flex h-[280px] w-full max-w-[420px] items-end justify-center sm:h-[340px] ${flip ? "" : ""}`}>
      <GroundBlob
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full"
        tone={light ? "light" : "brand"}
      />

      {motif === "palm" && (
        <>
          <motion.div
            className="absolute bottom-2 left-[4%] z-[1]"
            initial={reduce ? false : { opacity: 0, x: -24 }}
            whileInView={reduce ? undefined : { opacity: 1, x: 0 }}
            viewport={{ once: true, margin: "-10%" }}
            transition={{ duration: 0.9, ease: EASE }}
          >
            <div className={reduce ? "" : "landing-sway"}>
              <PalmTree className="h-[240px] w-[180px] sm:h-[300px] sm:w-[220px]" tone={motifTone} />
            </div>
          </motion.div>
          <motion.div
            className="absolute bottom-6 right-[8%] z-[1]"
            initial={reduce ? false : { opacity: 0, x: 20 }}
            whileInView={reduce ? undefined : { opacity: 0.9, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.9, delay: 0.1, ease: EASE }}
          >
            <PalmTree className="h-[160px] w-[120px] sm:h-[200px] sm:w-[150px]" tone={motifTone} />
          </motion.div>
          <Coconut className="absolute bottom-[28%] left-[42%] z-[2] h-14 w-14 sm:h-16 sm:w-16" tone={motifTone} />
        </>
      )}

      {motif === "coconut" && (
        <>
          <motion.div
            className="absolute bottom-[22%] left-[12%] z-[1]"
            initial={reduce ? false : { opacity: 0, y: 20, scale: 0.9 }}
            whileInView={reduce ? undefined : { opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8, ease: EASE }}
          >
            <Coconut className="h-28 w-28 sm:h-36 sm:w-36" tone="brand" />
          </motion.div>
          <motion.div
            className="absolute bottom-[18%] right-[14%] z-[1]"
            initial={reduce ? false : { opacity: 0, y: 24, scale: 0.9 }}
            whileInView={reduce ? undefined : { opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.85, delay: 0.08, ease: EASE }}
          >
            <Coconut className="h-20 w-20 sm:h-24 sm:w-24" tone="brand" />
          </motion.div>
          <PalmTree className="absolute -right-2 bottom-0 z-0 h-44 w-32 opacity-70 sm:h-52 sm:w-40" tone="brand" />
        </>
      )}

      {motif === "mountain" && (
        <motion.div
          className="absolute inset-x-0 bottom-2 z-[1] flex justify-center"
          initial={reduce ? false : { opacity: 0, y: 30 }}
          whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.95, ease: EASE }}
        >
          <Mountains className="h-[150px] w-[320px] sm:h-[190px] sm:w-[380px]" tone="brand" />
        </motion.div>
      )}

      {motif === "ski" && (
        <motion.div
          className="absolute bottom-[6%] left-[12%] z-[1] sm:left-[16%]"
          initial={reduce ? false : { opacity: 0, scale: 0.85, rotate: -6 }}
          whileInView={reduce ? undefined : { opacity: 1, scale: 1, rotate: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.9, ease: EASE }}
        >
          <SkiMark className="h-52 w-52 sm:h-60 sm:w-60" tone={motifTone} />
        </motion.div>
      )}

      {/* Voyager in front — offset so it never covers ski / mountain art */}
      <motion.div
        className={`absolute z-10 -translate-x-1/2 ${
          motif === "ski"
            ? "bottom-[10%] left-[78%]"
            : motif === "mountain"
              ? "bottom-[42%] left-[72%]"
              : flip
                ? "bottom-[8%] left-[62%]"
                : "bottom-[8%] left-[38%]"
        }`}
        animate={reduce ? undefined : { y: [0, -14, 0] }}
        transition={{ duration: 4.8, repeat: Infinity, ease: "easeInOut" }}
      >
        <Voyager size={108} expression={expression} pose={pose} color={voyagerColor} />
      </motion.div>
    </div>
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
  const motifY = useTransform(scrollYProgress, [0, 1], [reduce ? 0 : 40, reduce ? 0 : -40]);
  const textY = useTransform(scrollYProgress, [0, 1], [reduce ? 0 : 28, reduce ? 0 : -18]);

  const bg =
    item.band === "forest"
      ? "linear-gradient(155deg, #041f19 0%, #073B30 48%, #0d6b4a 115%)"
      : item.band === "sky"
        ? "linear-gradient(165deg, #eef7fc 0%, #d8eef8 45%, #c5e4f7 100%)"
        : "linear-gradient(180deg, #F6F5EF 0%, #eef6f0 55%, #F6F5EF 100%)";

  const titleColor = item.band === "forest" ? "text-white" : "text-[var(--deep-forest)]";
  const bodyColor = item.band === "forest" ? "text-white/82" : "text-[var(--muted-foreground)]";

  return (
    <section
      ref={ref}
      id={item.id}
      data-benefit={item.id}
      className="relative flex min-h-[92dvh] items-center overflow-hidden px-5 py-16 sm:px-8 sm:py-20"
      style={{ background: bg }}
    >
      {/* Soft glow */}
      <div
        className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[70%] -translate-x-1/2 rounded-full opacity-40 blur-3xl"
        style={{
          background:
            item.band === "forest"
              ? "radial-gradient(circle, rgba(25,199,107,0.35), transparent 70%)"
              : item.band === "sky"
                ? "radial-gradient(circle, rgba(101,184,245,0.45), transparent 70%)"
                : "radial-gradient(circle, rgba(25,199,107,0.18), transparent 70%)",
        }}
        aria-hidden
      />

      <div className="relative z-10 mx-auto grid w-full max-w-6xl items-center gap-8 lg:grid-cols-2 lg:gap-12">
        <motion.div style={{ y: motifY }} className={flip ? "lg:order-2" : undefined}>
          <MotifStage
            motif={item.motif}
            expression={item.expression}
            pose={item.pose}
            band={item.band}
            flip={flip}
          />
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
              className={`mt-3 font-display text-[clamp(2.35rem,5.5vw,3.85rem)] font-bold leading-[1.04] tracking-tight ${titleColor}`}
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
  const y = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : 100]);
  const opacity = useTransform(scrollYProgress, [0, 0.7], [1, 0]);
  const motifY = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : 150]);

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
        <div className="absolute -left-4 bottom-[6%] sm:left-4">
          <div className={reduce ? "" : "landing-sway"}>
            <PalmTree className="h-64 w-48 opacity-80 sm:h-80 sm:w-60" tone="light" />
          </div>
        </div>
        <PalmTree className="absolute left-[24%] bottom-[2%] hidden h-48 w-36 opacity-45 lg:block" tone="light" />
        <Mountains className="absolute -right-4 bottom-0 h-44 w-[22rem] opacity-70 sm:h-56 sm:w-[32rem]" tone="light" />
        <SkiMark className="absolute right-[8%] top-[16%] h-28 w-28 opacity-90 sm:h-32 sm:w-32" tone="light" />
        <Coconut className="absolute left-[10%] top-[26%] h-[4.5rem] w-[4.5rem] opacity-95 sm:h-20 sm:w-20" tone="light" />
        <FlightTrail className="absolute left-[20%] top-[14%] hidden w-[min(460px,50vw)] opacity-55 md:block" tone="light" />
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

      <section
        id="start"
        data-benefit="closing"
        className="relative mx-auto flex min-h-[75dvh] max-w-3xl flex-col items-center justify-center px-5 py-20 text-center sm:px-8"
      >
        <motion.div
          className="pointer-events-none absolute left-2 top-12 sm:left-8"
          animate={reduce ? undefined : { y: [0, -6, 0] }}
          transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
        >
          <Coconut className="h-16 w-16 sm:h-20 sm:w-20" tone="brand" />
        </motion.div>
        <div className="pointer-events-none absolute -right-1 bottom-4 sm:right-4">
          <div className={reduce ? "" : "landing-sway"}>
            <PalmTree className="h-44 w-32 sm:h-52 sm:w-40" tone="brand" />
          </div>
        </div>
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
        <FlightTrail className="pointer-events-none mx-auto mb-4 h-10 w-48 opacity-45" tone="dark" />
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
