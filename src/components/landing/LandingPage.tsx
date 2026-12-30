"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useTransform,
} from "framer-motion";
import { Travis } from "@/components/travis/Travis";
import { HeroTravis } from "@/components/landing/HeroTravis";
import { LandingBotGathering } from "@/components/landing/LandingBotGathering";
import { LandingChromeLock } from "@/components/landing/LandingChromeLock";
import { FloatingStartTripCta } from "@/components/landing/FloatingStartTripCta";
import { GetAppQrWidget } from "@/components/landing/GetAppQrWidget";
import { ScrollTravis } from "@/components/landing/ScrollTravis";
import { FlightTrail, HorizonGlow } from "@/components/landing/TravelMotifs";
import {
  HeroProductPreview,
  MeetTravisCard,
  MockExplore,
  MockGroupChat,
  MockOrganize,
  MockTabs,
  MockVote,
} from "@/components/landing/ProductMocks";
import {
  DarkFooter,
  EveryoneHappySection,
  GroupChatSection,
  TellTravisSection,
} from "@/components/landing/LandingCraftSections";
import { FaqSection } from "@/components/landing/FaqSection";
import {
  DestinationWash,
  SHOW_DESTINATION_SILHOUETTES,
  type DestinationVariant,
} from "@/components/landing/DestinationSilhouettes";

const EASE = [0.16, 1, 0.3, 1] as const;
const GET_BANNER_KEY = "travis_landing_get_banner_dismissed";
/** Matches `landing-band-canvas` so the hero → purple ribbon → next band has zero seam. */
const HERO_FADE_TO = "#F6F5EF";

/** Early, gentle in-view reveals — avoid blank voids on fast mobile scroll. */
const REVEAL_VIEWPORT = { once: true, amount: 0.08, margin: "0px 0px -8% 0px" } as const;
/** Shared band padding + sticky Get banner / fixed desktop header clearance. */
const BAND_PAD =
  "scroll-mt-[3.75rem] px-5 py-14 sm:px-8 sm:py-16 md:scroll-mt-[4.75rem] lg:py-20";

const VOICE = [
  "Drop Travis in the chat",
  "Vote together",
  "Split the tab",
  "Book as one",
  "Travis in control",
];

/**
 * Visual product bands. Workflow steps 03–06 get numbered eyebrows;
 * Meet Travis + Make it happen stay unnumbered. Craft sections own 01–02.
 */
