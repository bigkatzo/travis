"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import { cn } from "@/lib/utils";

const EASE = [0.16, 1, 0.3, 1] as const;

function PhoneChrome({
  children,
  className,
  dark = false,
}: {
  children: ReactNode;
  className?: string;
  dark?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative mx-auto w-full max-w-[340px] overflow-hidden rounded-[2rem] border shadow-[0_28px_72px_rgba(7,59,48,0.24)] sm:max-w-[360px]",
        dark
          ? "border-white/10 bg-[#041f19]"
          : "border-[var(--deep-forest)]/10 bg-[var(--canvas)]",
        className,
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between px-5 pb-2 pt-3.5 text-[10px] font-semibold tracking-wide",
          dark ? "text-white/55" : "text-[var(--muted-foreground)]",
        )}
      >
        <span>9:41</span>
        <span
          className={cn(
            "absolute left-1/2 top-2.5 h-5 w-20 -translate-x-1/2 rounded-full",
            dark ? "bg-black/50" : "bg-[var(--deep-forest)]/90",
          )}
        />
        <span className="flex gap-1">
          <span className={cn("h-2 w-3 rounded-sm", dark ? "bg-white/40" : "bg-[var(--deep-forest)]/35")} />
          <span className={cn("h-2 w-2 rounded-full", dark ? "bg-white/40" : "bg-[var(--deep-forest)]/35")} />
        </span>
      </div>
      <div className="px-3 pb-4 pt-1">{children}</div>
    </div>
  );
}

function Avatar({
  initials,
  color,
  size = "sm",
}: {
  initials: string;
  color: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full font-bold text-white",
        size === "sm" ? "h-7 w-7 text-[10px]" : "h-9 w-9 text-xs",
      )}
      style={{ background: color }}
    >
      {initials}
    </span>
  );
}

/** Section 01 — chaotic group chat vs clean Travis plan. */
export function MockGroupChat({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const bubbles = [
    { who: "A", color: "#65B8F5", side: "left" as const, text: "anyone looked at flights??" },
    { who: "M", color: "#A58BF6", side: "right" as const, text: "I sent 3 links last week 😅" },
    { who: "J", color: "#FF9B62", side: "left" as const, text: "wait which weekend again" },
    { who: "A", color: "#65B8F5", side: "left" as const, text: "can we just pick something" },
  ];

  return (
    /* pb clears the absolute Travis-plan card (-bottom-6) + soft shadow + mobile breathing room before the headline */
    <div className={cn("relative pb-40 sm:pb-28 lg:pb-16", className)}>
      <PhoneChrome>
        <div className="mb-3 flex items-center gap-2 rounded-2xl bg-white/80 px-3 py-2 shadow-sm">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-[#ebe9e0]">
            <span className="h-3 w-3 rounded-sm bg-[var(--deep-forest)]/35" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-[var(--deep-forest)]">Trip ideas (unread)</p>
            <p className="text-[10px] text-[var(--muted-foreground)]">47 messages · pinned chaos</p>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {bubbles.map((b, i) => (
            <motion.div
              key={`${b.text}-${i}`}
              className={cn("flex items-end gap-1.5", b.side === "right" && "flex-row-reverse")}
              initial={reduce ? false : { opacity: 0, y: 10 }}
              whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.45, delay: 0.08 * i, ease: EASE }}
            >
              <Avatar initials={b.who} color={b.color} />
              <div
                className={cn(
                  "max-w-[78%] rounded-2xl px-3 py-2 text-[11px] leading-snug",
                  b.side === "right"
                    ? "rounded-br-md bg-[var(--deep-forest)] text-white"
                    : "rounded-bl-md bg-white text-[var(--deep-forest)] shadow-sm",
                )}
              >
                {b.text}
              </div>
            </motion.div>
          ))}
        </div>
      </PhoneChrome>

      <motion.div
        className="absolute -bottom-6 -right-2 w-[78%] sm:-right-4 sm:w-[72%]"
        initial={reduce ? false : { opacity: 0, y: 18, rotate: 4 }}
        whileInView={reduce ? undefined : { opacity: 1, y: 0, rotate: 2 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.7, delay: 0.25, ease: EASE }}
      >
        <div className="overflow-hidden rounded-2xl border border-[var(--travis-green)]/25 bg-white p-3 shadow-[0_18px_40px_rgba(7,59,48,0.18)]">
          <div className="mb-2 flex items-center gap-2">
            <Voyager size={28} expression="thinking" pose="cruise" animate={false} />
            <div>
              <p className="text-[11px] font-bold text-[var(--deep-forest)]">Travis plan</p>
              <p className="text-[10px] text-[var(--muted-foreground)]">One plan. Everyone in.</p>
            </div>
          </div>
          <div className="space-y-1.5">
            {["Flights shortlist", "3 stays to vote", "Sat dinner pinned"].map((row) => (
              <div
                key={row}
                className="flex items-center gap-2 rounded-xl bg-[var(--canvas)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--deep-forest)]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--travis-green)]" />
                {row}
              </div>
            ))}
          </div>
        </div>
      </motion.div>
    </div>
  );
}

