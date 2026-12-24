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
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import type { VoyagerExpression } from "@/lib/types";

const EASE = [0.16, 1, 0.3, 1] as const;

const VOICE = [
  "Round up the crew.",
  "You in?",
  "What's a hard no?",
  "It's a match.",
  "Do your thing.",
  "We're even.",
  "Same time next year?",
  "Everyone on the same wavelength.",
];

const JOURNEY: Array<{
  eyebrow: string;
  title: string;
  body: string;
  expression: VoyagerExpression;
  mock: "intake" | "crew" | "invite" | "votes" | "assistant" | "plan" | "tab";
}> = [
  {
    eyebrow: "01 · Intake",
    title: "Describe it. Travis builds it.",
    body: "Plain language in. Structured trip out — destination, occasion, dates, vibe — then quiz-style follow-ups only for what's missing.",
    expression: "thinking",
    mock: "intake",
  },
  {
    eyebrow: "02 · Travelers",
    title: "Names, lore, photos.",
    body: "P1…Pn become players with seats to claim. Lore sticks. Photos feed the splash and invite art.",
    expression: "idle",
    mock: "crew",
  },
  {
    eyebrow: "03 · Private invites",
    title: "Owner-only links. Optional PIN.",
    body: "Trips stay private. Only the leader sees the invite. Friends land on a trip splash, then pick their seat — never the marketing site.",
    expression: "found",
    mock: "invite",
  },
  {
    eyebrow: "04 · Plan together",
    title: "Yes. Maybe. No. For real.",
    body: "Discover flights, stays, and places. Votes upsert so concurrent taps don't wipe each other. Notes and final picks lock the plan.",
    expression: "searching",
    mock: "votes",
  },
  {
    eyebrow: "05 · Personal Travis",
    title: "An assistant for every traveler.",
    body: "Pinned in the menu. Hard no's stay hard. Private notes stay private. The group only sees what you allow.",
    expression: "celebrating",
    mock: "assistant",
  },
  {
    eyebrow: "06 · Itinerary",
    title: "Together, not tied together.",
    body: "Group blocks with room to do your own thing. Missions like “claim your seat” keep the crew moving without nagging.",
    expression: "waiting",
    mock: "plan",
  },
  {
    eyebrow: "07 · The Tab",
    title: "Splitwise-style, built in.",
    body: "Expenses, balances, who owes whom — tracking now. Payments and booking later.",
    expression: "concerned",
    mock: "tab",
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
      transition={{ duration: 0.7, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

function MockPanel({ kind }: { kind: (typeof JOURNEY)[number]["mock"] }) {
  if (kind === "intake") {
    return (
      <div className="space-y-3 p-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--travis-green)]">
          You → Travis
        </p>
        <div className="rounded-2xl bg-[var(--deep-forest)] px-3 py-2 text-sm text-white">
          Cali bachelor for Eitan, March, 8 of us, party mode, hit Andrés…
        </div>
        <div className="rounded-2xl bg-white/80 px-3 py-2 text-sm text-[var(--deep-forest)]">
          Got it — <strong>Eitan&apos;s Bachelor in Cali 2027</strong>. One more: same origin city?
        </div>
        <div className="flex flex-wrap gap-2">
          {["Yes, same city", "Some of us", "Different cities"].map((o) => (
            <span
              key={o}
              className="rounded-full bg-[var(--travis-green)]/15 px-3 py-1 text-xs font-semibold"
            >
              {o}
            </span>
          ))}
        </div>
      </div>
    );
  }
  if (kind === "crew") {
    return (
      <div className="grid grid-cols-3 gap-3 p-4">
        {["Alex", "Eitan", "Alan", "Noah", "Diego", "+"].map((n, i) => (
          <div key={n} className="flex flex-col items-center gap-1">
            <div
              className="grid h-12 w-12 place-items-center rounded-full text-sm font-bold text-white"
              style={{
                background: ["#19C76B", "#65B8F5", "#A58BF6", "#FF9B62", "#FFDA55", "#073B30"][i],
              }}
            >
              {n.slice(0, 1)}
            </div>
            <span className="text-[11px] font-semibold">{n}</span>
          </div>
        ))}
      </div>
    );
  }
  if (kind === "invite") {
    return (
      <div
        className="flex flex-col items-center px-4 py-8 text-center text-white"
        style={{
          background: "linear-gradient(160deg, #073B30 0%, #19C76B 100%)",
        }}
      >
        <Voyager size={56} expression="celebrating" pose="lift-off" color="#FFDA55" animate={false} />
        <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/70">
          You&apos;ve been invited to
        </p>
        <p className="mt-1 font-display text-lg font-bold">Eitan&apos;s Bachelor in Cali 2027</p>
        <span className="mt-4 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">
          PIN · optional
        </span>
      </div>
    );
  }
  if (kind === "votes") {
    return (
      <div className="space-y-3 p-4">
        {[
          { t: "MEX → CLO · morning", v: "yes" },
          { t: "Casa Granada · rooftop", v: "maybe" },
        ].map((row) => (
          <div key={row.t} className="rounded-2xl bg-white/75 p-3">
            <p className="text-sm font-bold">{row.t}</p>
            <div className="mt-2 flex gap-2">
              {(["Yes", "Maybe", "No"] as const).map((label) => (
                <span
                  key={label}
                  className={`flex-1 rounded-xl py-1.5 text-center text-xs font-bold ${
                    (row.v === "yes" && label === "Yes") ||
                    (row.v === "maybe" && label === "Maybe")
                      ? label === "Yes"
                        ? "vote-yes ring-2 ring-[var(--deep-forest)]"
                        : "vote-maybe ring-2 ring-[var(--deep-forest)]"
                      : "bg-black/5"
                  }`}
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (kind === "assistant") {
    return (
      <div className="space-y-2 p-4">
        <div className="flex items-center gap-2">
          <Voyager size={32} expression="idle" animate={false} />
          <span className="text-xs font-bold">Travis · private</span>
        </div>
        <div className="ml-auto max-w-[85%] rounded-2xl bg-[var(--travis-green)] px-3 py-2 text-xs text-white">
          I do not want to travel on Saturday.
        </div>
        <div className="max-w-[90%] rounded-2xl bg-white/80 px-3 py-2 text-xs">
          Got it — hard no. Share anonymously with the group, or keep private?
        </div>
      </div>
    );
  }
  if (kind === "plan") {
    return (
      <div className="space-y-2 p-4">
        {["Fri · Arrive CLO", "Sat · Andrés (group)", "Sat PM · Free time", "Sun · Salsa night"].map(
          (line, i) => (
            <div
              key={line}
              className="flex items-center justify-between rounded-xl bg-white/70 px-3 py-2 text-sm"
            >
              <span className="font-semibold">{line}</span>
              <span className="text-[10px] font-bold uppercase text-[var(--muted-foreground)]">
                {i === 2 ? "yours" : "group"}
              </span>
            </div>
          ),
        )}
      </div>
    );
  }
  return (
    <div className="space-y-3 p-4">
      {[
        ["Alex", "+$64"],
        ["Noah", "−$22"],
        ["Alan", "−$42"],
      ].map(([n, bal]) => (
        <div key={n} className="flex justify-between text-sm font-semibold">
          <span>{n}</span>
          <span className={bal.startsWith("+") ? "text-[var(--travis-green)]" : "text-red-600"}>
            {bal}
          </span>
        </div>
      ))}
      <p className="text-xs text-[var(--muted-foreground)]">Alan owes Alex $42 · tracking only</p>
    </div>
  );
}

function JourneyStage({
  item,
  index,
}: {
  item: (typeof JOURNEY)[number];
  index: number;
}) {
  const flip = index % 2 === 1;
  return (
    <section className="relative mx-auto grid max-w-6xl items-center gap-8 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:gap-14 lg:py-28">
      <Reveal className={flip ? "lg:order-2" : undefined}>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--travis-green)]">
          {item.eyebrow}
        </p>
        <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-[var(--deep-forest)] sm:text-4xl lg:text-[2.75rem] lg:leading-[1.05]">
          {item.title}
        </h2>
        <p className="mt-4 max-w-md text-base leading-relaxed text-[var(--muted-foreground)] sm:text-lg">
          {item.body}
        </p>
      </Reveal>
      <Reveal delay={0.08} className={flip ? "lg:order-1" : undefined}>
        <GlassCard className="overflow-hidden" surface="frosted" live>
          <div className="flex items-center gap-2 border-b border-[var(--border)]/60 px-4 py-3">
            <Voyager size={28} expression={item.expression} animate={false} />
            <span className="text-xs font-bold text-[var(--muted-foreground)]">Live preview</span>
          </div>
          <MockPanel kind={item.mock} />
        </GlassCard>
      </Reveal>
    </section>
  );
}

function HeroParallax() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end start"],
  });
  const y = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : 120]);
  const opacity = useTransform(scrollYProgress, [0, 0.85], [1, 0]);

  return (
    <section ref={ref} className="relative min-h-[100dvh] overflow-hidden">
      <div
        className="absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(ellipse 90% 70% at 70% 20%, rgba(25,199,107,0.35), transparent 55%), radial-gradient(ellipse 60% 50% at 10% 80%, rgba(165,139,246,0.22), transparent 50%), linear-gradient(165deg, #041f19 0%, #073B30 42%, #0a5c42 78%, #19C76B 120%)",
        }}
      />
      <div className="landing-noise absolute inset-0 -z-10 opacity-60" />

      <header className="relative z-10 flex items-center justify-between px-5 pt-5 sm:px-8 sm:pt-7">
        <div className="flex items-center gap-2 text-white">
          <Voyager size={36} expression="idle" pose="hover" color="#19C76B" />
          <span className="font-display text-lg font-bold tracking-tight">Travis</span>
        </div>
        <GlassButton asChild size="sm" surface="frosted">
          <Link href="/app">Open app</Link>
        </GlassButton>
      </header>

      <motion.div
        style={{ y, opacity }}
        className="relative z-10 flex min-h-[calc(100dvh-72px)] flex-col items-center justify-center px-5 pb-24 pt-6 text-center sm:px-8"
      >
        <motion.div
          initial={reduce ? false : { opacity: 0, scale: 0.92, y: 24 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.9, ease: EASE }}
          className="flex flex-col items-center"
        >
          <Voyager size={148} expression="idle" pose="lift-off" color="#19C76B" />
          <h1 className="mt-2 font-display text-[clamp(3.5rem,12vw,7.5rem)] font-extrabold leading-[0.9] tracking-[-0.04em] text-white">
            Travis
          </h1>
          <p className="mt-4 max-w-md text-lg font-medium text-[#FFDA55] sm:text-xl">
            Travel, made multiplayer.
          </p>
          <p className="mt-3 max-w-lg text-base text-white/80 sm:text-lg">
            Everyone on the same wavelength.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <GlassButton asChild size="lg" className="min-w-[168px] font-bold">
              <Link href="/app">Start trip</Link>
            </GlassButton>
            <GlassButton asChild size="lg" surface="frosted" className="min-w-[140px]">
              <a href="#journey">See how</a>
            </GlassButton>
          </div>
        </motion.div>
      </motion.div>

      {/* Apron into canvas */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24"
        style={{
          background: "linear-gradient(to bottom, transparent, var(--canvas))",
        }}
      />
    </section>
  );
}

export function LandingPage() {
  const reduce = useReducedMotion();

  return (
    <div className="relative overflow-x-clip bg-[var(--canvas)]">
      <ScrollVoyager />

      <HeroParallax />

      {/* Voice marquee — Frontrun-style energy, Travis voice */}
      <div className="border-y border-[var(--border)] bg-[var(--deep-forest)] py-3 text-[#FFDA55]">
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

      {/* Promise band — Phantom-style short feature list */}
      <section className="mx-auto max-w-5xl px-5 py-16 sm:px-8 sm:py-20">
        <Reveal>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--travis-green)]">
            Why Travis
          </p>
          <h2 className="mt-3 max-w-2xl font-display text-3xl font-bold tracking-tight text-[var(--deep-forest)] sm:text-5xl sm:leading-[1.05]">
            From “we should go” to{" "}
            <em className="not-italic text-[var(--lavender)]">we&apos;re going</em>.
          </h2>
        </Reveal>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            "One leader starts from a sentence.",
            "Friends join a private invite.",
            "The group votes without the chaos.",
            "Everyone keeps their own Travis.",
          ].map((line, i) => (
            <Reveal key={line} delay={i * 0.05}>
              <div className="rounded-[22px] border border-[var(--border)] bg-white/70 p-5 backdrop-blur-sm">
                <span className="font-display text-2xl font-bold text-[var(--travis-green)]">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <p className="mt-3 text-sm font-semibold leading-snug text-[var(--deep-forest)]">
                  {line}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Scroll journey — Scrolltide single moment + Tuyo product panels */}
      <div id="journey" className="relative">
        {JOURNEY.map((item, index) => (
          <JourneyStage key={item.eyebrow} item={item} index={index} />
        ))}
      </div>

      {/* Wavelength — Alien campaign line, Voyager-friendly presentation */}
      <section className="relative mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-16">
        <Reveal>
          <div
            className="relative overflow-hidden rounded-[32px] px-6 py-16 text-center sm:px-12"
            style={{
              background:
                "radial-gradient(ellipse 80% 80% at 50% 0%, rgba(165,139,246,0.45), transparent 55%), linear-gradient(145deg, #073B30 0%, #1a1238 55%, #A58BF6 130%)",
            }}
          >
            <motion.div
              animate={
                reduce
                  ? undefined
                  : { y: [0, -10, 0], rotate: [-8, -16, -8] }
              }
              transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
              className="inline-block"
            >
              <Voyager size={80} expression="celebrating" pose="bank" color="#A58BF6" />
            </motion.div>
            <h2 className="mt-5 font-display text-3xl font-bold text-white sm:text-4xl">
              Everyone on the same wavelength.
            </h2>
            <p className="mx-auto mt-3 max-w-md text-white/80">
              Less planning. More going. The group chat has left the chat.
            </p>
            <div className="mt-8 flex justify-center">
              <GlassButton asChild size="lg" className="font-bold">
                <Link href="/app">Start trip</Link>
              </GlassButton>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Closing CTA */}
      <section className="mx-auto max-w-3xl px-5 pb-20 pt-6 text-center sm:px-8">
        <Reveal>
          <Voyager size={72} expression="idle" pose="hover" className="mx-auto" />
          <h2 className="mt-4 font-display text-3xl font-bold text-[var(--deep-forest)]">
            Round up the crew.
          </h2>
          <p className="mt-2 text-[var(--muted-foreground)]">
            Demo mode works today. Supabase and live AI plug in when you&apos;re ready.
          </p>
          <div className="mt-6 flex justify-center">
            <GlassButton asChild size="lg" className="min-w-[180px] font-bold">
              <Link href="/app">Start trip</Link>
            </GlassButton>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-[var(--border)] px-5 py-10 text-center text-sm text-[var(--muted-foreground)] sm:px-8">
        <p className="font-display text-base font-semibold text-[var(--deep-forest)]">Travis</p>
        <p className="mt-1">Travel, made multiplayer.</p>
        <p className="mt-4 text-xs">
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
