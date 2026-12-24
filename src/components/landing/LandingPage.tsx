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

const FEATURES: Array<{
  eyebrow: string;
  title: string;
  body: string;
  expression: VoyagerExpression;
  mock: "create" | "vote" | "tab" | "invite";
}> = [
  {
    eyebrow: "Create",
    title: "One sentence. A real trip.",
    body: "Describe the trip in plain language. Travis names it, sizes the crew, and opens seats for friends to claim.",
    expression: "thinking",
    mock: "create",
  },
  {
    eyebrow: "Vote",
    title: "Yes. Maybe. No. For real.",
    body: "Flights, stays, and nights out — everyone votes. Concurrent taps upsert. Notes lock the plan.",
    expression: "searching",
    mock: "vote",
  },
  {
    eyebrow: "The Tab",
    title: "Splitwise-style, built in.",
    body: "Expenses, balances, who owes whom. Tracking now. Payments and booking later.",
    expression: "found",
    mock: "tab",
  },
  {
    eyebrow: "Invites",
    title: "Owner-only links. Optional PIN.",
    body: "Friends land on a trip splash, pick a seat, and never see the marketing site.",
    expression: "celebrating",
    mock: "invite",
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
  const inView = useInView(ref, { once: true, margin: "-8% 0px" });
  const reduce = useReducedMotion();

  return (
    <motion.div
      ref={ref}
      className={className}
      initial={reduce ? false : { opacity: 0, y: 28 }}
      animate={inView || reduce ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.65, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/** Solid brand CTA — high contrast on dark or light. */
function CtaLink({
  href,
  children,
  variant = "primary",
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "secondary" | "on-dark" | "ghost-dark";
  className?: string;
}) {
  const styles =
    variant === "primary"
      ? "bg-[var(--travis-green)] text-white shadow-[0_12px_32px_rgba(25,199,107,0.35)] hover:brightness-105"
      : variant === "secondary"
        ? "bg-[var(--deep-forest)] text-white hover:bg-[#0a4a3c]"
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

function ProductMock({ kind }: { kind: (typeof FEATURES)[number]["mock"] }) {
  if (kind === "create") {
    return (
      <div className="overflow-hidden rounded-[28px] border border-[var(--border)] bg-white shadow-[var(--shadow-float)]">
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[#F0EEE6] px-4 py-3">
          <Voyager size={28} expression="thinking" animate={false} />
          <span className="text-xs font-bold text-[var(--muted-foreground)]">New trip</span>
        </div>
        <div className="space-y-3 p-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--travis-green)]">
            You → Travis
          </p>
          <div className="rounded-2xl bg-[var(--deep-forest)] px-4 py-3 text-sm leading-snug text-white">
            Cali bachelor for Eitan, March, 8 of us, party mode — hit Andrés…
          </div>
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--canvas)] px-4 py-3 text-sm text-[var(--deep-forest)]">
            Got it — <strong>Eitan&apos;s Bachelor in Cali 2027</strong>. Same origin city?
          </div>
          <div className="flex flex-wrap gap-2">
            {["Yes, same city", "Some of us", "Different cities"].map((o) => (
              <span
                key={o}
                className="rounded-full bg-[var(--travis-green)]/15 px-3 py-1.5 text-xs font-bold text-[var(--deep-forest)]"
              >
                {o}
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (kind === "vote") {
    return (
      <div className="overflow-hidden rounded-[28px] border border-[var(--border)] bg-white shadow-[var(--shadow-float)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[#F0EEE6] px-4 py-3">
          <div className="flex items-center gap-2">
            <Voyager size={28} expression="searching" animate={false} />
            <span className="text-xs font-bold text-[var(--muted-foreground)]">Discover · votes</span>
          </div>
          <span className="rounded-full bg-[var(--travis-green)]/20 px-2.5 py-0.5 text-[10px] font-bold text-[var(--deep-forest)]">
            Live
          </span>
        </div>
        <div className="space-y-3 p-4">
          {[
            { t: "MEX → CLO · morning", s: "$289 · nonstop", v: "yes" as const },
            { t: "Casa Granada · rooftop", s: "$640 · 8 beds", v: "maybe" as const },
            { t: "Andrés Carne de Res", s: "Must-do dinner", v: "yes" as const },
          ].map((row) => (
            <div key={row.t} className="rounded-2xl border border-[var(--border)] bg-[var(--canvas)] p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-[var(--deep-forest)]">{row.t}</p>
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">{row.s}</p>
                </div>
              </div>
              <div className="mt-2.5 flex gap-2">
                {(["Yes", "Maybe", "No"] as const).map((label) => {
                  const on =
                    (row.v === "yes" && label === "Yes") ||
                    (row.v === "maybe" && label === "Maybe");
                  return (
                    <span
                      key={label}
                      className={`flex-1 rounded-xl py-1.5 text-center text-xs font-bold ${
                        on
                          ? label === "Yes"
                            ? "vote-yes ring-2 ring-[var(--deep-forest)]"
                            : "vote-maybe ring-2 ring-[var(--deep-forest)]"
                          : "bg-black/[0.04] text-[var(--muted-foreground)]"
                      }`}
                    >
                      {label}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (kind === "tab") {
    return (
      <div className="overflow-hidden rounded-[28px] border border-[var(--border)] bg-white shadow-[var(--shadow-float)]">
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[#F0EEE6] px-4 py-3">
          <Voyager size={28} expression="found" animate={false} />
          <span className="text-xs font-bold text-[var(--muted-foreground)]">The Tab</span>
        </div>
        <div className="space-y-1 p-4">
          {[
            { n: "Alex", bal: "+$64", good: true },
            { n: "Noah", bal: "−$22", good: false },
            { n: "Alan", bal: "−$42", good: false },
            { n: "Diego", bal: "even", good: true },
          ].map((row) => (
            <div
              key={row.n}
              className="flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold"
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="grid h-8 w-8 place-items-center rounded-full text-xs font-bold text-white"
                  style={{
                    background:
                      row.n === "Alex"
                        ? "#19C76B"
                        : row.n === "Noah"
                          ? "#FF9B62"
                          : row.n === "Alan"
                            ? "#A58BF6"
                            : "#65B8F5",
                  }}
                >
                  {row.n[0]}
                </span>
                {row.n}
              </div>
              <span
                className={
                  row.bal === "even"
                    ? "text-[var(--muted-foreground)]"
                    : row.good
                      ? "text-[var(--travis-green)]"
                      : "text-[#c13515]"
                }
              >
                {row.bal}
              </span>
            </div>
          ))}
          <p className="px-3 pt-2 text-xs text-[var(--muted-foreground)]">
            Alan owes Alex $42 · tracking only
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="overflow-hidden rounded-[28px] shadow-[var(--shadow-float)]"
      style={{
        background: "linear-gradient(165deg, #041f19 0%, #073B30 45%, #19C76B 120%)",
      }}
    >
      <div className="flex flex-col items-center px-6 py-10 text-center text-white">
        <Voyager size={64} expression="celebrating" pose="lift-off" color="#FFDA55" />
        <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/65">
          You&apos;ve been invited to
        </p>
        <p className="mt-2 font-display text-xl font-bold leading-tight">
          Eitan&apos;s Bachelor in Cali 2027
        </p>
        <p className="mt-2 text-sm text-white/75">Pick your seat · claim your lore</p>
        <span className="mt-5 rounded-full border border-white/25 bg-white/15 px-4 py-1.5 text-xs font-bold">
          PIN · optional
        </span>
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
  const y = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : 90]);
  const opacity = useTransform(scrollYProgress, [0, 0.8], [1, 0]);

  return (
    <section
      ref={ref}
      className="relative isolate min-h-[100dvh] overflow-hidden"
      style={{
        background:
          "radial-gradient(ellipse 100% 80% at 80% -10%, rgba(25,199,107,0.45), transparent 50%), radial-gradient(ellipse 70% 60% at -10% 90%, rgba(165,139,246,0.28), transparent 45%), radial-gradient(ellipse 50% 40% at 50% 60%, rgba(101,184,245,0.12), transparent 55%), linear-gradient(168deg, #020f0c 0%, #041f19 28%, #073B30 58%, #0d6b4a 88%, #19C76B 130%)",
      }}
    >
      <div className="landing-noise pointer-events-none absolute inset-0 opacity-50" aria-hidden />
      <div
        className="pointer-events-none absolute -right-24 top-1/4 h-[420px] w-[420px] rounded-full opacity-40 blur-3xl"
        style={{ background: "radial-gradient(circle, #19C76B 0%, transparent 70%)" }}
        aria-hidden
      />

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
        className="relative z-10 mx-auto flex min-h-[calc(100dvh-68px)] max-w-5xl flex-col items-center justify-center px-5 pb-20 pt-4 text-center sm:px-8"
      >
        <motion.div
          initial={reduce ? false : { opacity: 0, scale: 0.94, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.85, ease: EASE }}
          className="flex w-full flex-col items-center"
        >
          <Voyager size={132} expression="idle" pose="lift-off" color="#19C76B" />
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
            <CtaLink href="#product" variant="ghost-dark" className="min-w-[140px]">
              See how
            </CtaLink>
          </div>
        </motion.div>
      </motion.div>

      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-20"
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

      {/* Product promise — tight, no empty cream */}
      <section id="product" className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-16">
        <Reveal>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--travis-green)]">
            The product
          </p>
          <h2 className="mt-3 max-w-3xl font-display text-[clamp(2rem,5vw,3.25rem)] font-bold leading-[1.05] tracking-tight text-[var(--deep-forest)]">
            From “we should go” to{" "}
            <span className="text-[var(--lavender)]">we&apos;re going</span>.
          </h2>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--muted-foreground)] sm:text-lg">
            Private trips. Group votes. A personal Travis for every traveler. The Tab keeps the
            money fair — without another spreadsheet.
          </p>
        </Reveal>

        <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { n: "01", t: "Leader starts from a sentence" },
            { n: "02", t: "Friends join a private invite" },
            { n: "03", t: "The group votes without chaos" },
            { n: "04", t: "Everyone keeps their own Travis" },
          ].map((item, i) => (
            <Reveal key={item.n} delay={i * 0.04}>
              <div className="h-full rounded-2xl border border-[var(--border)] bg-white/80 px-5 py-5">
                <span className="font-display text-2xl font-bold text-[var(--travis-green)]">
                  {item.n}
                </span>
                <p className="mt-2 text-sm font-semibold leading-snug text-[var(--deep-forest)]">
                  {item.t}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Feature stages — dense product visuals */}
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        {FEATURES.map((item, index) => {
          const flip = index % 2 === 1;
          return (
            <section
              key={item.eyebrow}
              className="grid items-center gap-8 border-t border-[var(--border)] py-12 lg:grid-cols-2 lg:gap-12 lg:py-14"
            >
              <Reveal className={flip ? "lg:order-2" : undefined}>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--travis-green)]">
                  {item.eyebrow}
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--deep-forest)] sm:text-[2.35rem] sm:leading-[1.08]">
                  {item.title}
                </h2>
                <p className="mt-3 max-w-md text-base leading-relaxed text-[var(--muted-foreground)]">
                  {item.body}
                </p>
              </Reveal>
              <Reveal delay={0.06} className={flip ? "lg:order-1" : undefined}>
                <ProductMock kind={item.mock} />
              </Reveal>
            </section>
          );
        })}
      </div>

      {/* Wavelength band */}
      <section className="mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-14">
        <Reveal>
          <div
            className="relative overflow-hidden rounded-[32px] px-6 py-14 text-center sm:px-12 sm:py-16"
            style={{
              background:
                "radial-gradient(ellipse 90% 70% at 50% -20%, rgba(165,139,246,0.5), transparent 55%), linear-gradient(150deg, #073B30 0%, #14102a 50%, #A58BF6 140%)",
            }}
          >
            <motion.div
              animate={reduce ? undefined : { y: [0, -10, 0], rotate: [-8, -14, -8] }}
              transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
              className="inline-block"
            >
              <Voyager size={88} expression="celebrating" pose="bank" color="#A58BF6" />
            </motion.div>
            <h2 className="mt-5 font-display text-3xl font-bold text-white sm:text-4xl">
              Everyone on the same wavelength.
            </h2>
            <p className="mx-auto mt-3 max-w-md text-white/80">
              Less planning. More going. The group chat has left the chat.
            </p>
            <div className="mt-8 flex justify-center">
              <CtaLink href="/app" variant="on-dark">
                Start trip
              </CtaLink>
            </div>
          </div>
        </Reveal>
      </section>

      <section className="mx-auto max-w-3xl px-5 pb-16 pt-2 text-center sm:px-8">
        <Reveal>
          <Voyager size={64} expression="idle" pose="hover" className="mx-auto" />
          <h2 className="mt-3 font-display text-2xl font-bold text-[var(--deep-forest)] sm:text-3xl">
            Round up the crew.
          </h2>
          <p className="mt-2 text-sm text-[var(--muted-foreground)] sm:text-base">
            Demo mode works today. Supabase and live AI plug in when you&apos;re ready.
          </p>
          <div className="mt-6 flex justify-center">
            <CtaLink href="/app" variant="primary" className="min-w-[180px]">
              Start trip
            </CtaLink>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-[var(--border)] px-5 py-8 text-center text-sm text-[var(--muted-foreground)] sm:px-8">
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
