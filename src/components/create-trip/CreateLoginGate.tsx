"use client";

import { useState, type FormEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Travis } from "@/components/travis/Travis";
import { authClient } from "@/lib/auth-client";
import { rememberAuthNext } from "@/lib/auth/auth-next-cookie";
import {
  peekPendingCreateDraft,
  type PendingCreateResumeAction,
} from "@/lib/create-trip/pending-draft";

type Props = {
  /** Shown under the thinking beat while the gate is up. */
  thinkingLabel?: string;
  resumeAction: PendingCreateResumeAction;
  /**
   * Called after a successful in-place OTP verify.
   * Parent must wait for the authenticated session effect to start create
   * (do not call create while isAuthenticated is still false).
   */
  onAuthenticated: (payload?: { captainName?: string }) => void;
  /** Optional dismiss when the traveler wants to keep browsing the brief. */
  onDismiss?: () => void;
  /** Captain name when collected on this gate (no separate name step). */
  captainName?: string;
  onCaptainNameChange?: (name: string) => void;
  /** Ask for a name here when the brief card did not capture one. */
  requireName?: boolean;
  /** Compact trip summary shown above the form. */
  summary?: { title: string; detail: string };
  onGuest?: (name: string) => void;
};

/**
 * Minimalist login gate layered over the Create Trip "thinking" moment.
 * Email OTP uses the same Better Auth client as `/app/auth`.
 */
export function CreateLoginGate({
  onAuthenticated,
  summary,
  onGuest,
  captainName = "",
  onCaptainNameChange,
  requireName = false,
}: Props) {
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState<"email" | "otp">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  function resolvedName(): string {
    return captainName.trim().replace(/\s+/g, " ");
  }

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !trimmed.includes("@")) {
      setNote("Enter a valid email.");
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      rememberAuthNext("/app/create");
      const pending = peekPendingCreateDraft();
      let sendError: string | null = null;
      if (pending?.draft) {
        // Capture the draft together with the code request so the code and
        // confirm link carry it to whichever device signs in.
        const name = resolvedName();
        const res = await fetch("/api/trips/intake-draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: trimmed,
            draft: {
              ...pending.draft,
              ...(name ? { captainName: name } : {}),
            },
          }),
        }).catch(() => null);
        if (!res || !res.ok) {
          const json = res ? await res.json().catch(() => null) : null;
          sendError = json?.error || "Could not send code. Try again.";
        }
      } else {
        const result = await authClient.emailOtp.sendVerificationOtp({
          email: trimmed,
          type: "sign-in",
        });
        if (result.error) {
          sendError = result.error.message || "Could not send code. Try again.";
        }
      }
      if (sendError) {
        setNote(sendError);
        return;
      }
      setEmail(trimmed);
      setStep("otp");
      setNote("You can also use the link in that email.");
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not send code.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(e: FormEvent) {
    e.preventDefault();
    const code = otp.trim();
    if (!/^\d{6}$/.test(code)) {
      setNote("Enter the 6-digit code.");
      return;
    }
    if (requireName) {
      const name = resolvedName();
      if (name.length < 2 || /^(captain|leader|user|guest|traveler|me)$/i.test(name)) {
        setNote("Add your first name so the crew knows the Captain.");
        return;
      }
    }
    setBusy(true);
    setNote(null);
    try {
      const result = await authClient.signIn.emailOtp({
        email: email.trim().toLowerCase(),
        otp: code,
      });
      if (result.error) {
        setNote(result.error.message || "Invalid code. Try again.");
        return;
      }
      try {
        await fetch("/api/trips/claim", { method: "POST" });
      } catch {
        /* best-effort claim */
      }
      // Bind this browser to the draft captured with the code just used.
      try {
        await fetch("/api/trips/intake-draft/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ otp: code }),
        });
      } catch {
        /* local draft still resumes on this device */
      }
      // Persist create_trip draft + queue BEFORE refreshing session, so the
      // parent auth effect can start create once isAuthenticated flips.
      onAuthenticated({
        captainName: requireName ? resolvedName() : resolvedName() || undefined,
      });
      try {
        await authClient.getSession();
      } catch {
        /* parent effect still retries once session propagates */
      }
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not verify code.");
    } finally {
      setBusy(false);
    }
  }

  const field =
    "h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--background)] px-4 text-[15px] outline-none transition focus:border-[#19C76B] focus:ring-2 focus:ring-[#19C76B]/25";
  const cta =
    "flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985] travis-disabled-control";

  return (
    <motion.div
      className="w-full overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)]"
      {...(reduceMotion
        ? {}
        : {
            initial: { opacity: 0, y: 12 },
            animate: { opacity: 1, y: 0 },
            transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] },
          })}
    >
      {summary ? (
        <div className="border-b border-[var(--border)] bg-[#19C76B]/[0.07] px-5 py-4 sm:px-6">
          <p className="truncate font-display text-lg font-bold tracking-tight">{summary.title}</p>
          <p className="mt-0.5 text-[13px] leading-snug text-[var(--muted-foreground)]">{summary.detail}</p>
        </div>
      ) : null}
      <div className="px-5 py-6 sm:px-6">
        <div className="flex flex-col items-center text-center">
          <Travis size={56} expression="idle" pose="hover" />
          <h2 className="mt-3 font-display text-xl font-bold tracking-tight">
            {step === "email" ? "Save your trip" : "Check your email"}
          </h2>
          <p className="mt-1 text-[14px] text-[var(--muted-foreground)]">
            {step === "email" ? "Sign in and I'll build it right away." : `We sent a code to ${email}`}
          </p>
        </div>

        {step === "email" ? (
          <form className="mt-5 space-y-3" onSubmit={(e) => void sendCode(e)}>
            {requireName ? (
              <input
                className={field}
                value={captainName}
                onChange={(e) => onCaptainNameChange?.(e.target.value)}
                placeholder="First name"
                aria-label="First name"
                autoComplete="given-name"
                autoFocus
                required
              />
            ) : null}
            <input
              className={field}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              aria-label="Email"
              type="email"
              autoComplete="email"
              autoFocus={!requireName}
              required
            />
            <button type="submit" disabled={busy} className={cta}>
              {busy ? "Sending…" : "Send code"}
            </button>
          </form>
        ) : (
          <form className="mt-5 space-y-3" onSubmit={(e) => void verifyCode(e)}>
            <input
              className={`${field} text-center tracking-[0.35em]`}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="••••••"
              aria-label="6-digit code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
            />
            <button type="submit" disabled={busy} className={cta}>
              {busy ? "Checking…" : "Verify code"}
            </button>
            <button
              type="button"
              disabled={busy}
              className="flex h-9 w-full items-center justify-center text-[13px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
              onClick={() => {
                setStep("email");
                setOtp("");
                setNote(null);
              }}
            >
              Use a different email
            </button>
          </form>
        )}

        {onGuest && step === "email" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onGuest(resolvedName())}
            className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)] text-[15px] font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))] travis-disabled-control"
          >
            Continue as guest
          </button>
        ) : null}

        {note ? (
          <p className="mt-3 text-center text-[13px] font-medium text-[var(--muted-foreground)]" aria-live="polite">
            {note}
          </p>
        ) : null}
      </div>
    </motion.div>
  );
}
