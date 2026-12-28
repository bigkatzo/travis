"use client";

import { useEffect, useId, useRef, useState } from "react";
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
import { AreaGuideCard } from "@/components/create-trip/AreaGuideCard";
import { AnonCreditGateCard } from "@/components/create-trip/AnonCreditGateCard";
import { CreateCaptainNameGate } from "@/components/create-trip/CreateCaptainNameGate";
import { CreateLoginGate } from "@/components/create-trip/CreateLoginGate";
import { TripBriefApprovalCard } from "@/components/create-trip/TripBriefApprovalCard";
import type { AreaGuideWithPhotos } from "@/lib/ai/area-guide";
import { useDemoStore } from "@/lib/demo-store";
import { itinerarySeedFromProfile } from "@/lib/ai/itinerary-anchors";
import {
  createEmptyTripProfile,
  tripBriefToSearchMessage,
  type TripBrief,
  type TripProfile,
} from "@/lib/ai/trip-profile";
import { useSession } from "@/lib/auth-client";
import {
  AnonCreditLimitError,
  callIntakeChat,
} from "@/lib/create-trip/intake-client";
import {
  buildPendingCreateDraft,
  clearPendingCreateDraft,
  consumePendingCreateDraft,
  savePendingCreateDraft,
} from "@/lib/create-trip/pending-draft";
import {
  ANON_CREDIT_LIMIT_CODE,
  ANON_CREDIT_LIMIT_MESSAGE,
} from "@/lib/security/anon-credits-shared";
import {
  planSnapshotMetadata,
  recommendationsToExploreItems,
  type TripPlanSnapshot,
} from "@/lib/trips/explore-persist";
import { coverForDestination } from "@/lib/trip-covers";
import { tripWorkspacePath } from "@/lib/trip-project";

type Step =
  | "compose"
  | "chat"
  | "brief"
  | "searching"
  | "name_gate"
  | "login_gate"
  | "error";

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

