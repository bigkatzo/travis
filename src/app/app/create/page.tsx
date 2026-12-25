"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ShareCodePanel } from "@/components/app/ShareCodePanel";
import { Voyager } from "@/components/voyager/Voyager";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { useDemoStore } from "@/lib/demo-store";
import { shareUrlForCode } from "@/lib/share-code";
import type { IntakeQuestion, VoyagerExpression } from "@/lib/types";
import type { ExtractedTrip } from "@/lib/intake";

type Step =
  | "intake"
  | "quiz"
  | "travelers"
  | "building"
  | "success";

type TravelerDraft = {
  displayName: string;
  loreDescription: string;
  role: string;
};

const SAMPLE =
  "Family trip to Madrid for Rafa and Maia's wedding at Castillo de Viñuelas, late May 2027. Seven of us: Arik, Batya, Adina, Eitan & Gabi, Noy & Sebas. Need flights TLV–MAD, stays near Chamberí / Malasaña, a Toledo day trip, and group dinners. Mix of couples and shared rooms.";

export default function CreateTripPage() {
  const router = useRouter();
  const {
    currentUser,
    createTripFromIntake,
    saveQuizAnswers,
    setTravelers,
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
    { displayName: currentUser?.displayName || "", loreDescription: "Trip captain", role: "Leader" },
  ]);
  const [pin, setPin] = useState("");
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [expression, setExpression] = useState<VoyagerExpression>("idle");

  const inviteUrl = useMemo(() => {
    if (shareCode) {
      const origin = typeof window !== "undefined" ? window.location.origin : undefined;
      return shareUrlForCode(shareCode, origin);
    }
    if (!inviteToken || typeof window === "undefined") return "";
    return `${window.location.origin}/invite/${inviteToken}`;
  }, [inviteToken, shareCode]);

  if (!currentUser) {
    return (
      <div className="app-signin-shell grid min-h-dvh place-items-center px-5 py-10">
        <div className="w-full max-w-[380px] text-center">
          <Voyager size={64} expression="waiting" className="mx-auto" />
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">
            Sign in to start a trip
          </h1>
          <p className="mt-2 text-[15px] text-[var(--muted-foreground)]">
            Plan trips together in one place.
          </p>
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
    setShareCode(trip.shareCode);
    setExtracted(ex);
    setQuestions(qs);
    const count = Math.max(ex.groupSize, 2);
    setTravelerDrafts((prev) => {
      const next = [...prev];
      if (next[0] && !next[0].displayName.trim() && currentUser?.displayName) {
        next[0] = {
          ...next[0],
          displayName: currentUser.displayName,
          loreDescription: next[0].loreDescription || "Trip captain",
          role: next[0].role || "Leader",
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
    // Always keep a named leader seat.
    if (!seats[0]?.displayName.trim() && currentUser?.displayName) {
      seats[0] = {
        ...(seats[0] || { loreDescription: "", role: "Leader" }),
        displayName: currentUser.displayName,
        role: seats[0]?.role || "Leader",
        loreDescription: seats[0]?.loreDescription || "Trip captain",
      };
    }
    if (!seats.some((t) => t.displayName.trim())) return;
    // Pad to group size so invite picker shows every open seat (P2…Pn).
    const target = Math.max(extracted?.groupSize || seats.length, seats.length, 2);
    while (seats.length < Math.min(target, 12)) {
      seats.push({ displayName: "", loreDescription: "", role: "" });
    }
    setTravelers(
      tripId,
      seats.map((t, i) => ({
        displayName: t.displayName.trim() || (i === 0 ? currentUser?.displayName || `P${i + 1}` : `P${i + 1}`),
        loreDescription: t.loreDescription.trim() || undefined,
        role: t.role.trim() || (i === 0 ? "Leader" : undefined),
      })),
    );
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
            {step === "intake" && "Tell Travis"}
            {step === "quiz" && "A few more things"}
            {step === "travelers" && "Who's coming?"}
            {step === "building" && "Putting it together"}
            {step === "success" && "You're live"}
          </p>
          <h1 className="font-display text-2xl font-bold lg:text-3xl">
            {step === "success" ? extracted?.name || "Your trip" : "Start a trip"}
          </h1>
        </div>
      </div>

      {step === "intake" && (
        <GlassCard className="space-y-4 p-5" surface="frosted">
          <p className="text-sm text-[var(--muted-foreground)]">
            Tell me about the trip — where you&apos;re going, who&apos;s coming, what&apos;s the
            occasion…
          </p>
          <textarea
            className="min-h-[160px] w-full rounded-2xl border border-[var(--border)] bg-[var(--card)]/90 p-4 text-[15px] outline-none focus:ring-2 focus:ring-[var(--travis-green)]"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={SAMPLE}
          />
          <button
            type="button"
            className="text-xs font-semibold text-[var(--sky)] underline"
            onClick={() => setRaw(SAMPLE)}
          >
            Use sample (Madrid wedding)
          </button>
          <GlassButton
            size="lg"
            material="tinted"
            className="w-full bg-[var(--travis-green)] font-bold text-white"
            disabled={raw.trim().length < 12}
            onClick={() => void onIntakeNext()}
          >
            Continue
          </GlassButton>
        </GlassCard>
      )}

      {step === "quiz" && (
        <div className="space-y-4">
          {extracted && (
            <GlassCard className="p-4" surface="frosted">
              <p className="text-sm font-semibold text-[var(--travis-green)]">Travis heard</p>
              <p className="font-display text-lg font-bold">{extracted.name}</p>
              <p className="text-sm text-[var(--muted-foreground)]">
                {extracted.destination} · {extracted.groupSize} travelers · {extracted.vibe}
              </p>
            </GlassCard>
          )}
          {questions.map((q) => (
            <GlassCard key={q.id} className="space-y-3 p-5" surface="frosted">
              <p className="font-semibold">{q.question}</p>
              <div className="flex flex-wrap gap-2">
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
                        : "bg-[var(--card)]/80 text-[var(--deep-forest)]"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
              {q.allowFreeText && (
                <input
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--travis-green)]"
                  placeholder="Something else…"
                  value={freeText[q.id] || ""}
                  onChange={(e) =>
                    setFreeText((f) => ({ ...f, [q.id]: e.target.value }))
                  }
                />
              )}
            </GlassCard>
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
            <GlassCard key={i} className="space-y-3 p-5" surface="frosted">
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--muted-foreground)]">
                P{i + 1}
                {i === 0 ? " · You" : ""}
              </p>
              <input
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-3 py-2.5 font-semibold outline-none focus:ring-2 focus:ring-[var(--travis-green)]"
                placeholder="Name"
                value={t.displayName}
                onChange={(e) => {
                  const next = [...travelers];
                  next[i] = { ...t, displayName: e.target.value };
                  setTravelerDrafts(next);
                }}
              />
              <input
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--travis-green)]"
                placeholder="Role (finance guy, party guy…)"
                value={t.role}
                onChange={(e) => {
                  const next = [...travelers];
                  next[i] = { ...t, role: e.target.value };
                  setTravelerDrafts(next);
                }}
              />
              <textarea
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--travis-green)]"
                placeholder="Lore — who are they on this trip?"
                rows={2}
                value={t.loreDescription}
                onChange={(e) => {
                  const next = [...travelers];
                  next[i] = { ...t, loreDescription: e.target.value };
                  setTravelerDrafts(next);
                }}
              />
            </GlassCard>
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

          <GlassCard className="space-y-2 p-5" surface="frosted">
            <p className="font-semibold">Optional invite PIN</p>
            <p className="text-xs text-[var(--muted-foreground)]">
              Friends must enter this PIN to join. Only you see the invite link.
            </p>
            <input
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-3 py-2.5 tracking-[0.3em] outline-none focus:ring-2 focus:ring-[var(--travis-green)]"
              placeholder="····"
              inputMode="numeric"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            />
          </GlassCard>

          <GlassButton
            size="lg"
            material="tinted"
            className="w-full bg-[var(--travis-green)] font-bold text-white"
            disabled={!travelers.some((t) => t.displayName.trim())}
            onClick={onTravelersNext}
          >
            GOT IT! Putting your trip together. Let&apos;s go
          </GlassButton>
        </div>
      )}

      {step === "building" && (
        <div className="flex min-h-[40vh] flex-col items-center justify-center text-center">
          <Voyager size={100} expression="thinking" pose="cruise" />
          <p className="mt-6 font-display text-xl font-bold">
            GOT IT! Putting your trip together.
          </p>
          <p className="mt-2 text-[var(--muted-foreground)]">Let&apos;s go.</p>
        </div>
      )}

      {step === "success" && tripId && (
        <div className="space-y-4">
          <GlassCard className="overflow-hidden p-0" surface="frosted">
            <div
              className="flex flex-col items-center px-5 py-10 text-center text-white"
              style={{
                background:
                  "linear-gradient(145deg, #073B30 0%, #19C76B 70%, #FFDA55 140%)",
              }}
            >
              <Voyager size={88} expression="celebrating" pose="lift-off" color="#FFDA55" />
              <h2 className="mt-4 font-display text-2xl font-bold">
                {extracted?.name}
              </h2>
              <p className="mt-1 text-white/85">{extracted?.destination}</p>
            </div>
            <div className="space-y-3 p-5">
              <p className="text-sm font-semibold">Share with friends</p>
              {shareCode ? (
                <ShareCodePanel shareCode={shareCode} tripName={extracted?.name || "Trip"} />
              ) : (
                <div className="flex gap-2">
                  <input
                    readOnly
                    className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-3 py-2 text-xs"
                    value={inviteUrl}
                  />
                  <GlassButton
                    size="sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(inviteUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? "Copied" : "Copy"}
                  </GlassButton>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <GlassButton
                  asChild
                  size="sm"
                  surface="frosted"
                >
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`You're invited to ${extracted?.name}: ${inviteUrl}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Share WhatsApp
                  </a>
                </GlassButton>
                <GlassButton
                  asChild
                  size="sm"
                  surface="frosted"
                >
                  <a
                    href={`mailto:?subject=${encodeURIComponent(`You're invited to ${extracted?.name}`)}&body=${encodeURIComponent(inviteUrl)}`}
                  >
                    Share email
                  </a>
                </GlassButton>
              </div>
              {pin && (
                <p className="text-xs text-[var(--muted-foreground)]">
                  PIN enabled. Friends will need it to join.
                </p>
              )}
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
