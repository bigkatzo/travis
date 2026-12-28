"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { Travis } from "@/components/travis/Travis";
import {
  TravisChatBubble,
  TravisChatHero,
  TravisChatThread,
  type TravisChatThreadMessage,
} from "@/components/travis-chat";
import { TripBriefApprovalCard } from "@/components/create-trip/TripBriefApprovalCard";
import { useDemoStore } from "@/lib/demo-store";
import type { IntakeChatResponse } from "@/lib/ai/intake-chat";
import {
  createEmptyTripProfile,
  tripBriefToSearchMessage,
  type TripBrief,
  type TripProfile,
} from "@/lib/ai/trip-profile";
import {
  planSnapshotMetadata,
  recommendationsToExploreItems,
  type TripPlanSnapshot,
} from "@/lib/trips/explore-persist";
import { coverForDestination } from "@/lib/trip-covers";
import { tripWorkspacePath } from "@/lib/trip-project";

type Step = "compose" | "chat" | "brief" | "searching" | "error";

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

const SEARCH_BEATS = [
  "Searching live flights, stays, and dates…",
  "Ranking flights",
  "Ranking stays",
  "Building your trip",
] as const;

async function callIntakeChat(body: {
  messages: TravisChatThreadMessage[];
  profile: TripProfile;
  forceApproval?: boolean;
}): Promise<IntakeChatResponse> {
  const res = await fetch("/api/trips/intake-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as IntakeChatResponse & {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || json.ok === false) {
    throw new Error(json.error || "Intake request failed");
  }
  return json;
}