const MEET_TRAVIS_HELLO = "Hello!";
const MEET_TRAVIS_REST = "Where are we heading?";
const MEET_TRAVIS_LINE = `${MEET_TRAVIS_HELLO} ${MEET_TRAVIS_REST}`;
const MEET_TRAVIS_DOTS_MS = 450;
const MEET_TRAVIS_CHAR_MS = 40;

/**
 * Prefer one line; on very narrow viewports break after "Hello!" so `w-max`
 * shrink-wraps to the longer second line (no leftover right-side gap).
 */
function MeetTravisPhrase({ text }: { text: string }) {
  if (text.length <= MEET_TRAVIS_HELLO.length) {
    return <span className="whitespace-nowrap">{text}</span>;
  }
  const rest = text.slice(MEET_TRAVIS_HELLO.length).replace(/^\s/, "");
  return (
    <>
      <span className="whitespace-nowrap">{MEET_TRAVIS_HELLO}</span>
      <span className="whitespace-nowrap max-[300px]:hidden"> </span>
      <br className="hidden max-[300px]:inline" />
      <span className="whitespace-nowrap">{rest}</span>
    </>
  );
}

/**
 * Typewriter for Meet Travis bubble.
 * One effect owns the full sequence so React Strict Mode cleanup + remount
 * restarts cleanly (no phase==="idle" gate that can stick on dots forever).
 */
