"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { Voyager } from "@/components/voyager/Voyager";
import { useDemoStore } from "@/lib/demo-store";
import type { VoyagerExpression } from "@/lib/types";
import type { ExtractedTrip } from "@/lib/intake";
import {
  coverForDestination,
  pickGeneratedCover,
} from "@/lib/trip-covers";

type Step = "intake" | "review" | "building";

const SAMPLE =
  "Family trip to Madrid for Rafa and Maia's wedding at Castillo de Viñuelas, late May 2027. 7 of us: Arik, Batya, Adina, Eitan & Gabi, Noy & Sebas. Need flights TLV-MAD, stays near Chamberí / Malasaña, a Toledo day trip, and group dinners. Mix of couples and shared rooms.";

const STARTERS = [
  { label: "Madrid wedding · 7", prompt: SAMPLE },
  {
    label: "Lisbon long weekend",
    prompt:
      "Lisbon long weekend with 4 friends. Food, miradouros, and a day trip to Cascais.",
  },
  {
    label: "Tokyo food trip",
    prompt:
      "Tokyo food trip for 4 in April. Ramen, sushi, and a Kamakura day trip.",
  },
] as const;

function formatWhen(ex: ExtractedTrip | null): string {
  if (!ex) return "";
  const month = ex.monthHint
    ? ex.monthHint.charAt(0).toUpperCase() + ex.monthHint.slice(1)
    : "";
  if (month && ex.yearHint) return `${month} ${ex.yearHint}`;
  if (month) return month;
  if (ex.lengthDays) return ex.lengthDays;
  return "Dates TBD";
}

