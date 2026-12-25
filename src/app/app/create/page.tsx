"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Voyager } from "@/components/voyager/Voyager";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { useDemoStore } from "@/lib/demo-store";
import type { IntakeQuestion, VoyagerExpression } from "@/lib/types";
import type { ExtractedTrip } from "@/lib/intake";
import {
  buildCoverPrompt,
  coverForDestination,
  pickGeneratedCover,
  resolveTripCover,
} from "@/lib/trip-covers";

type Step =
  | "intake"
  | "quiz"
  | "travelers"
  | "cover"
  | "building"
  | "success";

type TravelerDraft = {
  displayName: string;
  loreDescription: string;
  role: string;
};

const SAMPLE =
  "Family trip to Madrid for Rafa and Maia's wedding at Castillo de Viñuelas, late May 2027. Seven of us: Arik, Batya, Adina, Eitan & Gabi, Noy & Sebas. Need flights TLV–MAD, stays near Chamberí / Malasaña, a Toledo day trip, and group dinners. Mix of couples and shared rooms.";

const STEP_LABEL: Record<Step, string> = {
  intake: "New trip",
  quiz: "Details",
  travelers: "Travelers",
  cover: "Trip cover",
  building: "Building",
  success: "Share",
};

export default function CreateTripPage() {
  const router = useRouter();
  const {
    currentUser,
    createTripFromIntake,
    saveQuizAnswers,
    setTravelers,
    setTripCover,
    finalizeTrip,
    setInvitePin,
  } = useDemoStore();

  const [step, setStep] = useState<Step>("intake");
  const [raw, setRaw] = useState("");
  const [tripId, setTripId] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractedTrip | null>(null);
  const [questions, setQuestions] = useState<IntakeQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [freeText, setFreeText] = useState<Record<string, string>>({});
  const [travelers, setTravelerDrafts] = useState<TravelerDraft[]>([
    { displayName: currentUser?.displayName || "", loreDescription: "", role: "Captain" },
  ]);
  const [pin, setPin] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [coverPrompt, setCoverPrompt] = useState("");
  const [coverGenerating, setCoverGenerating] = useState(false);
  const [coverAiNote, setCoverAiNote] = useState(false);
  const coverFileRef = useRef<HTMLInputElement>(null);
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [expression, setExpression] = useState<VoyagerExpression>("idle");

  const inviteUrl = useMemo(() => {
    if (!inviteToken || typeof window === "undefined") return "";
    return `${window.location.origin}/invite/${inviteToken}`;
  }, [inviteToken]);

  const canContinueIntake = raw.trim().length >= 12;
  const canContinueTravelers = travelers.some((t) => t.displayName.trim());

  if (!currentUser) {
    return (
      <div className="app-signin-shell grid min-h-dvh place-items-center px-5 py-10">
        <div className="w-full max-w-[380px] text-center">
          <Voyager size={64} expression="waiting" className="mx-auto" />
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">Sign in</h1>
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

  async function onIntakeNext() {
    setExpression("thinking");
    const { trip, extracted: ex, questions: qs } = createTripFromIntake(raw);
    setTripId(trip.id);
    setExtracted(ex);
    setQuestions(qs);
    const count = Math.max(ex.groupSize, 2);
    setTravelerDrafts((prev) => {
      const next = [...prev];
      if (next[0] && !next[0].displayName.trim() && currentUser?.displayName) {
        next[0] = {
          ...next[0],
          displayName: currentUser.displayName,
          loreDescription: next[0].loreDescription || "",
          role: next[0].role || "Captain",
        };
      }
      while (next.length < Math.min(count, 12)) {
        next.push({
          displayName: "",
          loreDescription: "",
          role: "",
        });
      }
      return next.slice(0, count);
    });
    setStep(qs.length ? "quiz" : "travelers");
    setExpression("found");
  }

  function onQuizNext() {
    if (!tripId) return;
    const merged: Record<string, string> = {};
    for (const q of questions) {
      merged[q.id] = freeText[q.id]?.trim() || answers[q.id] || "";
    }
    saveQuizAnswers(tripId, merged);
    setStep("travelers");
  }

  function onTravelersNext() {
    if (!tripId) return;
    const seats = [...travelers];
    if (!seats[0]?.displayName.trim() && currentUser?.displayName) {
      seats[0] = {
        ...(seats[0] || { loreDescription: "", role: "Captain" }),
        displayName: currentUser.displayName,
        role: seats[0]?.role || "Captain",
        loreDescription: seats[0]?.loreDescription || "",
      };
    }
    if (!seats.some((t) => t.displayName.trim())) return;
    const target = Math.max(extracted?.groupSize || seats.length, seats.length, 2);
    while (seats.length < Math.min(target, 12)) {
      seats.push({ displayName: "", loreDescription: "", role: "" });
    }
    setTravelers(
      tripId,
      seats.map((t, i) => ({
        displayName: t.displayName.trim() || (i === 0 ? currentUser?.displayName || `P${i + 1}` : `P${i + 1}`),
        loreDescription: t.loreDescription.trim() || undefined,
        role: t.role.trim() || (i === 0 ? "Captain" : undefined),
      })),
    );
    const preset = coverForDestination(extracted?.destination);
    setCoverUrl(preset);
    setCoverPrompt(
      buildCoverPrompt({
        destination: extracted?.destination,
        occasion: extracted?.occasion,
        vibe: extracted?.vibe,
        travelerNames: seats.map((t) => t.displayName.trim()).filter(Boolean),
      }),
    );
    setCoverAiNote(false);
    setStep("cover");
  }

  function onGenerateCover() {
    if (coverGenerating) return;
    setCoverGenerating(true);
    setCoverAiNote(false);
    const seed = `${extracted?.destination || ""}:${extracted?.occasion || ""}:${travelers.map((t) => t.displayName).join(",")}`;
    window.setTimeout(() => {
      const next = pickGeneratedCover(seed);
      setCoverUrl(next);
      setCoverPrompt(
        buildCoverPrompt({
          destination: extracted?.destination,
          occasion: extracted?.occasion,
          vibe: extracted?.vibe,
          travelerNames: travelers.map((t) => t.displayName.trim()).filter(Boolean),
        }),
      );
      setCoverGenerating(false);
      setCoverAiNote(true);
    }, 750);
  }

  function onUploadCover(file: File | null) {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCoverUrl(reader.result);
        setCoverAiNote(false);
      }
    };
    reader.readAsDataURL(file);
  }

  function onCoverNext() {
    if (!tripId) return;
    const finalCover =
      coverUrl ||
      resolveTripCover({
        coverImageUrl: null,
        destination: extracted?.destination,
      });
    setTripCover(tripId, finalCover);
    setStep("building");
    setExpression("thinking");
    setTimeout(() => {
      setExpression("found");
      const { token } = finalizeTrip(tripId, pin ? { pin } : undefined);
      if (pin) void setInvitePin(tripId, pin);
      setInviteToken(token);
      setStep("success");
      setExpression("celebrating");
    }, 1800);
  }

  return (
    <div className="app-signin-shell min-h-dvh px-4 pb-16 pt-6 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-[560px] lg:pt-10">
      <button
        type="button"
        className="mb-4 text-sm font-semibold text-[var(--muted-foreground)]"
        onClick={() => router.push("/app")}
      >
        ← Back
      </button>

      <div className="mb-6 flex items-center gap-3 lg:mb-8">
        <Voyager size={56} expression={expression} pose={step === "building" ? "cruise" : "hover"} />
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--travis-green)]">
            {STEP_LABEL[step]}
          </p>
          <h1 className="font-display text-2xl font-bold lg:text-3xl">
            {step === "success" ? extracted?.name || "Trip" : "New trip"}
          </h1>
        </div>
      </div>

      {step === "intake" && (
        <div className="space-y-4">
          <div className="ios-group">
            <label className="ios-row ios-row-stack">
              <span className="ios-label">Description</span>
              <textarea
                className="ios-control min-h-[160px] w-full resize-y"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                placeholder={SAMPLE}
              />
            </label>
          </div>
          <button
            type="button"
            className="text-xs font-semibold text-[var(--sky)] underline"
            onClick={() => setRaw(SAMPLE)}
          >
            Use Madrid sample
          </button>
          <GlassButton
            size="lg"
            material="tinted"
            className="w-full bg-[var(--travis-green)] font-bold text-white"
            disabled={!canContinueIntake}
            onClick={() => void onIntakeNext()}
          >
            Continue
          </GlassButton>
        </div>
      )}

      {step === "quiz" && (
        <div className="space-y-4">
          {extracted && (
            <GlassCard className="p-4" surface="frosted">
              <p className="font-display text-lg font-bold">{extracted.name}</p>
              <p className="text-sm text-[var(--muted-foreground)]">
                {extracted.destination} · {extracted.groupSize} travelers · {extracted.vibe}
              </p>
            </GlassCard>
          )}
          {questions.map((q) => (
            <div key={q.id} className="ios-group space-y-0">
              <div className="ios-row ios-row-stack">
                <p className="ios-label">{q.question}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {q.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() =>
                        setAnswers((a) => ({ ...a, [q.id]: opt }))
                      }
                      className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                        answers[q.id] === opt
                          ? "bg-[var(--travis-green)] text-white"
                          : "bg-[var(--muted)] text-[var(--foreground)]"
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
              {q.allowFreeText && (
                <label className="ios-row">
                  <span className="ios-label shrink-0">Other</span>
                  <input
                    className="ios-control min-w-0 flex-1 text-right"
                    placeholder="Optional"
                    value={freeText[q.id] || ""}
                    onChange={(e) =>
                      setFreeText((f) => ({ ...f, [q.id]: e.target.value }))
                    }
                  />
                </label>
              )}
            </div>
          ))}
          <GlassButton
            size="lg"
            material="tinted"
            className="w-full bg-[var(--travis-green)] font-bold text-white"
            onClick={onQuizNext}
          >
            Continue
          </GlassButton>
        </div>
      )}

      {step === "travelers" && (
        <div className="space-y-4">
          {travelers.map((t, i) => (
            <div key={i} className="ios-group">
              <div className="ios-row">
                <span className="ios-label">
                  P{i + 1}
                  {i === 0 ? " · You" : ""}
                </span>
              </div>
              <label className="ios-row">
                <span className="ios-label shrink-0">Name</span>
                <input
                  className="ios-control min-w-0 flex-1 text-right font-semibold"
                  placeholder="Required"
                  value={t.displayName}
                  onChange={(e) => {
                    const next = [...travelers];
                    next[i] = { ...t, displayName: e.target.value };
                    setTravelerDrafts(next);
                  }}
                />
              </label>
              <label className="ios-row">
                <span className="ios-label shrink-0">Role</span>
                <input
                  className="ios-control min-w-0 flex-1 text-right"
                  placeholder="Optional"
                  value={t.role}
                  onChange={(e) => {
                    const next = [...travelers];
                    next[i] = { ...t, role: e.target.value };
                    setTravelerDrafts(next);
                  }}
                />
              </label>
              <label className="ios-row ios-row-stack">
                <span className="ios-label">Notes</span>
                <textarea
                  className="ios-control w-full resize-none"
                  placeholder="Optional"
                  rows={2}
                  value={t.loreDescription}
                  onChange={(e) => {
                    const next = [...travelers];
                    next[i] = { ...t, loreDescription: e.target.value };
                    setTravelerDrafts(next);
                  }}
                />
              </label>
            </div>
          ))}
          <button
            type="button"
            className="text-sm font-semibold text-[var(--sky)]"
            onClick={() =>
              setTravelerDrafts((t) => [
                ...t,
                { displayName: "", loreDescription: "", role: "" },
              ])
            }
          >
            + Add traveler
          </button>

          <div className="ios-group">
            <label className="ios-row">
              <span className="ios-label shrink-0">Invite PIN</span>
              <input
                className="ios-control min-w-0 flex-1 text-right tracking-[0.3em]"
                placeholder="Optional"
                inputMode="numeric"
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
            </label>
          </div>

          <GlassButton
            size="lg"
            material="tinted"
            className="w-full bg-[var(--travis-green)] font-bold text-white"
            disabled={!canContinueTravelers}
            onClick={onTravelersNext}
          >
            Continue
          </GlassButton>
        </div>
      )}

      {step === "cover" && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)]">
            <div className="relative aspect-[16/10] overflow-hidden bg-[var(--muted)]">
              {coverGenerating ? (
                <div className="absolute inset-0 animate-pulse bg-[color-mix(in_srgb,var(--muted)_70%,var(--card))]" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={
                    coverUrl ||
                    coverForDestination(extracted?.destination)
                  }
                  alt=""
                  className="h-full w-full object-cover"
                />
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/65 via-black/20 to-transparent" />
              <p className="absolute bottom-3 left-4 right-4 truncate font-display text-lg font-bold text-white drop-shadow">
                {(extracted?.destination || "Trip").split(",")[0]}
              </p>
            </div>
            <div className="space-y-1 px-4 py-3">
              <p className="font-display text-base font-bold tracking-tight">
                {extracted?.name || "Trip"}
              </p>
              <p className="text-sm text-[var(--muted-foreground)]">
                {[extracted?.occasion, extracted?.vibe].filter(Boolean).join(" · ") || "Cover"}
              </p>
            </div>
          </div>

          <div className="ios-group">
            <div className="ios-row ios-row-stack gap-2">
              <span className="ios-label">Trip cover</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="inline-flex h-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-4 text-[13px] font-semibold"
                  onClick={() => coverFileRef.current?.click()}
                >
                  Upload photo
                </button>
                <button
                  type="button"
                  className="inline-flex h-10 items-center justify-center rounded-full bg-[#19C76B] px-4 text-[13px] font-bold text-white disabled:opacity-55"
                  disabled={coverGenerating}
                  onClick={onGenerateCover}
                >
                  Generate with Travis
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
            </div>
            {coverPrompt ? (
              <div className="ios-row ios-row-stack">
                <span className="ios-label">Prompt</span>
                <p className="text-[13px] leading-snug text-[var(--muted-foreground)]">
                  {coverPrompt}
                </p>
                {coverAiNote ? (
                  <p className="text-[12px] text-[var(--muted-foreground)]">
                    Connects when Travis AI is live
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <GlassButton
            size="lg"
            material="tinted"
            className="w-full bg-[var(--travis-green)] font-bold text-white"
            disabled={coverGenerating}
            onClick={onCoverNext}
          >
            Create trip
          </GlassButton>
        </div>
      )}

      {step === "building" && (
        <div className="flex min-h-[40vh] flex-col items-center justify-center text-center">
          <Voyager size={100} expression="thinking" pose="cruise" />
          <p className="mt-6 font-display text-xl font-bold">Building trip</p>
        </div>
      )}

      {step === "success" && tripId && (
        <div className="space-y-4">
          <GlassCard className="overflow-hidden p-0" surface="frosted">
            <div className="relative aspect-[16/10] overflow-hidden bg-[var(--muted)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={
                  coverUrl ||
                  coverForDestination(extracted?.destination)
                }
                alt=""
                className="h-full w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/65 via-black/25 to-transparent" />
              <div className="absolute bottom-3 left-4 right-4 text-white">
                <h2 className="font-display text-xl font-bold drop-shadow">
                  {extracted?.name}
                </h2>
                <p className="text-sm text-white/90">{extracted?.destination}</p>
              </div>
            </div>
            <div className="space-y-3 p-5">
              <div className="ios-group">
                <label className="ios-row">
                  <span className="ios-label shrink-0">Invite link</span>
                  <input
                    readOnly
                    className="ios-control min-w-0 flex-1 truncate text-right text-xs"
                    value={inviteUrl}
                  />
                </label>
              </div>
              <div className="flex gap-2">
                <GlassButton
                  size="sm"
                  className="flex-1"
                  onClick={async () => {
                    await navigator.clipboard.writeText(inviteUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? "Copied" : "Copy link"}
                </GlassButton>
                <GlassButton asChild size="sm" surface="frosted" className="flex-1">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`You're invited to ${extracted?.name}: ${inviteUrl}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    WhatsApp
                  </a>
                </GlassButton>
              </div>
              {pin ? (
                <p className="text-center text-xs text-[var(--muted-foreground)]">
                  PIN {pin} required to join
                </p>
              ) : null}
              <GlassButton
                size="lg"
                material="tinted"
                className="w-full bg-[var(--travis-green)] font-bold text-white"
                onClick={() => router.push(`/app/trips/${tripId}`)}
              >
                Open trip
              </GlassButton>
            </div>
          </GlassCard>
        </div>
      )}
      </div>
    </div>
  );
}