function MeetTravisTypewriter({ active, reduce }: { active: boolean; reduce: boolean }) {
  const [phase, setPhase] = useState<"idle" | "dots" | "typing" | "done">(
    reduce ? "done" : "idle",
  );
  const [chars, setChars] = useState(reduce ? MEET_TRAVIS_LINE.length : 0);

  useEffect(() => {
    if (reduce) {
      setPhase("done");
      setChars(MEET_TRAVIS_LINE.length);
      return;
    }
    if (!active) return;

    let cancelled = false;
    let timeoutId = 0;

    const schedule = (fn: () => void, ms: number) => {
      timeoutId = window.setTimeout(fn, ms);
    };

    setPhase("dots");
    setChars(0);

    schedule(() => {
      if (cancelled) return;
      setPhase("typing");
      let i = 0;
      const typeNext = () => {
        if (cancelled) return;
        i += 1;
        setChars(i);
        if (i >= MEET_TRAVIS_LINE.length) {
          setPhase("done");
          return;
        }
        schedule(typeNext, MEET_TRAVIS_CHAR_MS);
      };
      schedule(typeNext, MEET_TRAVIS_CHAR_MS);
    }, MEET_TRAVIS_DOTS_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [active, reduce]);

  const visible = MEET_TRAVIS_LINE.slice(0, chars);
  const showCaret = phase === "typing" || phase === "done";

  return (
    <p
      className="relative w-max font-display text-base font-bold leading-snug tracking-tight text-[#0B1215] sm:text-[17px]"
      aria-label={MEET_TRAVIS_LINE}
    >
      {/* Invisible full string reserves width/height so the bubble never jumps */}
      <span className="invisible block select-none" aria-hidden>
        <MeetTravisPhrase text={MEET_TRAVIS_LINE} />
        {/* Match caret advance so the bubble stays snug when the caret is visible */}
        <span className="ml-0.5 inline-block h-[1.05em] w-[2px] align-middle" />
      </span>
      <span className="absolute inset-0 flex items-center">
        {phase === "dots" || phase === "idle" ? (
          <span className="inline-flex items-center gap-1.5 pl-0.5" aria-hidden>
            {[0, 1, 2].map((i) => (
              <motion.span
                key={i}
                className="size-1.5 rounded-full bg-[#0B1215]/35"
                animate={{ opacity: [0.25, 1, 0.25], y: [0, -2, 0] }}
                transition={{
                  duration: 0.9,
                  repeat: Infinity,
                  ease: "easeInOut",
                  delay: i * 0.16,
                }}
              />
            ))}
          </span>
        ) : (
          <span>
            <MeetTravisPhrase text={visible} />
            {showCaret && (
              <motion.span
                className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[0.12em] rounded-sm bg-[var(--travis-green)] align-middle"
                animate={{ opacity: [1, 0, 1] }}
                transition={{ duration: 0.9, repeat: Infinity, ease: "linear" }}
                aria-hidden
              />
            )}
          </span>
        )}
      </span>
    </p>
  );
}

/** Section 02 — Meet Travis, smiling agent with speech bubble (on purple band). */
export function MeetTravisCard({ className }: { className?: string }) {
  const reduce = useReducedMotion() ?? false;
  const bubbleRef = useRef<HTMLDivElement>(null);
  const inView = useInView(bubbleRef, { once: true, amount: 0.1 });

  return (
    <div
      className={cn(
        "relative mx-auto flex min-h-[340px] w-full max-w-[500px] items-center justify-center overflow-visible pt-12 sm:min-h-[420px] sm:pt-14",
        className,
      )}
    >
      <motion.div
        className="relative z-10 mt-6 sm:mt-8"
        animate={reduce ? undefined : { y: [0, -14, 0], rotate: [-4, -8, -4] }}
        transition={
          reduce
            ? undefined
            : { duration: 3.4, repeat: Infinity, ease: "easeInOut" }
        }
      >
        {/* Soft green ambient glow — pops against purple */}
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl sm:h-80 sm:w-80"
          style={{
            background:
              "radial-gradient(circle, rgba(25,199,107,0.58) 0%, rgba(25,199,107,0.18) 48%, transparent 70%)",
          }}
          aria-hidden
        />
        <span className="sm:hidden">
          <Voyager size={220} expression="celebrating" pose="hover" color="#19C76B" />
        </span>
        <span className="hidden sm:inline-flex">
          <Voyager size={252} expression="celebrating" pose="hover" color="#19C76B" />
        </span>
      </motion.div>

      <motion.div
        ref={bubbleRef}
        className="absolute left-1/2 top-0 z-20 w-max -translate-x-1/2 sm:left-auto sm:right-0 sm:translate-x-0"
        initial={reduce ? false : { opacity: 0, y: 14, scale: 0.94 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.15 }}
        animate={reduce ? undefined : { y: [0, -7, 0] }}
        transition={
          reduce
            ? { duration: 0.5, ease: EASE }
            : {
                opacity: { duration: 0.55, ease: EASE },
                scale: { duration: 0.55, ease: EASE },
                y: {
                  duration: 3.8,
                  repeat: Infinity,
                  ease: "easeInOut",
                  delay: 0.45,
                },
              }
        }
      >
        <div className="relative w-max rounded-[22px] bg-white px-4 py-3.5 shadow-[0_18px_44px_rgba(45,20,120,0.28)] sm:px-5 sm:py-4">
          {/* Curved iMessage-style chat tail — bottom-left, pointing down toward Travis */}
          <svg
            className="pointer-events-none absolute -bottom-[14px] left-6 h-[18px] w-[24px] drop-shadow-[0_6px_10px_rgba(45,20,120,0.12)] sm:left-8"
            viewBox="0 0 24 18"
            aria-hidden
          >
            <path
              d="M2 0c.6 7.2-.4 12.4-2 17.2C8.2 12.6 15 7.2 21.5 0H2Z"
              fill="#FFFFFF"
            />
          </svg>
          <MeetTravisTypewriter active={inView} reduce={reduce} />
        </div>
      </motion.div>
    </div>
  );
}

/** Section 03 — shared flight / stay options. */
export function MockExplore({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const flights = [
    {
      route: "MEX → CLO",
      meta: "Nonstop · 5h 10m",
      price: "$289",
      tag: "Group pick",
      accent: "#19C76B",
    },
    {
      route: "MEX → CLO",
      meta: "1 stop · red-eye",
      price: "$219",
      tag: "Cheaper",
      accent: "#65B8F5",
    },
  ];
  const stay = {
    title: "Casa Granada",
    meta: "Whole house · rooftop · 8 beds",
    price: "$640",
    votes: 4,
  };

  return (
    <div className={cn("relative", className)}>
      <PhoneChrome>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-[var(--deep-forest)]">Explore</p>
            <p className="text-[10px] text-[var(--muted-foreground)]">Shared shortlist · vote fast</p>
          </div>
          <Voyager size={32} expression="searching" pose="bank" animate={false} />
        </div>

        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--travis-green)]">
          Flights
        </p>
        <div className="mb-3 flex flex-col gap-2">
          {flights.map((f, i) => (
            <motion.div
              key={f.route + f.price}
              className="rounded-2xl bg-white p-3 shadow-sm"
              initial={reduce ? false : { opacity: 0, x: 16 }}
              whileInView={reduce ? undefined : { opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.5, delay: 0.1 * i, ease: EASE }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-[var(--deep-forest)]">{f.route}</p>
                  <p className="text-[10px] text-[var(--muted-foreground)]">{f.meta}</p>
                </div>
                <p className="text-sm font-extrabold text-[var(--deep-forest)]">{f.price}</p>
              </div>
              <span
                className="mt-2 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                style={{ background: f.accent }}
              >
                {f.tag}
              </span>
            </motion.div>
          ))}
        </div>

        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--sky)]">
          Stays
        </p>
        <motion.div
          className="overflow-hidden rounded-2xl bg-white shadow-sm"
          initial={reduce ? false : { opacity: 0, y: 12 }}
          whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.55, delay: 0.2, ease: EASE }}
        >
          <div
            className="relative h-24 w-full bg-cover bg-center"
            style={{
              backgroundImage:
                "linear-gradient(180deg, transparent 30%, rgba(7,59,48,0.55)), url(/plan/stays/casa-granada.jpg)",
            }}
          >
            <span className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[var(--deep-forest)]">
              Stay
            </span>
          </div>
          <div className="p-3">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm font-bold text-[var(--deep-forest)]">{stay.title}</p>
                <p className="text-[10px] text-[var(--muted-foreground)]">{stay.meta}</p>
              </div>
              <p className="text-sm font-extrabold">{stay.price}</p>
            </div>
            <div className="mt-2 flex -space-x-1.5">
              {["#19C76B", "#A58BF6", "#FF9B62", "#65B8F5"].map((c, i) => (
                <Avatar key={c} initials={["A", "M", "J", "S"][i]} color={c} />
              ))}
              <span className="ml-2 self-center text-[10px] font-semibold text-[var(--muted-foreground)]">
                {stay.votes} looking
              </span>
            </div>
          </div>
        </motion.div>
      </PhoneChrome>
    </div>
  );
}

