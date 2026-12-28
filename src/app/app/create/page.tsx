"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { Travis } from "@/components/travis/Travis";
import { TravisChatHero } from "@/components/travis-chat";
import { useDemoStore } from "@/lib/demo-store";
import { coverForDestination } from "@/lib/trip-covers";

type Phase = "compose" | "planning" | "saving" | "error";

const SAMPLE =
  "Family trip to Madrid for Rafa and Maia's wedding at Castillo de Viñuelas, late May 2027. 7 of us: Arik, Batya, Adina, Eitan & Gabi, Noy & Sebas. Need flights TLV-MAD, stays near Chamberí / Malasaña, a Toledo day trip, and group dinners. Mix of couples and shared rooms.";

const STARTERS = [
  { label: "Madrid wedding · 7", prompt: SAMPLE },
  {
    label: "We want to ski",
    prompt: "We want to ski with 6 friends",
  },
  {
    label: "Eurotrip",
    prompt: "Eurotrip for 4 friends, 2 weeks",
  },
] as const;

const PLAN_BEATS = [
  "Reading your trip",
  "Ranking flights",
  "Ranking stays",
  "Date savings",
] as const;

export default function CreateTripPage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { ready, createTripFromIntake, finalizeTrip } = useDemoStore();

  const [phase, setPhase] = useState<Phase>("compose");
  const [raw, setRaw] = useState("");
  const [beat, setBeat] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const fade = reduceMotion
    ? undefined
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  useEffect(() => {
    if (phase !== "planning" && phase !== "saving") return;
    const timer = window.setInterval(() => {
      setBeat((b) => (b + 1) % PLAN_BEATS.length);
    }, 1400);
    return () => window.clearInterval(timer);
  }, [phase]);

  async function onComposeSend() {
    const text = raw.trim();
    if (text.length < 8) return;
    setError(null);
    setPhase("planning");
    setBeat(0);

    try {
      const planRes = await fetch("/api/trips/plan-from-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const planJson = (await planRes.json()) as {
        ok?: boolean;
        error?: string;
        plan?: unknown;
        recommendations?: unknown;
        dateMatrix?: unknown;
        advocacyHighlights?: unknown;
      };

      if (!planRes.ok || !planJson.ok || !planJson.plan || !planJson.recommendations) {
        throw new Error(planJson.error || "Could not plan this trip");
      }

      setPhase("saving");

      const persistRes = await fetch("/api/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title:
            (planJson.plan as { destination?: { label?: string } })?.destination
              ?.label || "Trip",
          destination:
            (planJson.plan as { destination?: { label?: string } })?.destination
              ?.label || undefined,
          startDate:
            (planJson.plan as { dates?: { anchorDepart?: string } })?.dates
              ?.anchorDepart || undefined,
          endDate:
            (planJson.plan as { dates?: { anchorReturn?: string } })?.dates
              ?.anchorReturn || undefined,
          currency:
            (planJson.plan as { currency?: string })?.currency || "USD",
          metadata: {
            coverImageUrl: coverForDestination(
              (planJson.plan as { destination?: { label?: string } })?.destination
                ?.label,
            ),
            intakeRawText: text,
          },
          plan: planJson.plan,
          recommendations: planJson.recommendations,
          dateMatrix: planJson.dateMatrix || [],
          advocacyHighlights: planJson.advocacyHighlights || [],
        }),
      });
      const persistJson = (await persistRes.json()) as {
        ok?: boolean;
        configured?: boolean;
        error?: string;
        href?: string;
        trip?: { shareCode?: string; slug?: string; id?: string };
      };

      if (persistRes.status === 503 || persistJson.configured === false) {
        // Preview / local without Postgres: keep zero-wall create via demo store.
        const dest =
          (planJson.plan as { destination?: { label?: string } })?.destination
            ?.label || "Trip";
        const { trip } = createTripFromIntake(text, {
          name: dest,
          destination: dest,
          travelerCount:
            (planJson.plan as { party?: { travelers?: number } })?.party
              ?.travelers || 2,
          dateRange: {
            start:
              (planJson.plan as { dates?: { anchorDepart?: string } })?.dates
                ?.anchorDepart,
            end:
              (planJson.plan as { dates?: { anchorReturn?: string } })?.dates
                ?.anchorReturn,
          },
        });
        finalizeTrip(trip.id);
        window.location.assign(
          trip.shareCode ? `/t/${trip.shareCode}` : `/plan?trip=${trip.id}`,
        );
        return;
      }

      if (!persistRes.ok || !persistJson.ok) {
        throw new Error(persistJson.error || "Could not save trip");
      }

      const href =
        persistJson.href ||
        (persistJson.trip?.shareCode || persistJson.trip?.slug
          ? `/t/${persistJson.trip.shareCode || persistJson.trip.slug}`
          : null);
      if (!href) throw new Error("Trip saved without a share link");
      window.location.assign(href);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went sideways");
      setPhase("error");
    }
  }

  if (!ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  return (
    <div className="app-signin-shell flex min-h-dvh flex-col px-4 pb-6 pt-5 sm:px-6">
      <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col lg:max-w-[480px] lg:pt-8">
        <button
          type="button"
          className="mb-4 self-start text-[15px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
          onClick={() => {
            if (phase === "error") {
              setPhase("compose");
              setError(null);
              return;
            }
            if (phase === "compose") router.push("/app");
          }}
          disabled={phase === "planning" || phase === "saving"}
        >
          ← Back
        </button>

        {phase === "compose" && (
          <motion.div
            className="flex flex-1 flex-col"
            {...(fade || {})}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <TravisChatHero
              value={raw}
              onChange={setRaw}
              onSend={() => void onComposeSend()}
              starters={STARTERS}
            />
          </motion.div>
        )}

        {(phase === "planning" || phase === "saving") && (
          <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
            <Travis
              size={96}
              expression={phase === "saving" ? "found" : "searching"}
              pose="cruise"
            />
            <p className="mt-5 font-display text-xl font-bold tracking-tight">
              {phase === "saving" ? "Saving your trip" : PLAN_BEATS[beat]}
            </p>
            <p className="mt-2 max-w-xs text-[15px] text-[var(--muted-foreground)]">
              Best · Cheapest · Fastest · Free Cancel
            </p>
            <div
              className="mt-6 h-1.5 w-40 overflow-hidden rounded-full bg-[var(--muted)]"
              aria-hidden
            >
              <div
                className="h-full w-1/2 animate-pulse rounded-full bg-[#19C76B]"
                style={{
                  width: phase === "saving" ? "90%" : `${22 + beat * 18}%`,
                  transition: "width 0.6s ease",
                }}
              />
            </div>
          </div>
        )}

        {phase === "error" && (
          <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
            <Travis size={88} expression="concerned" pose="hover" />
            <p className="mt-5 font-display text-xl font-bold tracking-tight">
              Could not finish
            </p>
            <p className="mt-2 max-w-sm text-[15px] text-[var(--muted-foreground)]">
              {error || "Try again with a clearer trip prompt."}
            </p>
            <button
              type="button"
              className="mt-6 inline-flex h-12 items-center justify-center rounded-full bg-[#19C76B] px-6 text-[15px] font-bold text-[#071A12]"
              onClick={() => {
                setPhase("compose");
                setError(null);
              }}
            >
              Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