function SendArrow({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
    >
      <path
        d="M12 19V5M12 5l-6 6M12 5l6 6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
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
    finalizeTrip,
    setInvitePin,
  } = useDemoStore();

  const [step, setStep] = useState<Step>("intake");
  const [raw, setRaw] = useState("");
  const [tripId, setTripId] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractedTrip | null>(null);
  const [tripName, setTripName] = useState("");
  const [whenLabel, setWhenLabel] = useState("");
  const [peopleCount, setPeopleCount] = useState(2);
  const [pin, setPin] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [coverGenerating, setCoverGenerating] = useState(false);
  const [coverUserPicked, setCoverUserPicked] = useState(false);
  const coverFileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [expression, setExpression] = useState<VoyagerExpression>("celebrating");

  const canSend = raw.trim().length >= 8;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 52), 160)}px`;
  }, [raw, step]);

  useEffect(() => {
    if (step !== "review" || coverUserPicked) return;
    let cancelled = false;
    setCoverGenerating(true);
    setCoverUrl("");
    const seed = `${extracted?.destination || ""}:${extracted?.occasion || ""}:${peopleCount}`;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setCoverUrl(
        pickGeneratedCover(seed) || coverForDestination(extracted?.destination),
      );
      setCoverGenerating(false);
    }, 520);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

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
            className="mt-6 flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-white shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
            onClick={() => router.push("/app/auth?next=/app/create")}
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  function onSend() {
    if (!canSend) return;
    setExpression("thinking");
    const { trip, extracted: ex } = createTripFromIntake(raw);
    setTripId(trip.id);
    setExtracted(ex);
    setTripName(ex.name);
    setWhenLabel(formatWhen(ex));
    setPeopleCount(Math.max(2, Math.min(12, ex.groupSize || 2)));
    setCoverUserPicked(false);
    setStep("review");
    setExpression("found");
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
    if (!tripId) return;
    const name = tripName.trim() || extracted?.name || "Trip";
    updateTripDetails(tripId, {
      name,
      groupSize: peopleCount,
    });
    const seats = Array.from({ length: peopleCount }, (_, i) => ({
      displayName:
        i === 0 ? currentUser?.displayName || "You" : "",
      role: i === 0 ? "Captain" : undefined,
    }));
    setTravelers(tripId, seats);

    const finalCover =
      coverUrl || coverForDestination(extracted?.destination);
    setCoverUrl(finalCover);
    setTripCover(tripId, finalCover);

    setStep("building");
    setExpression("thinking");
    window.setTimeout(() => {
      setExpression("found");
      finalizeTrip(tripId, pin ? { pin } : undefined);
      if (pin) void setInvitePin(tripId, pin);
      setExpression("celebrating");
      router.push(`/plan?trip=${encodeURIComponent(tripId)}`);
    }, 900);
  }

  const travisLine = useMemo(() => {
    const dest = (extracted?.destination || "").split(",")[0];
    return dest
      ? `Love this trip. Here's your starting plan for ${dest}.`
      : "Love this trip. Here's your starting plan.";
  }, [extracted]);

  const fade = reduceMotion
    ? undefined
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  const voyagerFloat = reduceMotion
    ? undefined
    : {
        y: [0, -5, 0],
        transition: {
          duration: 2.4,
          repeat: Infinity,
          ease: "easeInOut" as const,
        },
      };

  return (
    <div className="app-signin-shell min-h-dvh px-4 pb-10 pt-5 sm:px-6">
      <div className="mx-auto flex w-full max-w-[440px] flex-col lg:max-w-[480px] lg:pt-8">
        <button
          type="button"
          className="mb-6 self-start text-[15px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
          onClick={() => {
            if (step === "review") {
              setStep("intake");
              setExpression("celebrating");
              return;
            }
            router.push("/app");
          }}
        >
          ← Back
        </button>

        {step === "intake" && (
          <motion.div
            className="flex flex-1 flex-col"
            {...(fade || {})}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="flex flex-col items-center pt-6 text-center sm:pt-10">
              <motion.div
                className="relative"
                initial={reduceMotion ? false : { scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
              >
                <motion.div
                  className="relative"
                  animate={voyagerFloat}
                >
                  <div
                    aria-hidden
                    className="pointer-events-none absolute left-1/2 top-1/2 h-[5.5rem] w-[5.5rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color-mix(in_srgb,#19C76B_22%,transparent)] blur-2xl"
                  />
                  <Voyager
                    size={72}
                    expression={
                      expression === "idle" ? "celebrating" : expression
                    }
                    pose="hover"
                  />
                </motion.div>
              </motion.div>
              <h1 className="mt-5 font-display text-[2rem] font-bold tracking-tight text-[var(--foreground)] sm:text-[2.25rem]">
                Where are we headed?
              </h1>
              <p className="mt-2 max-w-[20rem] text-[15px] font-medium leading-snug text-[var(--muted-foreground)]">
                Tell me the place, dates, and who&apos;s coming. I&apos;ll put it
                together.
              </p>
            </div>

            <div className="mt-8 w-full">
              <div className="relative rounded-[1.75rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)] transition focus-within:border-[color-mix(in_srgb,var(--travis-green)_45%,var(--border))] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--travis-green)_18%,transparent)]">
                <textarea
                  ref={textareaRef}
                  className="block w-full resize-none bg-transparent px-5 pb-14 pt-4 text-[16px] leading-relaxed text-[var(--foreground)] outline-none placeholder:text-[color-mix(in_srgb,var(--muted-foreground)_75%,transparent)]"
                  rows={2}
                  value={raw}
                  onChange={(e) => setRaw(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      onSend();
                    }
                  }}
                  placeholder="Madrid in May for 7 friends..."
                  aria-label="Trip idea"
                />
                <button
                  type="button"
                  aria-label="Send"
                  disabled={!canSend}
                  onClick={onSend}
                  className={`absolute bottom-3 right-3 flex h-11 w-11 items-center justify-center rounded-full transition ${
                    canSend
                      ? "bg-[#19C76B] text-white shadow-[0_6px_16px_rgba(25,199,107,0.35)] hover:brightness-105 active:scale-95"
                      : "bg-[var(--muted)] text-[color-mix(in_srgb,var(--muted-foreground)_55%,transparent)]"
                  }`}
                >
                  <SendArrow />
                </button>
              </div>

              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {STARTERS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setRaw(chip.prompt);
                      requestAnimationFrame(() => textareaRef.current?.focus());
                    }}
                    className="rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-[13px] font-semibold text-[var(--foreground)] transition hover:border-[color-mix(in_srgb,var(--travis-green)_40%,var(--border))] hover:bg-[color-mix(in_srgb,var(--travis-green)_8%,var(--card))] active:scale-[0.98]"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {step === "review" && (
          <motion.div
            className="space-y-5"
            {...(fade || {})}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="flex items-start gap-3">
              <motion.div
                className="relative shrink-0"
                animate={voyagerFloat}
              >
                <div
                  aria-hidden
                  className="pointer-events-none absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color-mix(in_srgb,#19C76B_20%,transparent)] blur-xl"
                />
                <Voyager
                  size={44}
                  expression={expression === "found" ? "celebrating" : expression}
                  pose="hover"
                />
              </motion.div>
              <motion.div
                className="mt-1 max-w-[85%] rounded-2xl rounded-tl-md bg-[var(--card)] px-4 py-3 text-[15px] font-medium leading-snug text-[var(--foreground)] shadow-[var(--shadow-soft)]"
                initial={reduceMotion ? false : { opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.3, delay: 0.05 }}
              >
                {travisLine}
              </motion.div>
            </div>

            <div className="overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)]">
              <div className="relative aspect-[16/10] overflow-hidden bg-[var(--muted)]">
                {coverGenerating || !coverUrl ? (
                  <div className="absolute inset-0 animate-pulse bg-[color-mix(in_srgb,var(--muted)_70%,var(--card))]" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={coverUrl}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                )}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />
                <button
                  type="button"
                  className="absolute bottom-3 right-3 rounded-full bg-black/45 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur-sm transition hover:bg-black/55"
                  onClick={() => coverFileRef.current?.click()}
                >
                  Upload photo
                </button>
                <input
                  ref={coverFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    onUploadCover(e.target.files?.[0] || null);
                    e.target.value = "";
                  }}
                />
              </div>

              <div className="border-t border-[var(--border)]">
                <label className="ios-row">
                  <span className="ios-label shrink-0">Name</span>
                  <input
                    className="ios-control min-w-0 flex-1 text-right font-semibold"
                    value={tripName}
                    onChange={(e) => setTripName(e.target.value)}
                  />
                </label>
                <label className="ios-row">
                  <span className="ios-label shrink-0">When</span>
                  <input
                    className="ios-control min-w-0 flex-1 text-right font-semibold"
                    value={whenLabel}
                    onChange={(e) => setWhenLabel(e.target.value)}
                    placeholder="May 2027"
                  />
                </label>
                <div className="ios-row">
                  <span className="ios-label shrink-0">People</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Fewer people"
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--muted)] text-[15px] font-bold text-[var(--foreground)] transition active:scale-95 disabled:opacity-40"
                      disabled={peopleCount <= 2}
                      onClick={() =>
                        setPeopleCount((n) => Math.max(2, n - 1))
                      }
                    >
                      −
                    </button>
                    <span className="min-w-[1.5rem] text-center text-[15px] font-bold tabular-nums">
                      {peopleCount}
                    </span>
                    <button
                      type="button"
                      aria-label="More people"
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--muted)] text-[15px] font-bold text-[var(--foreground)] transition active:scale-95 disabled:opacity-40"
                      disabled={peopleCount >= 12}
                      onClick={() =>
                        setPeopleCount((n) => Math.min(12, n + 1))
                      }
                    >
                      +
                    </button>
                  </div>
                </div>
                <label className="ios-row border-b-0">
                  <span className="ios-label shrink-0">PIN</span>
                  <input
                    className="ios-control min-w-0 flex-1 text-right tracking-[0.28em]"
                    placeholder="Optional"
                    inputMode="numeric"
                    maxLength={8}
                    value={pin}
                    onChange={(e) =>
                      setPin(e.target.value.replace(/\D/g, ""))
                    }
                  />
                </label>
              </div>
            </div>

            <button
              type="button"
              disabled={coverGenerating || !tripName.trim()}
              onClick={onCreateTrip}
              className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-white shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985] disabled:opacity-45"
            >
              Create trip
            </button>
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