/** Live itinerary phone, matching the light card system of Explore and Tabs. */
export function MockOrganize({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const days = ["Fri", "Sat", "Sun"];
  const items = [
    { time: "14:25", kind: "Flight", title: "TLV → MAD", status: "Confirmed" },
    { time: "16:40", kind: "Stay", title: "Chamberí check-in", status: "Booked" },
    { time: "20:00", kind: "Activity", title: "Group dinner", status: "Voting" },
  ];

  return (
    <div className={cn("relative", className)}>
      <PhoneChrome>
        <div className="mb-3 flex items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#19C76B] shadow-[0_6px_16px_rgba(25,199,107,0.35)]">
            <Voyager size={22} expression="idle" pose="hover" color="#FFFFFF" animate={false} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--deep-forest)]">Travis</p>
            <p className="truncate text-[10px] text-[var(--muted-foreground)]">
              Madrid · May 26–Jun 1
            </p>
          </div>
        </div>

        <div className="mb-3 flex gap-1.5" role="tablist" aria-label="Trip days">
          {days.map((day, i) => (
            <span
              key={day}
              className={cn(
                "rounded-full px-3 py-1 text-[11px] font-bold",
                i === 0
                  ? "bg-[#19C76B] text-white shadow-[0_4px_12px_rgba(25,199,107,0.28)]"
                  : "bg-white text-[var(--deep-forest)] shadow-sm",
              )}
            >
              {day}
            </span>
          ))}
        </div>

        <div className="space-y-2">
          {items.map((item, i) => (
            <motion.div
              key={item.title}
              className="rounded-2xl bg-white p-3 shadow-sm"
              initial={reduce ? false : { opacity: 0, y: 12 }}
              whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.45, delay: 0.08 * i, ease: EASE }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold tracking-wide text-[var(--muted-foreground)]">
                    {item.time}
                  </p>
                  <p className="text-sm font-bold text-[var(--deep-forest)]">{item.title}</p>
                </div>
                <span className="shrink-0 rounded-full bg-[#E8F7EE] px-2 py-0.5 text-[10px] font-bold text-[#19C76B]">
                  {item.status}
                </span>
              </div>
              <span className="mt-2 inline-flex rounded-full bg-[var(--canvas)] px-2 py-0.5 text-[10px] font-bold text-[var(--deep-forest)]">
                {item.kind}
              </span>
            </motion.div>
          ))}
        </div>

        <motion.div
          className="mt-3 flex items-center justify-between rounded-2xl bg-[#19C76B] px-3 py-2.5 text-white"
          initial={reduce ? false : { opacity: 0, y: 10 }}
          whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.5, delay: 0.28, ease: EASE }}
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
            <Voyager size={18} expression="idle" pose="hover" color="#FFFFFF" animate={false} />
            Live plan
          </span>
          <span className="text-[10px] font-semibold text-white/90">Fri set · in sync</span>
        </motion.div>
      </PhoneChrome>
    </div>
  );
}

