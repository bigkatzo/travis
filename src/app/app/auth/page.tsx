"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Voyager } from "@/components/voyager/Voyager";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { AppearanceControl } from "@/components/AppearanceControl";
import { useDemoStore } from "@/lib/demo-store";

function AuthInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/app";
  const { currentUser, signInDemo, signOut } = useDemoStore();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  if (currentUser) {
    return (
      <div className="travis-shell flex min-h-dvh flex-col items-center justify-center px-5">
        <Voyager size={72} expression="found" />
        <h1 className="mt-4 font-display text-2xl font-bold">You&apos;re in</h1>
        <p className="mt-1 text-[var(--muted-foreground)]">{currentUser.displayName}</p>
        {currentUser.email && (
          <p className="text-sm text-[var(--muted-foreground)]">{currentUser.email}</p>
        )}
        <div className="mt-8 flex w-full max-w-sm flex-col gap-3">
          <GlassCard className="p-4" surface="frosted">
            <AppearanceControl />
          </GlassCard>
          <GlassButton
            size="lg"
            material="tinted"
            className="w-full bg-[var(--travis-green)] font-bold text-white"
            onClick={() => router.push(next)}
          >
            Continue
          </GlassButton>
          <GlassButton
            size="lg"
            surface="frosted"
            className="w-full"
            onClick={() => {
              signOut();
            }}
          >
            Sign out
          </GlassButton>
        </div>
      </div>
    );
  }

  return (
    <div className="travis-shell flex min-h-dvh flex-col justify-center px-5 py-10">
      <Voyager size={72} expression="idle" className="mx-auto" />
      <h1 className="mt-4 text-center font-display text-3xl font-bold">Sign in</h1>
      <p className="mt-2 text-center text-sm text-[var(--muted-foreground)]">
        Demo sign-in — Apple, Google, email OTP, and WhatsApp codes arrive when Supabase Auth is
        connected. No messages are sent from this build.
      </p>

      <GlassCard className="mt-8 space-y-4 p-5" surface="frosted">
        <label className="block text-sm font-semibold">
          Display name
          <input
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-3 py-2.5 outline-none focus:ring-2 focus:ring-[var(--travis-green)]"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            autoComplete="name"
          />
        </label>
        <label className="block text-sm font-semibold">
          Email <span className="font-normal text-[var(--muted-foreground)]">(optional)</span>
          <input
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-3 py-2.5 outline-none focus:ring-2 focus:ring-[var(--travis-green)]"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            type="email"
            autoComplete="email"
          />
        </label>
        <GlassButton
          size="lg"
          material="tinted"
          className="w-full bg-[var(--travis-green)] font-bold text-white"
          disabled={!name.trim()}
          onClick={() => {
            signInDemo(name, email || undefined);
            router.push(next);
          }}
        >
          Continue in demo
        </GlassButton>
      </GlassCard>

      <div className="mt-6 grid gap-2 opacity-60">
        <button
          type="button"
          disabled
          className="rounded-xl border border-[var(--border)] bg-[var(--card)]/60 px-4 py-3 text-sm font-semibold"
        >
          Sign in with Apple — soon
        </button>
        <button
          type="button"
          disabled
          className="rounded-xl border border-[var(--border)] bg-[var(--card)]/60 px-4 py-3 text-sm font-semibold"
        >
          Sign in with Google — soon
        </button>
        <button
          type="button"
          disabled
          className="rounded-xl border border-[var(--border)] bg-[var(--card)]/60 px-4 py-3 text-sm font-semibold"
        >
          Email / WhatsApp code — soon
        </button>
      </div>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="grid min-h-dvh place-items-center">
          <Voyager size={64} expression="thinking" />
        </div>
      }
    >
      <AuthInner />
    </Suspense>
  );
}
