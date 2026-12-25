"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import {
  TravisChatBubble,
  TravisChatHero,
  TravisChatThread,
  type TravisChatThreadMessage,
  type TravisChatWidgetAnswer,
} from "@/components/travis-chat";
import { TripBlueprintCard } from "@/components/create-trip/TripBlueprintCard";
import { useDemoStore } from "@/lib/demo-store";
import {
  createEmptyIntakeContext,
  formatWhenFlexibility,
  mergeIntakeContext,
  patchFromWidgetAnswer,
} from "@/lib/trips/intake-engine";
import type {
  IntakeMemorySnapshot,
  IntakeTurnResponse,
  IntakeWidgetPayload,
  TripIntakeContext,
} from "@/lib/trips/intake-types";
import type { TripAgentMemory } from "@/lib/types";
import {
  coverForDestination,
  pickGeneratedCover,
} from "@/lib/trip-covers";

type Step = "compose" | "chat" | "blueprint" | "building";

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

const STAY_LABELS: Record<string, string> = {
  boutique_hotel: "Boutique hotel",
  airbnb_villa: "Airbnb / Villa",
  resort: "Resort",
  hostel: "Hostel",
  mix: "Mix",
};

async function callIntakeApi(body: {
  messages: TravisChatThreadMessage[];
  context: TripIntakeContext;
  tripId: string;
  memories: IntakeMemorySnapshot[];
  skipToPlan?: boolean;
}): Promise<IntakeTurnResponse> {
  const res = await fetch("/api/trips/intake", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Intake request failed");
  return (await res.json()) as IntakeTurnResponse;
}

function mergeMemorySnapshots(
  prior: IntakeMemorySnapshot[],
  writes: IntakeMemorySnapshot[] | undefined,
): IntakeMemorySnapshot[] {
  if (!writes?.length) return prior;
  const byId = new Map(prior.map((m) => [m.id, m]));
  for (const w of writes) {
    // Supersede prior same-field actives locally.
    const field = w.metadata?.intake_field;
    if (typeof field === "string") {
      for (const [id, row] of byId) {
        if (
          !row.superseded_by &&
          row.metadata?.intake_field === field &&
          id !== w.id
        ) {
          byId.set(id, { ...row, superseded_by: w.id });
        }
      }
    }
    byId.set(w.id, w);
  }
  return [...byId.values()];
}

function summarizeWidgetAnswer(
  widget: IntakeWidgetPayload,
  answer: TravisChatWidgetAnswer,
): string {
  if (widget.kind === "date_flexibility") {
    const bits: string[] = [];
    if (typeof answer.durationDays === "number") {
      bits.push(`${answer.durationDays} days`);
    }
    if (answer.dateFlexibility === "strict") bits.push("exact dates");
    else if (answer.dateFlexibility === "flexible_1_2") bits.push("+/- 1-2 days");
    else if (answer.dateFlexibility === "open") bits.push("flexible");
    if (typeof answer.dateLabel === "string" && answer.dateLabel.trim()) {
      bits.push(answer.dateLabel.trim());
    }
    return bits.join(" · ") || "Dates set";
  }
  if (widget.kind === "group_size") {
    const count =
      typeof answer.travelerCount === "number" ? answer.travelerCount : "?";
    const makeup =
      typeof answer.groupMakeup === "string"
        ? ` · ${String(answer.groupMakeup)}`
        : "";
    return `${count} people${makeup}`;
  }
  if (widget.kind === "stay_style") {
    const bits: string[] = [];
    if (typeof answer.stayStyle === "string") {
      bits.push(STAY_LABELS[answer.stayStyle] || String(answer.stayStyle));
    }
    if (typeof answer.budgetFeel === "string") {
      bits.push(
        String(answer.budgetFeel).charAt(0).toUpperCase() +
          String(answer.budgetFeel).slice(1),
      );
    }
    return bits.join(" · ") || "Stay set";
  }
  if (
    widget.kind === "multi_select_chips" ||
    widget.kind === "single_select_chips"
  ) {
    const selected = Array.isArray(answer.selected)
      ? (answer.selected as string[])
      : [];
    if (widget.field === "destinations") {
      return selected.join(" · ") || "Destinations set";
    }
    return selected.join(", ") || "Got it";
  }
  return "Got it";
}

export default function CreateTripPage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const {
    currentUser,
    createTripFromIntake,
    setTravelers,
    setTripCover,
    updateTripDetails,
    saveTripMemories,
    finalizeTrip,
    setInvitePin,
  } = useDemoStore();

  const reactId = useId().replace(/:/g, "");
  const [draftTripId] = useState(() => `draft_intake_${reactId || "x"}`);
  const [step, setStep] = useState<Step>("compose");
  const [raw, setRaw] = useState("");
  const [composer, setComposer] = useState("");
  const [messages, setMessages] = useState<TravisChatThreadMessage[]>([]);
  const [context, setContext] = useState<TripIntakeContext>(
    createEmptyIntakeContext,
  );
  const [memories, setMemories] = useState<IntakeMemorySnapshot[]>([]);
  const [activeWidget, setActiveWidget] = useState<IntakeWidgetPayload | null>(
    null,
  );
  const [drafting, setDrafting] = useState(false);
  const [openingPrompt, setOpeningPrompt] = useState("");

  const [tripName, setTripName] = useState("");
  const [whenLabel, setWhenLabel] = useState("");
  const [peopleCount, setPeopleCount] = useState(2);
  const [pin, setPin] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [coverGenerating, setCoverGenerating] = useState(false);
  const [coverUserPicked, setCoverUserPicked] = useState(false);

  const fade = reduceMotion
    ? undefined
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  const showBlueprint = useCallback((ctx: TripIntakeContext) => {
    setContext(ctx);
    setTripName(ctx.name || ctx.destination?.split(",")[0] || "Trip");
    setWhenLabel(formatWhenFlexibility(ctx));
    setPeopleCount(ctx.travelerCount || 2);
    setCoverUserPicked(false);
    setActiveWidget(null);
    setStep("blueprint");
  }, []);

  useEffect(() => {
    if (step !== "blueprint" || coverUserPicked) return;
    let cancelled = false;
    setCoverGenerating(true);
    setCoverUrl("");
    const seed = `${context.destination || ""}:${context.occasion || ""}:${peopleCount}`;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setCoverUrl(
        pickGeneratedCover(seed) || coverForDestination(context.destination),
      );
      setCoverGenerating(false);
    }, 520);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  async function runTurn(
    nextMessages: TravisChatThreadMessage[],
    nextContext: TripIntakeContext,
    opts?: { skipToPlan?: boolean },
  ) {
    setDrafting(true);
    setActiveWidget(null);
    try {
      const turn = await callIntakeApi({
        messages: nextMessages,
        context: nextContext,
        tripId: draftTripId,
        memories,
        skipToPlan: opts?.skipToPlan,
      });
      const merged =
        turn.context ||
        mergeIntakeContext(nextContext, turn.extractedPatch);
      setContext(merged);
      setMemories((prev) => mergeMemorySnapshots(prev, turn.memoryWrites));

      const assistantMsg: TravisChatThreadMessage = {
        role: "assistant",
        content: turn.assistantMessage,
        id: `a_${Date.now()}`,
      };
      setMessages([...nextMessages, assistantMsg]);

      if (turn.readyForCard || opts?.skipToPlan) {
        showBlueprint(merged);
      } else {
        setActiveWidget(turn.widget);
        setStep("chat");
      }
    } catch {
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
    setOpeningPrompt(text);
    const userMsg: TravisChatThreadMessage = {
      role: "user",
      content: text,
      id: `u_${Date.now()}`,
    };
    const nextMessages = [userMsg];
    setMessages(nextMessages);
    setRaw("");
    setComposer("");
    setStep("chat");
    await runTurn(nextMessages, createEmptyIntakeContext());
  }

  async function onChatSend() {
    const text = composer.trim();
    if (!text || drafting) return;
    const userMsg: TravisChatThreadMessage = {
      role: "user",
      content: text,
      id: `u_${Date.now()}`,
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setComposer("");
    await runTurn(nextMessages, context);
  }

  async function onWidgetSubmit(answer: TravisChatWidgetAnswer) {
    if (!activeWidget || drafting) return;
    const patch = patchFromWidgetAnswer(activeWidget, answer);
    const summary = summarizeWidgetAnswer(activeWidget, answer);
    const userMsg: TravisChatThreadMessage = {
      role: "user",
      content: summary,
      id: `u_${Date.now()}`,
    };
    const nextMessages = [...messages, userMsg];
    const nextContext = mergeIntakeContext(context, patch);
    setMessages(nextMessages);
    setContext(nextContext);
    setActiveWidget(null);
    await runTurn(nextMessages, nextContext);
  }

  async function onSkipToPlan() {
    if (!context.destination || drafting) return;
    await runTurn(messages, context, { skipToPlan: true });
  }

  function onUploadCover(file: File | null) {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCoverUserPicked(true);
        setCoverGenerating(false);
        setCoverUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function onCreateTrip() {
    if (!currentUser) return;
    const prompt = openingPrompt || tripName;
    const intakePayload = {
      ...context,
      name: tripName.trim() || context.name,
      travelerCount: peopleCount,
      dateRange: {
        ...(context.dateRange || {}),
        label: whenLabel || context.dateRange?.label,
      },
    };

    const { trip } = createTripFromIntake(prompt, intakePayload);
    updateTripDetails(trip.id, {
      name: tripName.trim() || trip.name,
      destination: context.destination || trip.destination,
      groupSize: peopleCount,
    });

    // Remap draft intake memories onto the real trip for Travis chat.
    const remapped: TripAgentMemory[] = memories.map((m) => ({
      ...m,
      trip_id: trip.id,
      metadata: {
        ...m.metadata,
        draft_trip_id: draftTripId,
        hydra_namespace: `trip_${trip.id}`,
      },
    }));
    saveTripMemories(trip.id, remapped, intakePayload);

    const seats = Array.from({ length: peopleCount }, (_, i) => ({
      displayName: i === 0 ? currentUser.displayName || "You" : "",
      role: i === 0 ? "Captain" : undefined,
    }));
    setTravelers(trip.id, seats);

    const finalCover = coverUrl || coverForDestination(context.destination);
    setTripCover(trip.id, finalCover);

    setStep("building");
    window.setTimeout(() => {
      finalizeTrip(trip.id, pin ? { pin } : undefined);
      if (pin) void setInvitePin(trip.id, pin);
      router.push(`/plan?trip=${encodeURIComponent(trip.id)}`);
    }, 900);
  }

  if (!currentUser) {
    return (
      <div className="app-signin-shell grid min-h-dvh place-items-center px-5 py-10">
        <div className="w-full max-w-[380px] text-center">
          <Voyager size={64} expression="waiting" className="mx-auto" />
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">
            Sign in
          </h1>
          <button
            type="button"
            className="mt-6 flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
            onClick={() => router.push("/app/auth?next=/app/create")}
          >
            Sign in
          </button>
        </div>
      </div>
    );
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
            if (step === "blueprint") {
              setStep("chat");
              return;
            }
            if (step === "chat") {
              setStep("compose");
              setMessages([]);
              setContext(createEmptyIntakeContext());
              setMemories([]);
              setActiveWidget(null);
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
              activeWidget={activeWidget}
              initialTravelerCount={context.travelerCount}
              drafting={drafting}
              composerValue={composer}
              onComposerChange={setComposer}
              onSendMessage={() => void onChatSend()}
              onWidgetSubmit={(a) => void onWidgetSubmit(a)}
              composerPlaceholder="Or type a reply..."
              footer={
                context.destination ? (
                  <button
                    type="button"
                    className="w-full text-center text-[13px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
                    onClick={() => void onSkipToPlan()}
                    disabled={drafting}
                  >
                    Skip to plan
                  </button>
                ) : null
              }
            />
          </motion.div>
        )}

        {step === "blueprint" && (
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
            <TripBlueprintCard
              context={context}
              coverUrl={coverUrl}
              coverGenerating={coverGenerating}
              tripName={tripName}
              whenLabel={whenLabel}
              peopleCount={peopleCount}
              pin={pin}
              onTripNameChange={setTripName}
              onWhenLabelChange={setWhenLabel}
              onPeopleCountChange={setPeopleCount}
              onPinChange={setPin}
              onUploadCover={onUploadCover}
              onCreate={onCreateTrip}
              createDisabled={coverGenerating}
            />
          </motion.div>
        )}

        {step === "building" && (
          <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
            <Voyager size={96} expression="thinking" pose="cruise" />
            <p className="mt-5 font-display text-xl font-bold tracking-tight">
              Putting it together
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