function CurrencyCoin({
  symbol,
  className,
  tone = "forest",
}: {
  symbol: string;
  className?: string;
  tone?: "forest" | "green" | "sky" | "cream";
}) {
  const tones = {
    forest: "border-[var(--deep-forest)]/12 bg-[var(--deep-forest)] text-white",
    green: "border-[var(--travis-green)]/25 bg-[#E8F7EE] text-[var(--travis-green)]",
    sky: "border-[#65B8F5]/30 bg-[#EFF7FD] text-[#2B7AB8]",
    cream: "border-black/[0.06] bg-white text-[var(--deep-forest)]",
  } as const;

  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid size-9 place-items-center rounded-full border font-display text-[15px] font-bold leading-none shadow-[0_10px_24px_rgba(7,59,48,0.14)] sm:size-10 sm:text-base",
        tones[tone],
        className,
      )}
    >
      {symbol}
    </span>
  );
}

/** Section 05 — Travis as floating financial hub (no phone frame). */
export function MockTabs({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const friends = [
    { who: "A", color: "#65B8F5" },
    { who: "M", color: "#A58BF6" },
    { who: "J", color: "#FF9B62" },
    { who: "S", color: "#19C76B" },
  ];
  const settlements = [
    {
      from: { who: "J", name: "Jon", color: "#FF9B62" },
      to: { who: "A", name: "Arik", color: "#65B8F5" },
      amount: "$118",
      rotate: -1.5,
    },
    {
      from: { who: "S", name: "Sofi", color: "#19C76B" },
      to: { who: "M", name: "Maia", color: "#A58BF6" },
      amount: "€42",
      rotate: 1.5,
    },
  ];

  return (
    <div
      className={cn(
        "relative mx-auto w-full max-w-[360px] overflow-visible px-3 pt-3 sm:max-w-[400px] sm:px-5 sm:pt-4",
        className,
      )}
    >
      {/* Soft mint atmosphere — not a phone bezel */}
      <div
        className="pointer-events-none absolute left-1/2 top-[38%] h-[58%] w-[78%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#E8F7EE]/70 blur-2xl"
        aria-hidden
      />

      {/* Floating currency chips — € sits clear of the €1,200 total */}
      <motion.div
        className="pointer-events-none absolute right-0 top-0 z-20 translate-x-3 -translate-y-4 sm:right-0 sm:translate-x-4 sm:-translate-y-5"
        initial={reduce ? false : { opacity: 0, y: 10, scale: 0.9 }}
        whileInView={reduce ? undefined : { opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.55, delay: 0.12, ease: EASE }}
        aria-hidden
      >
        <CurrencyCoin symbol="€" tone="green" className="rotate-[8deg]" />
      </motion.div>
      <motion.div
        className="pointer-events-none absolute left-1 top-[46%] z-20 sm:left-2"
        initial={reduce ? false : { opacity: 0, x: -8, scale: 0.9 }}
        whileInView={reduce ? undefined : { opacity: 1, x: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.55, delay: 0.22, ease: EASE }}
        aria-hidden
      >
        <CurrencyCoin symbol="$" tone="forest" className="-rotate-[10deg]" />
      </motion.div>
      <motion.div
        className="pointer-events-none absolute right-1 bottom-[22%] z-20 sm:right-2"
        initial={reduce ? false : { opacity: 0, y: 12, scale: 0.9 }}
        whileInView={reduce ? undefined : { opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.55, delay: 0.32, ease: EASE }}
        aria-hidden
      >
        <CurrencyCoin symbol="£" tone="cream" className="rotate-[-6deg]" />
      </motion.div>

      {/* 1 — Split booking payment (serrated paper-receipt outline only) */}
      <motion.div
        className="relative z-10"
        initial={reduce ? false : { opacity: 0, y: 18 }}
        whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.6, delay: 0.05, ease: EASE }}
        style={{
          filter:
            "drop-shadow(0 22px 34px rgba(13,43,29,0.13)) drop-shadow(0 2px 4px rgba(13,43,29,0.05))",
        }}
      >
        <div
          className="relative bg-white"
          style={{
            WebkitMaskImage:
              "radial-gradient(circle at 50% 0, transparent 6.5px, #000 7px), radial-gradient(circle at 50% 100%, transparent 6.5px, #000 7px), linear-gradient(#000,#000)",
            WebkitMaskSize: "20px 10px, 20px 10px, 100% calc(100% - 18px)",
            WebkitMaskPosition: "0 0, 0 100%, 0 9px",
            WebkitMaskRepeat: "repeat-x, repeat-x, no-repeat",
            maskImage:
              "radial-gradient(circle at 50% 0, transparent 6.5px, #000 7px), radial-gradient(circle at 50% 100%, transparent 6.5px, #000 7px), linear-gradient(#000,#000)",
            maskSize: "20px 10px, 20px 10px, 100% calc(100% - 18px)",
            maskPosition: "0 0, 0 100%, 0 9px",
            maskRepeat: "repeat-x, repeat-x, no-repeat",
          }}
        >
          {/* Header / price — content unchanged */}
          <div className="px-4 pb-3.5 pt-[22px] sm:px-5 sm:pb-4 sm:pt-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--travis-green)]">
                  Booking
                </p>
                <p className="mt-1 truncate text-base font-extrabold text-[var(--deep-forest)] sm:text-lg">
                  Chamberí Villa
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">Madrid · May 26–Jun 1</p>
              </div>
              <div className="shrink-0 pr-1 text-right sm:pr-2">
                <p className="text-xl font-extrabold tracking-tight text-[var(--deep-forest)] sm:text-2xl">
                  €1,200
                </p>
                <div className="mt-1 flex justify-end gap-1">
                  {(["$", "€", "£"] as const).map((s) => (
                    <span
                      key={s}
                      className="grid size-5 place-items-center rounded-full bg-[#E8F7EE] text-[10px] font-bold text-[var(--travis-green)]"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Dashed divider (no side notches) */}
          <div className="mx-4 border-t border-dashed border-[var(--deep-forest)]/20 sm:mx-5" aria-hidden />

          {/* Stub — split — content unchanged */}
          <div className="px-4 pb-[22px] pt-3.5 sm:px-5 sm:pb-6 sm:pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold text-[var(--deep-forest)]/70">
                Split 4 ways · €300 ea
              </p>
              <div className="flex -space-x-1.5">
                {friends.map((f) => (
                  <Avatar key={f.who} initials={f.who} color={f.color} />
                ))}
              </div>
            </div>
            <div className="flex h-2.5 overflow-hidden rounded-full">
              {friends.map((f) => (
                <span
                  key={f.who}
                  className="h-full flex-1 first:rounded-l-full last:rounded-r-full"
                  style={{ background: f.color }}
                />
              ))}
            </div>
          </div>
        </div>
      </motion.div>

      {/* Connector: booking → Travis hub (tight) */}
      <div className="relative z-[5] mx-auto h-4 w-full max-w-[140px] sm:h-5" aria-hidden>
        <svg className="h-full w-full" viewBox="0 0 140 20" fill="none" preserveAspectRatio="none">
          <motion.path
            d="M70 1 C70 7 70 12 70 19"
            stroke="var(--travis-green)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray="4 5"
            opacity={0.45}
            initial={reduce ? false : { pathLength: 0, opacity: 0 }}
            whileInView={reduce ? undefined : { pathLength: 1, opacity: 0.45 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.7, delay: 0.2, ease: EASE }}
          />
        </svg>
      </div>

      {/* 2 — Bare Voyager hub (no badge, no legend) */}
      <motion.div
        className="relative z-10 flex justify-center"
        initial={reduce ? false : { opacity: 0, y: 10, scale: 0.94 }}
        whileInView={reduce ? undefined : { opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.55, delay: 0.18, ease: EASE }}
      >
        <Voyager size={48} expression="found" pose="hover" animate={!reduce} />
      </motion.div>

      {/* Connector: hub → settlements (tight) */}
      <div className="relative z-[5] mx-auto h-5 w-full max-w-[280px] sm:h-5" aria-hidden>
        <svg className="h-full w-full" viewBox="0 0 280 20" fill="none" preserveAspectRatio="none">
          <motion.path
            d="M140 1 C140 8 72 11 48 19"
            stroke="var(--travis-green)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray="4 5"
            opacity={0.4}
            initial={reduce ? false : { pathLength: 0, opacity: 0 }}
            whileInView={reduce ? undefined : { pathLength: 1, opacity: 0.4 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.65, delay: 0.28, ease: EASE }}
          />
          <motion.path
            d="M140 1 C140 8 208 11 232 19"
            stroke="var(--travis-green)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray="4 5"
            opacity={0.4}
            initial={reduce ? false : { pathLength: 0, opacity: 0 }}
            whileInView={reduce ? undefined : { pathLength: 1, opacity: 0.4 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.65, delay: 0.34, ease: EASE }}
          />
        </svg>
      </div>

      {/* 3 — Friend-to-friend settlements */}
      <div className="relative z-10 grid grid-cols-2 gap-2 sm:gap-3">
        {settlements.map((s, i) => (
          <motion.div
            key={s.amount}
            className="rounded-2xl border border-black/[0.05] bg-white px-2.5 py-2.5 shadow-[0_14px_32px_rgba(7,59,48,0.11)] sm:px-3 sm:py-3"
            style={{ transform: `rotate(${s.rotate}deg)` }}
            initial={reduce ? false : { opacity: 0, y: 16 }}
            whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.5, delay: 0.28 + i * 0.08, ease: EASE }}
          >
            <div className="flex items-center gap-1.5">
              <Avatar initials={s.from.who} color={s.from.color} />
              <span className="text-[10px] font-bold text-[var(--deep-forest)]/35" aria-hidden>
                →
              </span>
              <Avatar initials={s.to.who} color={s.to.color} />
            </div>
            <p className="mt-2 text-[11px] font-bold leading-tight text-[var(--deep-forest)] sm:text-[12px]">
              {s.from.name} → {s.to.name}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <p className="text-[13px] font-extrabold text-[var(--deep-forest)]">{s.amount}</p>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F7EE] px-1.5 py-0.5 text-[9px] font-bold text-[var(--travis-green)] sm:text-[10px]">
                <span className="grid size-3 place-items-center rounded-full bg-[var(--travis-green)] text-[7px] leading-none text-white">
                  ✓
                </span>
                Paid
              </span>
            </div>
          </motion.div>
        ))}
      </div>

      {/* Resolution badge */}
      <motion.div
        className="relative z-20 mx-auto mt-3 w-fit sm:mt-3.5"
        initial={reduce ? false : { opacity: 0, y: 14, scale: 0.96 }}
        whileInView={reduce ? undefined : { opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.55, delay: 0.42, ease: EASE }}
      >
        <div className="inline-flex items-center gap-2 rounded-full border border-[var(--travis-green)]/25 bg-white px-4 py-2.5 shadow-[0_16px_36px_rgba(25,199,107,0.2)]">
          <span className="grid size-5 place-items-center rounded-full bg-[var(--travis-green)] text-[11px] font-bold text-white">
            ✓
          </span>
          <span className="text-[13px] font-extrabold text-[var(--deep-forest)]">
            All settled · $0 owed
          </span>
        </div>
      </motion.div>
    </div>
  );
}

