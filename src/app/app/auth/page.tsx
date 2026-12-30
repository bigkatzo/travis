"use client";

import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { Travis } from "@/components/travis/Travis";
import { AppearanceControl } from "@/components/AppearanceControl";
import { ProfilePhotoControl } from "@/components/app/ProfilePhotoControl";
import { authClient, useSession } from "@/lib/auth-client";
import { rememberAuthNext } from "@/lib/auth/auth-next-cookie";
import { safeNextPath } from "@/lib/auth/safe-next";
import { useDemoStore } from "@/lib/demo-store";

type AuthStep = "email" | "otp";

function AuthInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = useMemo(() => safeNextPath(params.get("next")), [params]);
  const linkError = params.get("error") === "otp_link";
  const { data: session, isPending } = useSession();
  const { currentUser, signOut: demoSignOut, updateProfileAvatar } = useDemoStore();

  const [step, setStep] = useState<AuthStep>("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(
    linkError
      ? "That confirm link expired or was already used. Enter a fresh code, or request a new one."
      : null,
  );

  const authUser = session?.user ?? null;

  useEffect(() => {
    if (linkError) return;
    setNote(null);
  }, [step, email, linkError]);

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
      rememberAuthNext(next);
      const result = await authClient.emailOtp.sendVerificationOtp({
        email: trimmed,
        type: "sign-in",
      });
      if (result.error) {
        setNote(result.error.message || "Could not send code. Try again.");
        return;
      }
      setEmail(trimmed);
      setStep("otp");
      setNote("Check your email for a confirm link or 6-digit code.");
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
      // Migrate any travis_guest trip seats onto this Better Auth user.
      try {
        await fetch("/api/trips/claim", { method: "POST" });
      } catch {
        /* claim is best-effort; trip seats stay claimable later */
      }
      // If this code was requested with an intake draft (possibly on another
      // device), bind this browser so /app/create resumes that chat.
      let boundDraft = false;
      try {
        const claimRes = await fetch("/api/trips/intake-draft/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ otp: code }),
        });
        const claimJson = claimRes.ok ? await claimRes.json().catch(() => null) : null;
        boundDraft = Boolean(claimJson?.bound);
      } catch {
        /* no draft to resume */
      }
      router.push(boundDraft ? "/app/create" : next);
      router.refresh();
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not verify code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      await authClient.signOut();
      demoSignOut();
      // Drop this browser's cached local trips so the next account never sees them.
      try {
        localStorage.removeItem("travis_demo_v2");
      } catch {
        /* ignore */
      }
      setStep("email");
      setOtp("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (isPending) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  if (authUser || currentUser) {
    const name = authUser?.name || currentUser?.displayName || "Traveler";
    const mail = authUser?.email || currentUser?.email;
    const avatar = authUser?.image || currentUser?.avatarUrl;

    return (
      <div className="app-signin-shell flex min-h-dvh flex-col items-center justify-center px-5 py-10">
        <div className="auth-column w-full max-w-[380px]">
          <div className="flex flex-col items-center text-center">
            <Travis size={72} expression="found" />
            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">Settings</h1>
            <p className="mt-1 text-[15px] text-[var(--muted-foreground)]">{name}</p>
            {mail ? (
              <p className="text-sm text-[var(--muted-foreground)]">{mail}</p>
            ) : null}
          </div>
          <div className="mt-8 space-y-3">
            {currentUser ? (
              <div className="ios-group">
                <div className="px-3 py-3">
                  <ProfilePhotoControl
                    name={name}
                    avatarUrl={avatar}
                    onChange={(url) => updateProfileAvatar(url)}
                  />
                </div>
              </div>
            ) : null}
            <div className="ios-group p-1">
              <div className="px-3 py-3">
                <AppearanceControl />
              </div>
            </div>
            <button
              type="button"
              className="auth-continue-btn flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
              onClick={() => router.push(next)}
            >
              Continue
            </button>
            <button
              type="button"
              disabled={busy}
              className="flex h-12 w-full items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)] text-[15px] font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_40%,var(--card))] disabled:opacity-60"
              onClick={() => void handleSignOut()}
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-signin-shell flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="auth-column w-full max-w-[380px]">
        <div className="flex flex-col items-center text-center">
          <Travis size={64} expression="idle" pose="hover" />
          <h1 className="mt-4 font-display text-[1.75rem] font-bold tracking-tight text-[var(--foreground)] sm:text-3xl">
            Sign in
          </h1>
          <p className="mt-2 text-[15px] text-[var(--muted-foreground)]">
            {step === "email"
              ? "Email a 6-digit code. No password."
              : `Code sent to ${email}`}
          </p>
        </div>

        {step === "email" ? (
          <form className="mt-8 space-y-4" onSubmit={(e) => void sendCode(e)}>
            <div className="ios-group">
              <label className="ios-row">
                <span className="ios-label">Email</span>
                <input
                  className="ios-control min-w-0 flex-1"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@email.com"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  required
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="auth-continue-btn flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985] disabled:opacity-60"
            >
              {busy ? "Sending…" : "Send code"}
            </button>
          </form>
        ) : (
          <form className="mt-8 space-y-4" onSubmit={(e) => void verifyCode(e)}>
            <div className="ios-group">
              <label className="ios-row">
                <span className="ios-label">Code</span>
                <input
                  className="ios-control min-w-0 flex-1 tracking-[0.35em]"
                  value={otp}
                  onChange={(e) =>
                    setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="••••••"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="auth-continue-btn flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985] disabled:opacity-60"
            >
              {busy ? "Checking…" : "Verify code"}
            </button>
            <button
              type="button"
              disabled={busy}
              className="flex h-11 w-full items-center justify-center text-[14px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
              onClick={() => {
                setStep("email");
                setOtp("");
              }}
            >
              Use a different email
            </button>
          </form>
        )}

        <div
          className="mt-3 min-h-[1.25rem] text-center text-[13px] font-medium text-[var(--muted-foreground)]"
          aria-live="polite"
        >
          {note || "\u00A0"}
        </div>

        <p className="mt-6 text-center text-sm text-[var(--muted-foreground)]">
          <Link
            href={next}
            className="font-semibold text-[var(--foreground)] underline-offset-2 hover:underline"
          >
            Continue as guest
          </Link>
          <span className="mx-2 text-[var(--border)]" aria-hidden>
            ·
          </span>
          <Link
            href="/"
            className="font-semibold text-[var(--foreground)] underline-offset-2 hover:underline"
          >
            Back
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<TravisBrandSplash className="min-h-dvh w-full" />}>
      <AuthInner />
    </Suspense>
  );
}