const BENEFITS = [
  {
    id: "meet-travis",
    title: "Meet Travis, your group's travel agent.",
    body: "",
    step: undefined as string | undefined,
    band: "purple" as const,
    destination: undefined,
    Mock: MeetTravisCard,
  },
  {
    id: "happen",
    title: "Make the trip actually happen.",
    body: 'Turn "we should go" texts into real adventures, not dead group chats.',
    step: undefined as string | undefined,
    band: "canvas" as const,
    destination: undefined as DestinationVariant | undefined,
    Mock: MockGroupChat,
  },
  {
    id: "explore",
    title: "Explore & vote together.",
    body: "Shared shortlists for flights, stays, and activities. Decide as a group.",
    step: "03",
    band: "sky" as const,
    destination: undefined as DestinationVariant | undefined,
    Mock: MockExplore,
  },
  {
    id: "organize",
    title: "Everything in one live plan.",
    body: "Everyone stays synced on flights, stays, and changes. No spreadsheets, no buried links.",
    step: "04",
    band: "canvas" as const,
    destination: undefined as DestinationVariant | undefined,
    Mock: MockOrganize,
  },
  {
    id: "tabs",
    title: "Clear tabs, long friendships.",
    body: "Split travel expenses, track every cost, settle payments in one tap.",
    step: "05",
    band: "canvas" as const,
    destination: undefined as DestinationVariant | undefined,
    Mock: MockTabs,
  },
  {
    id: "lock-in",
    title: "Lock it in. Go.",
    body: "Travis books for you. You just pack your bags.",
    step: "06",
    band: "forest" as const,
    destination: undefined as DestinationVariant | undefined,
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
  const inView = useInView(ref, REVEAL_VIEWPORT);
  const reduce = useReducedMotion();

  return (
    <motion.div
      ref={ref}
      className={className}
      initial={reduce ? false : { opacity: 0, y: 18 }}
      animate={inView || reduce ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.55, ease: EASE, delay }}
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
  variant?: "primary" | "get-app" | "secondary" | "on-dark";
  className?: string;
}) {
  const styles =
    variant === "primary"
      ? "bg-[var(--travis-green)] text-white shadow-[0_6px_20px_rgba(25,199,107,0.28)] hover:brightness-105"
      : variant === "get-app"
        ? "bg-[var(--travis-green)] text-white shadow-[0_4px_18px_rgba(25,199,107,0.38)] hover:brightness-105"
        : variant === "secondary"
          ? "border border-black/[0.04] bg-white text-[#111318] shadow-[0_6px_20px_rgba(15,23,42,0.08)] hover:bg-white/95"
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
  // null = unknown (reserve space to avoid sticky-banner CLS on hydrate)
  const [visible, setVisible] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      setVisible(sessionStorage.getItem(GET_BANNER_KEY) !== "1");
    } catch {
      setVisible(true);
    }
  }, []);

  const dismiss = () => {
    setVisible(false);
    try {
      sessionStorage.setItem(GET_BANNER_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  // Reserve the sticky slot before sessionStorage resolves so the hero doesn't jump.
  if (visible === null) {
    return (
      <div
        className="sticky top-0 z-50 h-[57px] md:hidden"
        style={{ contentVisibility: "auto" }}
        aria-hidden
      />
    );
  }

  if (!visible) return null;

  return (
    <div className="sticky top-0 z-50 min-h-[57px] border-b border-black/[0.06] bg-[#D8E9FF]/80 backdrop-blur-md md:hidden">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 sm:gap-3.5 sm:px-8 sm:py-3">
        <div
          className="flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-[var(--travis-green)] shadow-[0_2px_8px_rgba(25,199,107,0.35)] sm:size-11 sm:rounded-[12px]"
          aria-hidden
        >
          <Travis size={26} expression="idle" pose="hover" color="#FFFFFF" animate={false} />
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
          href="/get"
          className="inline-flex h-8 shrink-0 items-center justify-center rounded-full bg-[var(--travis-green)] px-4 text-[13px] font-bold tracking-tight text-white shadow-[0_3px_12px_rgba(25,199,107,0.35)] hover:brightness-105 sm:h-9 sm:px-5"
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
  const visualY = useTransform(scrollYProgress, [0, 1], [reduce ? 0 : 22, reduce ? 0 : -14]);
  const textY = useTransform(scrollYProgress, [0, 1], [reduce ? 0 : 12, reduce ? 0 : -8]);

  const showDestination =
    SHOW_DESTINATION_SILHOUETTES && Boolean(item.destination);

  const bandClass = showDestination
    ? "bg-transparent"
    : item.band === "forest"
      ? "landing-band-forest"
      : item.band === "purple"
        ? "landing-band-purple"
        : item.band === "sky"
          ? "landing-band-sky"
          : "landing-band-canvas";

  const isPurple = item.band === "purple";
  const isForest = item.band === "forest";
  const titleColor = isForest || isPurple ? "text-white" : "text-[var(--deep-forest)]";
  const bodyColor = isPurple
    ? "text-[#E8E0FF]"
    : isForest
      ? "text-white/80"
      : "text-[var(--muted-foreground)]";
  const Mock = item.Mock;

  const headerTheme: HeaderTheme = isPurple || isForest ? "dark" : "light";

  return (
    <section
      ref={ref}
      id={item.id}
      data-benefit={item.id}
      data-header-theme={headerTheme}
      className={`relative flex items-center overflow-hidden ${BAND_PAD} ${
        isPurple ? "-mt-6 !pt-20 sm:-mt-8 sm:!pt-24" : ""
      } ${bandClass}`}
    >
      {showDestination && item.destination ? (
        <DestinationWash variant={item.destination} />
      ) : isPurple ? (
        /* Flat tonal depth — same family as marquee, no soft rainbow washes */
        <div className="pointer-events-none absolute inset-0 z-0" aria-hidden>
          <div className="absolute -right-[12%] top-[-18%] h-[58%] w-[58%] rounded-full bg-[#7B5CFF]" />
          <div className="absolute -left-[18%] bottom-[-22%] h-[48%] w-[48%] rounded-full bg-[#5B3CE8]" />
        </div>
      ) : (
        <HorizonGlow
          variant={
            item.band === "forest" ? "forest" : item.band === "sky" ? "sky" : "green"
          }
        />
      )}

      <div
        className={`relative z-10 mx-auto grid w-full max-w-6xl items-center sm:gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14 lg:py-2 ${
          item.id === "happen" ? "gap-16 sm:gap-14" : "gap-8"
        }`}
      >
        <motion.div
          style={{ y: visualY }}
          className={`relative sm:scale-[1.02] ${flip ? "lg:order-2" : ""}`}
        >
          <Mock />
        </motion.div>

        <motion.div
          style={{ y: textY }}
          className={`${flip ? "lg:order-1" : ""} ${
            item.id === "happen" ? "max-lg:mt-4" : ""
          }`}
        >
          <Reveal>
            {item.step ? (
              <p
                className={`mb-3 font-mono text-[11px] font-bold uppercase tracking-[0.22em] ${
                  isForest ? "text-white/55" : "text-[var(--travis-green)]"
                }`}
              >
                {item.step}
              </p>
            ) : null}
            <h2
              className={`font-display font-bold leading-[1.05] tracking-tight ${titleColor} ${
                isPurple
                  ? "text-[clamp(2.6rem,5.8vw,4.1rem)]"
                  : "text-[clamp(2.35rem,5.2vw,3.75rem)]"
              }`}
            >
              {item.title}
            </h2>
            {item.id === "meet-travis" ? (
              <div className="mt-7 flex flex-nowrap items-center gap-2 sm:gap-3.5">
                {(
                  [
                    // Bright Gathering fills + white labels for crisp KVP badges.
                    { label: "Plan", bg: "#19C76B" },
                    { label: "Book", bg: "#F5B731" },
                    { label: "Organize", bg: "#3B9EFF" },
                    { label: "Settle", bg: "#FF6B57" },
                  ] as const
                ).map((pill) => (
                  <span
                    key={pill.label}
                    className="shrink-0 whitespace-nowrap rounded-full px-3 py-2 font-display text-[13px] font-bold tracking-tight shadow-[0_6px_18px_rgba(11,18,21,0.16)] sm:px-6 sm:py-2.5 sm:text-base"
                    style={{ backgroundColor: pill.bg, color: "#FFFFFF" }}
                  >
                    {pill.label}
                  </span>
                ))}
              </div>
            ) : null}
            {item.body ? (
              <p
                className={`mt-4 max-w-md text-lg leading-relaxed sm:text-xl ${bodyColor} ${
                  isPurple ? "font-medium tracking-tight" : ""
                }`}
              >
                {item.body}
              </p>
            ) : null}
          </Reveal>
        </motion.div>
      </div>
    </section>
  );
}

type HeaderTheme = "light" | "dark";

const HEADER_PROBE_Y = 36;

/** Read which tagged band sits behind the header midpoint. */
function readHeaderTheme(): HeaderTheme {
  const nodes = document.querySelectorAll<HTMLElement>("[data-header-theme]");
  let theme: HeaderTheme = "light";
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.top <= HEADER_PROBE_Y && rect.bottom > HEADER_PROBE_Y) {
      const value = el.dataset.headerTheme;
      if (value === "dark" || value === "light") theme = value;
    }
  }
  return theme;
}

/**
 * Mobile-only chrome inside the hero — scrolls away with the sky.
 * Desktop uses DesktopLandingHeader (fixed outside overflow wrappers).
 */
function MobileLandingHeader() {
  return (
    <header className="relative z-50 flex items-center justify-between bg-transparent px-5 pt-4 sm:px-8 sm:pt-5 md:hidden">
      <Link href="/" className="flex items-center gap-2.5 text-[#111318]">
        <Travis size={34} expression="idle" pose="hover" color="#19C76B" />
        <span className="font-display text-lg font-bold tracking-tight">Travis</span>
      </Link>
      <CtaLink href="/app" variant="get-app" className="h-9 min-w-0 px-4 text-sm sm:px-5">
        Try Now
      </CtaLink>
    </header>
  );
}

/**
 * Desktop fixed chrome — pinned across the whole page, colors follow the band
 * under the header (phantom-style light/dark switch).
 */
function DesktopLandingHeader() {
  const [theme, setTheme] = useState<HeaderTheme>("light");
  const themeRef = useRef<HeaderTheme>("light");

  useEffect(() => {
    let raf = 0;
    const sync = () => {
      raf = 0;
      const next = readHeaderTheme();
      if (next !== themeRef.current) {
        themeRef.current = next;
        setTheme(next);
      }
    };
    const onScrollOrResize = () => {
      if (raf) return;
      raf = requestAnimationFrame(sync);
    };

    sync();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, []);

  const dark = theme === "dark";

  return (
    <header
      className="pointer-events-none fixed inset-x-0 top-0 z-50 hidden bg-transparent md:block"
      data-header-active-theme={theme}
      aria-label="Site"
    >
      <div className="pointer-events-auto flex items-center justify-between px-5 pt-5 sm:px-8">
        <Link
          href="/"
          className={`flex items-center gap-3 transition-colors duration-200 ${
            dark ? "text-white" : "text-[#111318]"
          }`}
        >
          <Travis size={40} expression="idle" pose="hover" color="#19C76B" />
          <span className="font-display text-[24px] font-bold tracking-tight">Travis</span>
        </Link>
        <CtaLink
          href="/app"
          variant="get-app"
          className={`h-9 min-w-0 px-5 text-sm transition-shadow duration-200 ${
            dark ? "ring-2 ring-white/35 shadow-[0_4px_18px_rgba(25,199,107,0.45)]" : ""
          }`}
        >
          Try Now
        </CtaLink>
      </div>
    </header>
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
      data-header-theme="light"
      className="relative isolate min-h-[100dvh] overflow-hidden"
      style={{
        background:
          "radial-gradient(ellipse 95% 60% at 82% -12%, rgba(255,255,255,0.85), transparent 55%), radial-gradient(ellipse 55% 42% at 12% 12%, rgba(255,255,255,0.55), transparent 58%), radial-gradient(ellipse 40% 35% at 88% 48%, rgba(219,234,254,0.65), transparent 60%), linear-gradient(180deg, #CFE4FF 0%, #DBEAFE 26%, #E8F2FF 52%, #EEF6FF 72%, #F3F6F2 90%, #F6F5EF 100%)",
      }}
    >
      <MobileLandingHeader />
      <div className="landing-noise pointer-events-none absolute inset-0 opacity-[0.14]" aria-hidden />

      <motion.div style={{ y: drift }} className="pointer-events-none absolute inset-0" aria-hidden>
        <FlightTrail
          animateDraw
          className="absolute left-[2%] top-[32%] hidden w-[min(400px,38vw)] opacity-20 lg:block xl:left-[4%] xl:top-[30%] xl:w-[min(420px,36vw)]"
          tone="dark"
        />
      </motion.div>

      <motion.div
        style={{ y, opacity }}
        className="relative z-10 mx-auto grid min-h-[calc(100dvh-68px)] w-full max-w-6xl items-center gap-8 px-5 pb-24 pt-4 sm:gap-10 sm:px-8 sm:pb-28 md:min-h-dvh md:pb-24 md:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:gap-10 lg:pb-20 lg:pt-28"
      >
        <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
          <div className="flex flex-col items-center lg:flex-row lg:items-center lg:gap-3 xl:gap-4">
            <HeroTravis />
            <motion.h1
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: reduce ? 0 : 0.52, ease: EASE }}
              className="font-display text-[clamp(3.5rem,12vw,7rem)] font-extrabold leading-[0.9] tracking-[-0.045em] text-[var(--travis-green)]"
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
            <CtaLink href="/app/create?new=1" variant="primary" className="min-w-[168px]">
              Start trip
            </CtaLink>
            <CtaLink href="#meet-travis" variant="secondary" className="min-w-[168px]">
              See how it works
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
    <>
      <LandingChromeLock />
      {/* Outside overflow-x-clip so fixed positioning is never trapped. */}
      <DesktopLandingHeader />
      <GetAppQrWidget />
      <FloatingStartTripCta />
      <div className="landing-root relative overflow-x-clip bg-[var(--canvas)]">
      <GetAppBanner />
      <ScrollTravis />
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

      {/* Full story arc — workflow steps 01–06 start at Drop Travis into the chat. */}
      <BenefitSection item={BENEFITS[0]} index={0} />
      <BenefitSection item={BENEFITS[1]} index={1} />
      <GroupChatSection />
      <TellTravisSection />
      <EveryoneHappySection />
      <BenefitSection item={BENEFITS[2]} index={2} />
      <BenefitSection item={BENEFITS[3]} index={3} />
      <BenefitSection item={BENEFITS[4]} index={4} />
      <BenefitSection item={BENEFITS[5]} index={5} />
      <FaqSection />

      <section
        id="start"
        data-benefit="closing"
        data-header-theme="light"
        className={`relative flex flex-col items-center justify-center overflow-x-clip text-center ${BAND_PAD} sm:py-20 lg:py-24`}
        style={{
          background:
            "radial-gradient(ellipse 65% 50% at 50% 30%, rgba(232,247,238,0.55), transparent 60%), #FAF9F5",
        }}
      >
        <Reveal className="relative z-10 w-full max-w-lg">
          <LandingBotGathering className="mb-2" />
          <h2 className="mt-5 font-display text-[clamp(2.5rem,6vw,3.75rem)] font-bold leading-[1.05] tracking-tight text-[var(--deep-forest)]">
            Start trip.
          </h2>
          <p className="mt-4 text-lg tracking-tight text-[#4B5563] sm:text-xl">
            Try Travis on your next adventure.
          </p>
          <div className="mt-8 flex justify-center">
            <CtaLink href="/app" variant="primary" className="min-w-[180px]">
              Try Now
            </CtaLink>
          </div>
        </Reveal>
      </section>

      <DarkFooter />
      </div>
    </>
  );
}