/** Section 05 — group voting moment. */
export function MockVote({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const options = [
    { title: "Morning nonstop", votes: { yes: 4, maybe: 1, no: 0 }, lead: true },
    { title: "Red-eye + save $70", votes: { yes: 1, maybe: 2, no: 2 }, lead: false },
  ];

  return (
    <div className={cn("relative", className)}>
      <PhoneChrome>
        <div className="mb-3 flex items-center gap-2">
          <Voyager size={34} expression="celebrating" pose="lift-off" animate={false} />
          <div>
            <p className="text-sm font-bold text-[var(--deep-forest)]">Flight vote</p>
            <p className="text-[10px] text-[var(--muted-foreground)]">Agree · then book</p>
          </div>
        </div>

        <div className="space-y-2.5">
          {options.map((o, i) => (
            <motion.div
              key={o.title}
              className={cn(
                "rounded-2xl border p-3",
                o.lead
                  ? "border-[var(--travis-green)]/40 bg-[#eaf7ec]"
                  : "border-transparent bg-white shadow-sm",
              )}
              initial={reduce ? false : { opacity: 0, scale: 0.96 }}
              whileInView={reduce ? undefined : { opacity: 1, scale: 1 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.5, delay: 0.12 * i, ease: EASE }}
            >
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-bold text-[var(--deep-forest)]">{o.title}</p>
                {o.lead && (
                  <span className="rounded-full bg-[var(--travis-green)] px-2 py-0.5 text-[10px] font-bold text-white">
                    Leading
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                {(
                  [
                    ["Yes", o.votes.yes, "vote-yes"],
                    ["Maybe", o.votes.maybe, "vote-maybe"],
                    ["No", o.votes.no, "vote-no"],
                  ] as const
                ).map(([label, count, cls]) => (
                  <span
                    key={label}
                    className={cn(
                      "flex flex-1 items-center justify-center gap-1 rounded-full py-1.5 text-[10px] font-bold",
                      cls,
                    )}
                  >
                    {label} · {count}
                  </span>
                ))}
              </div>
            </motion.div>
          ))}
        </div>

        <motion.div
          className="mt-3 rounded-2xl bg-[var(--travis-green)] px-3 py-3 text-center"
          initial={reduce ? false : { opacity: 0, y: 12 }}
          whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.55, delay: 0.3, ease: EASE }}
        >
          <p className="text-xs font-bold text-[#0B1215]">Book when everyone&apos;s in</p>
          <p className="mt-0.5 text-[10px] text-[#0B1215]/70">Idea → boarding pass</p>
        </motion.div>
      </PhoneChrome>
    </div>
  );
}

/** Hero product preview — weekend plan phone with ready-to-book accent. */
export function HeroProductPreview({ className }: { className?: string }) {
  const reduce = useReducedMotion();

  return (
    <div className={cn("relative mx-auto w-full max-w-[340px] pb-6", className)}>
      <motion.div
        className="relative z-10"
        initial={reduce ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.9, delay: 0.15, ease: EASE }}
      >
        <PhoneChrome className="shadow-[0_28px_64px_rgba(15,40,80,0.16),0_8px_24px_rgba(15,40,80,0.08)]">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-[var(--deep-forest)]">Weekend plan</p>
              <p className="text-[10px] text-[var(--muted-foreground)]">Invite friends · group votes</p>
            </div>
            <Voyager size={36} expression="idle" pose="hover" animate={false} />
          </div>
          <div className="space-y-2">
            {[
              { label: "Flight", value: "Morning nonstop", status: "Agreed" },
              { label: "Stay", value: "Casa Granada", status: "Voting" },
              { label: "Sat", value: "Dinner + salsa", status: "Pinned" },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between rounded-xl bg-white px-3 py-2.5 shadow-sm"
              >
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--travis-green)]">
                    {row.label}
                  </p>
                  <p className="text-xs font-semibold text-[var(--deep-forest)]">{row.value}</p>
                </div>
                <span className="rounded-full bg-[var(--canvas)] px-2 py-0.5 text-[10px] font-bold text-[var(--deep-forest)]">
                  {row.status}
                </span>
              </div>
            ))}
          </div>
        </PhoneChrome>
      </motion.div>

      <motion.div
        className="absolute -bottom-1 right-2 z-20 w-[min(210px,68%)] rotate-[2deg] sm:right-0 sm:w-[200px]"
        initial={reduce ? false : { opacity: 0, y: 10, rotate: 2 }}
        animate={{ opacity: 1, y: 0, rotate: 2 }}
        transition={{ duration: 0.7, delay: reduce ? 0 : 0.45, ease: EASE }}
      >
        <motion.div
          animate={reduce ? undefined : { y: [0, 5, 0] }}
          transition={{ duration: 4.8, repeat: Infinity, ease: "easeInOut", delay: 0.4 }}
          className="rounded-2xl bg-[var(--travis-green)] px-3.5 py-3 shadow-[0_14px_36px_rgba(25,199,107,0.38)]"
        >
          <div className="flex items-center gap-2.5">
            <Voyager size={28} expression="celebrating" pose="lift-off" color="#FFDA55" animate={false} />
            <div>
              <p className="text-[11px] font-bold leading-tight text-white">Everyone&apos;s in</p>
              <p className="text-[10px] leading-tight text-white/80">Ready to book</p>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}