export default function CreateTripPage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { ready, createTripFromIntake, finalizeTrip } = useDemoStore();
  const { data: session, isPending: sessionPending } = useSession();
  const isAuthenticated = Boolean(session?.user?.id);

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
  const [areaGuide, setAreaGuide] = useState<AreaGuideWithPhotos | null>(null);
  const [areaGuideMessageId, setAreaGuideMessageId] = useState<string | null>(
    null,
  );
  const [creditGated, setCreditGated] = useState(false);
  const [turnError, setTurnError] = useState(false);
  const [captainName, setCaptainName] = useState("");
  const resumeHandled = useRef(false);
  const createInFlight = useRef(false);
  const turnInFlight = useRef(false);
  const failedTurn = useRef<{
    messages: TravisChatThreadMessage[];
    profile: TripProfile;
    forceApproval?: boolean;
  } | null>(null);

  /** Prefer an explicitly captured Captain name for this create flow. */
  function resolveCaptainName(fallback?: string | null): string {
    const fromState = captainName.trim();
    if (fromState.length >= 2) return fromState;
    const fromFallback = fallback?.trim();
    if (
      fromFallback &&
      fromFallback.length >= 2 &&
      !/^(captain|leader|user|guest|traveler)$/i.test(fromFallback)
    ) {
      return fromFallback;
    }
    return "";
  }

  function sessionNamePrefill(): string {
    const fromSession = session?.user?.name?.trim() || "";
    if (!fromSession || fromSession.includes("@")) return "";
    if (/^(captain|leader|user|guest|traveler)$/i.test(fromSession)) return "";
    return fromSession;
  }

  /** Name first, then login (if needed), then create. Never skip the trip gate. */
  function enterTripGate(activeBrief: TripBrief) {
    setBrief(activeBrief);
    persistDraft("create_trip", { brief: activeBrief });
    // Always ask for Captain name once per create flow (session name only prefills).
    if (!captainName.trim()) {
      setBeat(0);
      setStep("name_gate");
      return;
    }
    if (!isAuthenticated) {
      setBeat(0);
      setStep("login_gate");
      return;
    }
    void finishCreateTrip(activeBrief, captainName.trim());
  }

  const fade = reduceMotion
    ? undefined
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  useEffect(() => {
    if (step !== "searching" && step !== "login_gate") return;
    const timer = window.setInterval(() => {
      setBeat((b) => Math.min(b + 1, SEARCH_BEATS.length - 1));
    }, 2200);
    return () => window.clearInterval(timer);
  }, [step]);

  function persistDraft(
    resumeAction: "create_trip" | "continue_chat",
    overrides?: {
      messages?: TravisChatThreadMessage[];
      profile?: TripProfile;
      brief?: TripBrief | null;
      captainName?: string;
    },
  ) {
    savePendingCreateDraft(
      buildPendingCreateDraft({
        messages: overrides?.messages ?? messages,
        profile: overrides?.profile ?? profile,
        brief: overrides?.brief !== undefined ? overrides.brief : brief,
        composer,
        chipSuggestions,
        captainName: overrides?.captainName ?? captainName,
        resumeAction,
      }),
    );
  }

  async function runTurn(
    nextMessages: TravisChatThreadMessage[],
    nextProfile: TripProfile,
    opts?: { forceApproval?: boolean },
  ) {
    // Guard accidental double-submission (rapid chip taps on iOS).
    if (turnInFlight.current) return;
    turnInFlight.current = true;
    setDrafting(true);
    setError(null);
    setTurnError(false);
    try {
      const turn = await callIntakeChat({
        messages: nextMessages,
        profile: nextProfile,
        forceApproval: opts?.forceApproval,
      });
      failedTurn.current = null;
      setProfile(turn.profile);
      setCreditGated(false);

      const nextGuide =
        (turn.areaGuide as AreaGuideWithPhotos | null | undefined) || null;
      const assistantId = `a_${Date.now()}`;
      const assistantMsg: TravisChatThreadMessage = {
        role: "assistant",
        content: turn.assistantMessage,
        id: assistantId,
      };
      setMessages([...nextMessages, assistantMsg]);
      if (nextGuide) {
        setAreaGuide(nextGuide);
        setAreaGuideMessageId(assistantId);
      }
      // Replace chips only after the new assistant reply lands.
      setChipSuggestions(
        Array.isArray(turn.suggestions) ? turn.suggestions.slice(0, 3) : [],
      );

      // Soft propose / brief ready: show the trip card. Never auto-create.
      // readyToBuild only means the traveler confirmed build in chat; still
      // land on the brief so they control the Approve → name → login gate.
      if (turn.tripBrief && (turn.readyToBuild || turn.readyForApproval)) {
        setBrief(turn.tripBrief);
        setAreaGuide(null);
        setAreaGuideMessageId(null);
        setStep("brief");
      } else {
        setBrief(turn.tripBrief);
        setStep("chat");
      }
    } catch (err) {
      console.error("[create] intake turn failed:", err);
      if (err instanceof AnonCreditLimitError) {
        setCreditGated(true);
        persistDraft("continue_chat", {
          messages: nextMessages,
          profile: nextProfile,
        });
        setMessages([
          ...nextMessages,
          {
            role: "assistant",
            content: ANON_CREDIT_LIMIT_MESSAGE,
            id: `a_limit_${Date.now()}`,
          },
        ]);
        setStep("chat");
        return;
      }
      // Keep existing suggestion chips visible and offer a clean retry.
      failedTurn.current = {
        messages: nextMessages,
        profile: nextProfile,
        forceApproval: opts?.forceApproval,
      };
      setTurnError(true);
      setStep("chat");
    } finally {
      setDrafting(false);
      turnInFlight.current = false;
    }
  }

  async function retryFailedTurn() {
    const failed = failedTurn.current;
    if (!failed || drafting) return;
    await runTurn(failed.messages, failed.profile, {
      forceApproval: failed.forceApproval,
    });
  }

  async function onComposeSend() {
    const text = raw.trim();
    if (text.length < 8 || drafting || turnInFlight.current) return;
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
    setAreaGuide(null);
    setAreaGuideMessageId(null);
    setCreditGated(false);
    setTurnError(false);
    failedTurn.current = null;
    setStep("chat");
    await runTurn(nextMessages, createEmptyTripProfile());
  }

  async function onChatSend(textOverride?: string) {
    const text = (textOverride ?? composer).trim();
    if (!text || drafting || creditGated || turnInFlight.current) return;
    // If the prior turn failed, drop the orphaned user message before sending again.
    const baseMessages =
      turnError && messages[messages.length - 1]?.role === "user"
        ? messages.slice(0, -1)
        : messages;
    const userMsg: TravisChatThreadMessage = {
      role: "user",
      content: text,
      id: `u_${Date.now()}`,
    };
    const nextMessages = [...baseMessages, userMsg];
    setMessages(nextMessages);
    setComposer("");
    setTurnError(false);
    failedTurn.current = null;
    // Keep prior chips in state so a failed turn can restore them in the footer.
    await runTurn(nextMessages, profile);
  }

  async function finishCreateTrip(
    activeBrief: TripBrief,
    nameOverride?: string,
  ) {
    if (createInFlight.current) return;

    // Hard trip gate: name + auth before plan-from-chat / Postgres create.
    const displayName = resolveCaptainName(nameOverride);
    if (!displayName) {
      setBrief(activeBrief);
      setStep("name_gate");
      return;
    }
    if (!isAuthenticated) {
      persistDraft("create_trip", {
        brief: activeBrief,
        captainName: displayName,
      });
      setBeat(0);
      setStep("login_gate");
      return;
    }

    createInFlight.current = true;
    setStep("searching");
    setBeat(0);
    setError(null);

    try {
      const searchMessage = tripBriefToSearchMessage(activeBrief);
      const planRes = await fetch("/api/trips/plan-from-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: searchMessage,
          currency: activeBrief.currency,
        }),
      });
      const planJson = (await planRes.json().catch(() => ({}))) as Partial<TripPlanSnapshot> & {
        ok?: boolean;
        error?: string;
        message?: string;
        missingFields?: string[];
        code?: string;
        requiresAuth?: boolean;
      };

      if (
        planRes.status === 402 ||
        planRes.status === 429 ||
        planJson.code === ANON_CREDIT_LIMIT_CODE
      ) {
        setCreditGated(true);
        persistDraft("create_trip", {
          brief: activeBrief,
          captainName: displayName,
        });
        setStep("login_gate");
        return;
      }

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
        plan.destination.label || plan.destination.raw || activeBrief.destination;
      const title = activeBrief.title || destination.split(",")[0]!.trim() || "Trip";

      const itinerarySeed = itinerarySeedFromProfile(activeBrief.profile);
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
          currency: activeBrief.currency || plan.currency,
          travelers: activeBrief.travelerCount || plan.party?.travelers,
          displayName,
          status: "planning",
          plan: snapshot.plan,
          recommendations: snapshot.recommendations,
          dateMatrix: snapshot.dateMatrix,
          advocacyHighlights: snapshot.advocacyHighlights,
          metadata: {
            ...planSnapshotMetadata(snapshot),
            intakeProfile: activeBrief.profile,
            itinerarySlots: itinerarySeed.slots,
            travelerCount: activeBrief.travelerCount || plan.party?.travelers,
            source: "intake-chat",
            captainName: displayName,
          },
          exploreItems: [
            ...itinerarySeed.exploreItems,
            ...recommendationsToExploreItems(snapshot),
          ],
        }),
      });
      const persistJson = (await persistRes.json().catch(() => ({}))) as {
        ok?: boolean;
        trip?: { id?: string; slug?: string; shareCode?: string };
        shareCode?: string;
        error?: string;
      };

      clearPendingCreateDraft();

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
        destinations: activeBrief.profile.destinations,
        destinationMode: "single",
        travelerCount: activeBrief.travelerCount,
        dateRange: {
          start: plan.dates.anchorDepart,
          end: plan.dates.anchorReturn,
          label: activeBrief.datesLabel,
        },
        interests: activeBrief.activities,
        notes: [],
      });
      finalizeTrip(trip.id);
      const cover = coverForDestination(destination);
      void cover;
      window.location.assign(tripWorkspacePath(trip));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
      setStep("error");
    } finally {
      createInFlight.current = false;
    }
  }

  async function onApproveAndSearch() {
    if (!brief || drafting) return;
    enterTripGate(brief);
  }

  // After Better Auth redirect (or in-place OTP), restore draft and finish.
  useEffect(() => {
    if (sessionPending || resumeHandled.current) return;
    if (!isAuthenticated) return;

    const resume = consumePendingCreateDraft();
    if (!resume) return;
    resumeHandled.current = true;

    const { draft } = resume;
    setMessages(
      draft.messages.map((m, i) => ({
        role: m.role,
        content: m.content,
        id: m.id || `restored_${i}`,
      })),
    );
    setProfile(draft.profile);
    setBrief(draft.brief);
    setComposer(draft.composer || "");
    setChipSuggestions(draft.chipSuggestions || []);
    if (draft.captainName) setCaptainName(draft.captainName);
    setCreditGated(false);

    if (resume.shouldCreateTrip && draft.brief) {
      const name = draft.captainName?.trim() || resolveCaptainName();
      if (!name) {
        setStep("name_gate");
        return;
      }
      void finishCreateTrip(draft.brief, name);
      return;
    }

    if (draft.brief) {
      setStep("brief");
    } else if (draft.messages.length > 0) {
      setStep("chat");
    }
    // finishCreateTrip is stable enough for post-login resume; omit from deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, sessionPending]);

  if (!ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === "assistant");

  return (
    <div className="app-signin-shell flex h-[100dvh] min-h-[100dvh] flex-col overflow-hidden px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-5 sm:px-6">
      <div className="mx-auto flex h-full min-h-0 w-full max-w-[440px] flex-1 flex-col lg:max-w-[480px] lg:pt-8">
        <button
          type="button"
          className="mb-4 self-start text-[15px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
          onClick={() => {
            if (step === "login_gate") {
              setStep(captainName.trim() ? "brief" : "name_gate");
              return;
            }
            if (step === "name_gate") {
              setStep("brief");
              return;
            }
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
              setAreaGuide(null);
              setAreaGuideMessageId(null);
              setCreditGated(false);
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
              messages={messages.map((m) =>
                m.id &&
                m.id === areaGuideMessageId &&
                areaGuide &&
                m.role === "assistant"
                  ? {
                      ...m,
                      inlineCard: (
                        <AreaGuideCard
                          guide={areaGuide}
                          disabled={drafting || creditGated}
                          onSelectArea={(areaName) => {
                            void onChatSend(`Base us in ${areaName}`);
                          }}
                          onTakeTheLead={() => {
                            void onChatSend("You take the lead");
                          }}
                        />
                      ),
                    }
                  : m,
              )}
              drafting={drafting}
              composerValue={composer}
              onComposerChange={setComposer}
              onSendMessage={() => void onChatSend()}
              onWidgetSubmit={() => undefined}
              composerPlaceholder={
                creditGated ? "Log in to continue" : "Reply to Travis"
              }
              footer={
                creditGated ? (
                  <AnonCreditGateCard
                    onLoginClick={() => persistDraft("continue_chat")}
                  />
                ) : drafting ? null : (
                  <div className="flex w-full flex-col gap-2">
                    {turnError ? (
                      <button
                        type="button"
                        onClick={() => void retryFailedTurn()}
                        className="flex h-11 w-full items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)] text-[14px] font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
                      >
                        Try again
                      </button>
                    ) : null}
                    {chipSuggestions.length ? (
                      <div
                        className="flex flex-wrap gap-2"
                        aria-label="Quick replies"
                      >
                        {chipSuggestions.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            disabled={turnError}
                            onClick={() => void onChatSend(chip)}
                            className="rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[13px] font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    ) : brief && !turnError ? (
                      <button
                        type="button"
                        className="w-full text-center text-[13px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
                        onClick={() => {
                          setStep("brief");
                        }}
                      >
                        Show trip brief
                      </button>
                    ) : null}
                  </div>
                )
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

        {step === "name_gate" && (
          <CreateCaptainNameGate
            initialName={captainName || sessionNamePrefill()}
            onSubmit={(name) => {
              setCaptainName(name);
              persistDraft("create_trip", { captainName: name });
              if (!isAuthenticated) {
                setBeat(0);
                setStep("login_gate");
                return;
              }
              if (!brief) {
                setStep("brief");
                return;
              }
              void finishCreateTrip(brief, name);
            }}
            onDismiss={() => setStep("brief")}
          />
        )}

        {step === "login_gate" && (
          <CreateLoginGate
            thinkingLabel={SEARCH_BEATS[beat] || "Building your trip"}
            resumeAction="create_trip"
            onAuthenticated={() => {
              if (!brief) {
                setStep("brief");
                return;
              }
              const name = resolveCaptainName();
              if (!name) {
                setStep("name_gate");
                return;
              }
              persistDraft("create_trip", { captainName: name });
              void finishCreateTrip(brief, name);
            }}
            onDismiss={() =>
              setStep(captainName.trim() ? "brief" : "name_gate")
            }
          />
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
