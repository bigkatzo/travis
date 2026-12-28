"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { Travis } from "@/components/travis/Travis";
import { TravisChatHero } from "@/components/travis-chat";
import { useDemoStore } from "@/lib/demo-store";
import { coverForDestination } from "@/lib/trip-covers";
import { tripWorkspacePath } from "@/lib/trip-project";
import {
  planSnapshotMetadata,
  recommendationsToExploreItems,
  type TripPlanSnapshot,
} from "@/lib/trips/explore-persist";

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
  const inFlight = useRef(false);

  const fade = reduceMotion
    ? undefined
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  useEffect(() => {
    if (phase !== "planning" && phase !== "saving") return;
    const timer = window.setInterval(() => {
      setBeat((b) => Math.min(b + 1, PLAN_BEATS.length - 1));
    }, 2200);
    return () => window.clearInterval(timer);
  }, [phase]);

  async function onComposeSend() {
    const text = raw.trim();
    if (text.length < 8 || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setPhase("planning");
    setBeat(0);

    try {
      const planRes = await fetch("/api/trips/plan-from-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const planJson = (await planRes.json().catch(() => ({}))) as Partial<TripPlanSnapshot> & {
        ok?: boolean;
      };
      if (!planRes.ok || !planJson.ok || !planJson.plan || !planJson.recommendations) {
        throw new Error("Travis could not plan that trip. Try adding a city and dates.");
      }

      const snapshot: TripPlanSnapshot = {
        plan: planJson.plan,
        recommendations: planJson.recommendations,
        dateMatrix: planJson.dateMatrix || [],
        advocacyHighlights: planJson.advocacyHighlights || [],
      };
      const { plan } = snapshot;
      const destination = plan.destination.label || plan.destination.raw || "Trip";
      const title = destination.split(",")[0]!.trim() || "Trip";

      setPhase("saving");
      const persistRes = await fetch("/api/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          destination,
          startDate: plan.dates.anchorDepart,
          endDate: plan.dates.anchorReturn,
          currency: plan.currency,
          metadata: {
            ...planSnapshotMetadata(snapshot),
            coverImageUrl: coverForDestination(destination),
            intakeRawText: text,
          },
          explore_items: recommendationsToExploreItems(snapshot),
        }),
      });
      const persistJson = (await persistRes.json().catch(() => ({}))) as {
        ok?: boolean;
        configured?: boolean;
        trip?: { shareCode?: string; slug?: string };
      };

      if (persistRes.status === 503 && persistJson.configured === false) {
        // Local builds without Postgres keep the demo-store create path.
        const { trip } = createTripFromIntake(text, {
          name: title,
          destination,
          travelerCount: plan.party.travelers,
          dateRange: { start: plan.dates.anchorDepart, end: plan.dates.anchorReturn },
        });
        finalizeTrip(trip.id);
        window.location.assign(tripWorkspacePath(trip));
        return;
      }

      const code = persistJson.trip?.shareCode || persistJson.trip?.slug;
      if (!persistRes.ok || !persistJson.ok || !code) {
        throw new Error("Could not save your trip. Try again.");
      }
      // Hard navigation so the proxy can rewrite `/t/<code>` to the plan workspace.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/t/${code}`);
    } catch (err) {
      inFlight.current = false;
      setError(
        err instanceof Error && err.message && !(err instanceof TypeError)
          ? err.message
          : "Something went sideways. Try again.",
      );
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
          <div className="flex min-h-[50vh] flex-col items-center justify-center text-center" role="status" aria-live="polite">
            <Travis
              size={96}
              expression={phase === "saving" ? "found" : "searching"}
              pose="cruise"
            />
            <p className="mt-5 font-display text-xl font-bold tracking-tight">
              {phase === "saving" ? "Saving your trip" : PLAN_BEATS[beat]}
            </p>
            <div
              className="mt-6 h-1.5 w-40 overflow-hidden rounded-full bg-[var(--muted)]"
              aria-hidden
            >
              <div
                className="h-full rounded-full bg-[#19C76B]"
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
