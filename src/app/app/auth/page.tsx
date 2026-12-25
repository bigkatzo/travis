"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Voyager } from "@/components/voyager/Voyager";
import { AppearanceControl } from "@/components/AppearanceControl";
import { useDemoStore } from "@/lib/demo-store";

function AppleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden fill="currentColor">
      <path d="M16.37 12.63c.03 2.92 2.56 3.89 2.59 3.9-.02.07-.4 1.38-1.33 2.73-.8 1.17-1.64 2.33-2.95 2.36-1.29.02-1.7-.77-3.18-.77-1.47 0-1.93.74-3.15.79-1.26.05-2.22-1.26-3.03-2.42-1.66-2.4-2.93-6.78-1.23-9.74.85-1.47 2.36-2.4 4-2.43 1.25-.02 2.43.84 3.18.84.75 0 2.16-1.04 3.64-.89.62.03 2.36.25 3.48 1.89-.09.06-2.08 1.21-2.02 3.74ZM14.6 5.4c.68-.82 1.13-1.96.98-3.1-1.07.04-2.36.71-3.12 1.54-.68.73-1.28 1.9-1.12 3.02 1.18.09 2.39-.6 3.26-1.46Z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A10.96 10.96 0 0 0 1 12c0 1.77.42 3.45 1.18 4.93l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
      />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden fill="#25D366">
      <path d="M12.04 2C6.58 2 2.15 6.4 2.15 11.82c0 1.96.58 3.79 1.58 5.34L2 22l5.02-1.64a10.1 10.1 0 0 0 5.02 1.34h.01c5.46 0 9.89-4.4 9.89-9.82S17.5 2 12.04 2Zm5.76 13.95c-.24.68-1.4 1.25-1.95 1.33-.5.07-1.13.1-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.17-4.93-4.36-.14-.19-1.15-1.53-1.15-2.92 0-1.39.73-2.07.99-2.35.26-.28.57-.35.76-.35h.55c.17 0 .41-.07.64.49.24.58.82 2 .89 2.15.07.14.12.31.02.5-.1.19-.14.31-.28.48-.14.17-.3.38-.42.51-.14.14-.28.29-.12.56.16.28.7 1.15 1.5 1.86 1.03.91 1.9 1.2 2.17 1.33.27.14.43.12.59-.07.16-.19.68-.79.86-1.06.19-.28.37-.23.62-.14.26.09 1.63.77 1.91.91.28.14.47.21.54.33.07.12.07.68-.17 1.36Z" />
    </svg>
  );
}

function AuthProviderButton({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="auth-provider-btn flex h-12 w-full items-center justify-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 text-[15px] font-semibold text-[var(--foreground)] shadow-[0_1px_2px_rgba(7,59,48,0.06)] transition hover:border-[color-mix(in_srgb,var(--travis-green)_40%,var(--border))] hover:bg-[color-mix(in_srgb,var(--travis-green)_6%,var(--card))] active:scale-[0.985]"
    >
      <span className="grid h-5 w-5 place-items-center">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

function AuthInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/app";
  const { currentUser, signInDemo, signOut } = useDemoStore();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState<string | null>(null);

  function flashNote(msg: string) {
    setNote(msg);
    window.setTimeout(() => setNote((cur) => (cur === msg ? null : cur)), 2400);
  }

  function continueWith(displayName?: string, mail?: string) {
    const n = (displayName ?? name).trim() || "Traveler";
    signInDemo(n, (mail ?? email).trim() || undefined);
    router.push(next);
  }

  if (currentUser) {
    return (
      <div className="app-signin-shell flex min-h-dvh flex-col items-center justify-center px-5 py-10">
        <div className="auth-column w-full max-w-[380px]">
          <div className="flex flex-col items-center text-center">
            <Voyager size={72} expression="found" />
            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">
              You&apos;re in
            </h1>
            <p className="mt-1 text-[15px] text-[var(--muted-foreground)]">
              {currentUser.displayName}
            </p>
            {currentUser.email && (
              <p className="text-sm text-[var(--muted-foreground)]">{currentUser.email}</p>
            )}
          </div>
          <div className="mt-8 space-y-3">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[var(--shadow-soft)]">
              <AppearanceControl />
            </div>
            <button
              type="button"
              className="auth-continue-btn flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-white shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
              onClick={() => router.push(next)}
            >
              Continue
            </button>
            <button
              type="button"
              className="flex h-12 w-full items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)] text-[15px] font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_40%,var(--card))]"
              onClick={() => signOut()}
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
          <Voyager size={64} expression="idle" pose="hover" />
          <h1 className="mt-4 font-display text-[1.75rem] font-bold tracking-tight text-[var(--foreground)] sm:text-3xl">
            Sign in to Travis
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-[var(--muted-foreground)]">
            Plan trips together in one place.
          </p>
        </div>

        <div className="mt-8 flex flex-col gap-2.5">
          <AuthProviderButton
            icon={<AppleIcon />}
            label="Continue with Apple"
            onClick={() => {
              flashNote("Apple Sign In is on the way — continue with your name below.");
            }}
          />
          <AuthProviderButton
            icon={<GoogleIcon />}
            label="Continue with Google"
            onClick={() => {
              flashNote("Google Sign In is on the way — continue with your name below.");
            }}
          />
          <AuthProviderButton
            icon={<WhatsAppIcon />}
            label="Continue with WhatsApp"
            onClick={() => {
              flashNote("WhatsApp codes are on the way — continue with your name below.");
            }}
          />
        </div>

        <div
          className="mt-2 min-h-[1.25rem] text-center text-[13px] font-medium text-[var(--muted-foreground)] transition-opacity"
          aria-live="polite"
        >
          {note || "\u00A0"}
        </div>

        <div className="my-1 flex items-center gap-3" aria-hidden>
          <span className="h-px flex-1 bg-[var(--border)]" />
          <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
            or
          </span>
          <span className="h-px flex-1 bg-[var(--border)]" />
        </div>

        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            continueWith();
          }}
        >
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-[var(--foreground)]">
              Name
            </span>
            <input
              className="auth-input h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--card)] px-3.5 text-[15px] text-[var(--foreground)] outline-none transition placeholder:text-[color-mix(in_srgb,var(--muted-foreground)_70%,transparent)] focus:border-[var(--travis-green)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--travis-green)_35%,transparent)]"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              autoComplete="name"
              autoFocus
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-[var(--foreground)]">
              Email{" "}
              <span className="font-normal text-[var(--muted-foreground)]">(optional)</span>
            </span>
            <input
              className="auth-input h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--card)] px-3.5 text-[15px] text-[var(--foreground)] outline-none transition placeholder:text-[color-mix(in_srgb,var(--muted-foreground)_70%,transparent)] focus:border-[var(--travis-green)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--travis-green)_35%,transparent)]"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              type="email"
              autoComplete="email"
            />
          </label>
          <button
            type="submit"
            className="auth-continue-btn mt-1 flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-white shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
          >
            Continue
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[var(--muted-foreground)]">
          <Link href="/" className="font-semibold text-[var(--foreground)] underline-offset-2 hover:underline">
            Back to Travis
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="app-signin-shell grid min-h-dvh place-items-center">
          <Voyager size={64} expression="thinking" />
        </div>
      }
    >
      <AuthInner />
    </Suspense>
  );
}
