"use client";

import Link from "next/link";
import { Travis } from "@/components/travis/Travis";
import { ANON_CREDIT_LIMIT_MESSAGE } from "@/lib/security/anon-credits-shared";
import { createAuthHref } from "@/lib/create-trip/pending-draft";

type Props = {
  /** Optional override; defaults to the server copy. */
  message?: string;
  /** Called when the traveler taps Log in (parent should persist draft first). */
  onLoginClick?: () => void;
};

/**
 * Minimalist inline gate shown in create chat when anonymous AI credits are spent.
 */
export function AnonCreditGateCard({
  message = ANON_CREDIT_LIMIT_MESSAGE,
  onLoginClick,
}: Props) {
  const href = createAuthHref({ resume: "continue_chat" });

  return (
    <div className="mx-auto w-full max-w-[400px] overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)] px-5 py-6 text-center shadow-[var(--shadow-soft)]">
      <Travis size={56} expression="idle" pose="hover" />
      <p className="mt-3 font-display text-lg font-bold tracking-tight">
        {message}
      </p>
      <Link
        href={href}
        onClick={onLoginClick}
        className="mt-5 flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985]"
      >
        Log in
      </Link>
    </div>
  );
}