export default function CreateTripPage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { ready, createTripFromIntake, finalizeTrip } = useDemoStore();

  const reactId = useId().replace(/:/g, "");
  const [step, setStep] = useState<Step>("compose");
  const [raw, setRaw] = useState("");
  const [composer, setComposer] = useState("");
  const [messages, setMessages] = useState<TravisChatThreadMessage[]>([]);
  const [profile, setProfile] = useState<TripProfile>(createEmptyTripProfile);
  const [brief, setBrief] = useState<TripBrief | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [beat, setBeat] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [chipSuggestions, setChipSuggestions] = useState<string[]>([]);

  const fade = reduceMotion
    ? undefined
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  useEffect(() => {
    if (step !== "searching") return;
    const timer = window.setInterval(() => {
      setBeat((b) => Math.min(b + 1, SEARCH_BEATS.length - 1));
    }, 2200);
    return () => window.clearInterval(timer);
  }, [step]);

  async function runTurn(
    nextMessages: TravisChatThreadMessage[],
    nextProfile: TripProfile,
    opts?: { forceApproval?: boolean },
  ) {
    // Clear stale chips immediately so a prior question never sits above the input.
    setChipSuggestions([]);
    setDrafting(true);
    setError(null);
    try {
      const turn = await callIntakeChat({
        messages: nextMessages,
        profile: nextProfile,
        forceApproval: opts?.forceApproval,
      });
      setProfile(turn.profile);

      const assistantMsg: TravisChatThreadMessage = {
        role: "assistant",
        content: turn.assistantMessage,
        id: `a_${Date.now()}`,
      };
      setMessages([...nextMessages, assistantMsg]);
      // Replace chips only after the new assistant reply lands.
      setChipSuggestions(
        Array.isArray(turn.suggestions) ? turn.suggestions.slice(0, 3) : [],
      );

      if (turn.readyForApproval && turn.tripBrief) {
        setBrief(turn.tripBrief);
        setStep("brief");
      } else {
        setBrief(turn.tripBrief);
        setStep("chat");
      }
    } catch {
      setChipSuggestions([]);
      setMessages([
        ...nextMessages,
        {
          role: "assistant",
          content: "Something went sideways. Try that again?",
          id: `a_err_${Date.now()}`,
        },
      ]);
      setStep("chat");
    } finally {
      setDrafting(false);
    }
  }

  async function onComposeSend() {
    const text = raw.trim();
    if (text.length < 8) return;
    const userMsg: TravisChatThreadMessage = {
      role: "user",
      content: text,
      id: `u_${Date.now()}`,
    };
    const nextMessages = [userMsg];
    setMessages(nextMessages);
    setRaw("");
    setComposer("");
    setChipSuggestions([]);
    setStep("chat");
    await runTurn(nextMessages, createEmptyTripProfile());
  }

  async function onChatSend(textOverride?: string) {
    const text = (textOverride ?? composer).trim();
    if (!text || drafting) return;
    const userMsg: TravisChatThreadMessage = {
      role: "user",
      content: text,
      id: `u_${Date.now()}`,
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setComposer("");
    setChipSuggestions([]);
    await runTurn(nextMessages, profile);
  }

  async function onApproveAndSearch() {
    if (!brief || drafting) return;
    setStep("searching");
    setBeat(0);
    setError(null);

    try {
      const searchMessage = tripBriefToSearchMessage(brief);
      const planRes = await fetch("/api/trips/plan-from-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: searchMessage,
          currency: brief.currency,
        }),
      });
      const planJson = (await planRes.json().catch(() => ({}))) as Partial<TripPlanSnapshot> & {
        ok?: boolean;
        error?: string;
        missingFields?: string[];
        code?: string;
      };

      if (!planRes.ok || !planJson.ok || !planJson.plan || !planJson.recommendations) {
        const missing = Array.isArray(planJson.missingFields)
          ? planJson.missingFields.join(", ")
          : "";
        throw new Error(
          planJson.error ||
            (missing
              ? `Still need: ${missing}`
              : "Travis could not search that trip yet."),
        );
      }

      const snapshot: TripPlanSnapshot = {
        plan: planJson.plan,
        recommendations: planJson.recommendations,
        dateMatrix: planJson.dateMatrix || [],
        advocacyHighlights: planJson.advocacyHighlights || [],
      };
      const { plan } = snapshot;
      const destination =
        plan.destination.label || plan.destination.raw || brief.destination;
      const title = brief.title || destination.split(",")[0]!.trim() || "Trip";

      const persistRes = await fetch("/api/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          name: title,
          destination,
          startDate: plan.dates.anchorDepart,
          endDate: plan.dates.anchorReturn,
          // Prefer the approved brief currency (e.g. MXN) over plan default USD.
          currency: brief.currency || plan.currency,
          travelers: brief.travelerCount || plan.party?.travelers,
          displayName: "Captain",
          status: "planning",
          plan: snapshot.plan,
          recommendations: snapshot.recommendations,
          dateMatrix: snapshot.dateMatrix,
          advocacyHighlights: snapshot.advocacyHighlights,
          metadata: {
            ...planSnapshotMetadata(snapshot),
            intakeProfile: brief.profile,
            travelerCount: brief.travelerCount || plan.party?.travelers,
            travelerMix: brief.profile.travelerMix,
            guestRoster: brief.profile.guestRoster || [],
            source: "intake-chat",
          },
          guestRoster: brief.profile.guestRoster || [],
          travelerMix: brief.profile.travelerMix,
          exploreItems: recommendationsToExploreItems(snapshot),
        }),
      });
      const persistJson = (await persistRes.json().catch(() => ({}))) as {
        ok?: boolean;
        trip?: { id?: string; slug?: string; shareCode?: string };
        shareCode?: string;
        error?: string;
      };

      if (persistRes.ok && persistJson.ok && persistJson.trip) {
        const code =
          persistJson.shareCode ||
          persistJson.trip.shareCode ||
          persistJson.trip.slug;
        if (code) {
          window.location.assign(`/t/${encodeURIComponent(code)}`);
          return;
        }
      }

      // Local fallback when Postgres is unset: keep the demo workspace path working.
      const { trip } = createTripFromIntake(searchMessage, {
        name: title,
        destination,
        destinations: brief.profile.destinations,
        destinationMode: "single",
        travelerCount: brief.travelerCount,
        dateRange: {
          start: plan.dates.anchorDepart,
          end: plan.dates.anchorReturn,
          label: brief.datesLabel,
        },
        interests: brief.activities,
        notes: [],
      });
      finalizeTrip(trip.id);
      const cover = coverForDestination(destination);
      void cover;
      window.location.assign(tripWorkspacePath(trip));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
      setStep("error");
    }
  }

  if (!ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === "assistant");

  return (
    <div className="app-signin-shell flex min-h-dvh flex-col px-4 pb-6 pt-5 sm:px-6">
      <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col lg:max-w-[480px] lg:pt-8">
        <button
          type="button"
          className="mb-4 self-start text-[15px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
          onClick={() => {
            if (step === "brief") {
              setStep("chat");
              return;
            }
            if (step === "chat" || step === "error") {
              setStep("compose");
              setMessages([]);
              setProfile(createEmptyTripProfile());
              setBrief(null);
              setChipSuggestions([]);
              setError(null);
              return;
            }
            router.push("/app");
          }}
        >
          ← Back
        </button>

        {step === "compose" && (
          <motion.div
            className="flex flex-1 flex-col"
            {...(fade || {})}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <TravisChatHero
              headline="Tell Travis the trip"
              subtitle="Chat like you would with a sharp travel friend. We'll shape the brief together."
              value={raw}
              onChange={setRaw}
              onSend={() => void onComposeSend()}
              starters={STARTERS}
            />
          </motion.div>
        )}

        {step === "chat" && (
          <motion.div
            className="flex min-h-0 flex-1 flex-col"
            {...(fade || {})}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            <TravisChatThread
              messages={messages}
              drafting={drafting}
              composerValue={composer}
              onComposerChange={setComposer}
              onSendMessage={() => void onChatSend()}
              onWidgetSubmit={() => undefined}
              composerPlaceholder="Reply to Travis"
              footer={
                drafting ? null : chipSuggestions.length ? (
                  <div
                    className="flex flex-wrap gap-2"
                    aria-label="Quick replies"
                  >
                    {chipSuggestions.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => void onChatSend(chip)}
                        className="rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[13px] font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                ) : brief ? (
                  <button
                    type="button"
                    className="w-full text-center text-[13px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
                    onClick={() => {
                      setStep("brief");
                    }}
                  >
                    Show trip brief
                  </button>
                ) : null
              }
            />
          </motion.div>
        )}

        {step === "brief" && brief && (
          <motion.div
            className="space-y-5"
            {...(fade || {})}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            {lastAssistant ? (
              <TravisChatBubble
                role="assistant"
                content={lastAssistant.content}
                expression="celebrating"
              />
            ) : null}
            <TripBriefApprovalCard
              brief={brief}
              onApprove={() => void onApproveAndSearch()}
              onKeepTweaking={() => setStep("chat")}
            />
          </motion.div>
        )}

        {step === "searching" && (
          <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
            <Travis size={96} expression="thinking" pose="cruise" />
            <p className="mt-5 font-display text-xl font-bold tracking-tight">
              {SEARCH_BEATS[beat]}
            </p>
            <p className="mt-2 max-w-xs text-sm text-[var(--muted-foreground)]">
              Live Duffel flights, Nuitee stays, and date savings.
            </p>
          </div>
        )}

        {step === "error" && (
          <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 text-center">
            <Travis size={88} expression="thinking" pose="hover" />
            <p className="font-display text-xl font-bold tracking-tight">
              Search hit a snag
            </p>
            <p className="max-w-sm text-sm text-[var(--muted-foreground)]">
              {error || "Try tweaking the brief and searching again."}
            </p>
            <div className="flex w-full max-w-sm flex-col gap-2">
              <button
                type="button"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12]"
                onClick={() => void onApproveAndSearch()}
              >
                Try again
              </button>
              <button
                type="button"
                className="flex h-11 w-full items-center justify-center rounded-2xl border border-[var(--border)] text-[14px] font-semibold"
                onClick={() => setStep("brief")}
              >
                Back to brief
              </button>
            </div>
          </div>
        )}
      </div>
      <span className="sr-only">{reactId}</span>
    </div>
  );
}
