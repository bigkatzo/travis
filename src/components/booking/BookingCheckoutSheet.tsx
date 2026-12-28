"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { Stripe } from "@stripe/stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { useBodyScrollLock } from "@/lib/scroll-lock";

export const TRAVIS_BOOKING_CHECKOUT_EVENT = "travis:booking-checkout";

export type BookingCheckoutRequest = {
  tripId: string;
  exploreItemId: string;
  offerId?: string | null;
  title?: string;
  bookingType?: string;
};

type Pricing = {
  offerAmountCents: number;
  platformFeeCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  title: string;
  provider: string;
  bookingType: string;
  cancellationLabel: string;
  dateLabel?: string | null;
};

type TravelerDraft = {
  givenName: string;
  familyName: string;
  email: string;
  phone: string;
  bornOn: string;
};

type IntentResponse = {
  ok?: boolean;
  error?: string;
  bookingId?: string;
  clientSecret?: string;
  pricing?: Pricing;
};

type ExecuteResponse = {
  ok?: boolean;
  error?: string;
  status?: string;
  confirmationCode?: string | null;
  pnr?: string | null;
  providerOrderId?: string | null;
  captured?: boolean;
  released?: boolean;
};

type SheetState =
  | { kind: "closed" }
  | { kind: "loading"; request: BookingCheckoutRequest }
  | { kind: "review"; request: BookingCheckoutRequest; pricing: Pricing; message: string }
  | {
      kind: "ready";
      request: BookingCheckoutRequest;
      bookingId: string;
      clientSecret: string;
      pricing: Pricing;
      stripe: Stripe;
    }
  | { kind: "error"; request: BookingCheckoutRequest; message: string; signIn?: boolean }
  | {
      kind: "confirmed";
      request: BookingCheckoutRequest;
      pricing: Pricing;
      confirmationCode: string | null;
      pnr: string | null;
    }
  | {
      kind: "failed";
      request: BookingCheckoutRequest;
      pricing: Pricing;
      message: string;
      released: boolean;
    };

const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || "";
let stripePromise: Promise<Stripe | null> | null = null;

function getStripe() {
  stripePromise ??= loadStripe(PUBLISHABLE_KEY).catch(() => {
    stripePromise = null;
    return null;
  });
  return stripePromise;
}

function money(cents: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

const PRIMARY =
  "flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#073B30] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985] disabled:opacity-50";

const FIELD =
  "h-11 w-full rounded-2xl border border-[#E6E4DC] bg-white px-3 text-sm font-semibold text-[#073B30] outline-none focus:border-[#19C76B] focus:ring-2 focus:ring-[#19C76B]/25";

function emptyTraveler(): TravelerDraft {
  return { givenName: "", familyName: "", email: "", phone: "", bornOn: "" };
}

function PaymentForm({
  pricing,
  bookingId,
  onConfirmed,
  onFailed,
}: {
  pricing: Pricing;
  bookingId: string;
  onConfirmed: (result: { confirmationCode: string | null; pnr: string | null }) => void;
  onFailed: (message: string, released: boolean) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [traveler, setTraveler] = useState<TravelerDraft>(emptyTraveler);
  const needsDob = pricing.bookingType === "flight";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!stripe || !elements || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      if (!traveler.givenName.trim() || !traveler.familyName.trim()) {
        setError("Enter the traveler first and last name.");
        return;
      }
      if (!traveler.email.trim() || !traveler.email.includes("@")) {
        setError("Enter a valid traveler email.");
        return;
      }
      if (!traveler.phone.trim()) {
        setError("Enter a traveler phone number.");
        return;
      }
      if (needsDob && !/^\d{4}-\d{2}-\d{2}$/.test(traveler.bornOn.trim())) {
        setError("Flights need a date of birth (YYYY-MM-DD).");
        return;
      }

      const result = await stripe.confirmPayment({
        elements,
        redirect: "if_required",
        confirmParams: { return_url: window.location.href },
      });
      if (result.error) {
        setError(result.error.message || "Payment failed. Try another card.");
        return;
      }
      const status = result.paymentIntent?.status;
      if (status !== "requires_capture" && status !== "succeeded" && status !== "processing") {
        setError("Payment was not completed. Try again.");
        return;
      }

      const executeRes = await fetch("/api/payments/execute-booking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          idempotencyKey: `execute:${bookingId}`,
          traveler: {
            givenName: traveler.givenName.trim(),
            familyName: traveler.familyName.trim(),
            email: traveler.email.trim(),
            phone: traveler.phone.trim(),
            bornOn: traveler.bornOn.trim() || undefined,
          },
        }),
      });
      const executeData = (await executeRes.json().catch(() => null)) as ExecuteResponse | null;
      if (!executeRes.ok || !executeData?.ok) {
        onFailed(
          executeData?.error || "The supplier could not complete this booking.",
          Boolean(executeData?.released) || executeRes.status === 409,
        );
        return;
      }
      onConfirmed({
        confirmationCode: executeData.confirmationCode ?? executeData.providerOrderId ?? null,
        pnr: executeData.pnr ?? null,
      });
    } catch {
      setError("Booking failed. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="space-y-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#4A635C]">
          Traveler details
        </p>
        <div className="grid grid-cols-2 gap-2">
          <input
            className={FIELD}
            name="givenName"
            autoComplete="given-name"
            placeholder="First name"
            value={traveler.givenName}
            onChange={(e) => setTraveler((t) => ({ ...t, givenName: e.target.value }))}
            required
          />
          <input
            className={FIELD}
            name="familyName"
            autoComplete="family-name"
            placeholder="Last name"
            value={traveler.familyName}
            onChange={(e) => setTraveler((t) => ({ ...t, familyName: e.target.value }))}
            required
          />
        </div>
        <input
          className={FIELD}
          name="email"
          type="email"
          autoComplete="email"
          placeholder="Email"
          value={traveler.email}
          onChange={(e) => setTraveler((t) => ({ ...t, email: e.target.value }))}
          required
        />
        <input
          className={FIELD}
          name="phone"
          type="tel"
          autoComplete="tel"
          placeholder="Phone (+1...)"
          value={traveler.phone}
          onChange={(e) => setTraveler((t) => ({ ...t, phone: e.target.value }))}
          required
        />
        {needsDob ? (
          <input
            className={FIELD}
            name="bornOn"
            type="date"
            autoComplete="bday"
            value={traveler.bornOn}
            onChange={(e) => setTraveler((t) => ({ ...t, bornOn: e.target.value }))}
            required
          />
        ) : null}
      </div>
      <PaymentElement options={{ layout: "tabs" }} />
      {error ? (
        <p role="alert" className="rounded-2xl border border-[#E8C4C4] bg-[#FFF6F6] px-4 py-3 text-sm font-semibold text-[#7A2E2E]">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={!stripe || !elements || submitting} className={PRIMARY}>
        {submitting ? "Booking…" : `Pay ${money(pricing.totalCents, pricing.currency)}`}
      </button>
      <p className="text-center text-xs text-[#4A635C]">
        Your card is held now and charged once the booking is confirmed.
      </p>
    </form>
  );
}

function Breakdown({ pricing }: { pricing: Pricing }) {
  const fees = pricing.taxCents + pricing.platformFeeCents;
  return (
    <div className="rounded-2xl border border-[#E6E4DC] bg-white px-4 py-3 text-[14px] text-[#073B30]">
      <dl>
        <div className="flex items-center justify-between gap-3 py-1.5">
          <dt className="text-[#4A635C]">Offer price</dt>
          <dd className="font-semibold">{money(pricing.offerAmountCents - pricing.taxCents, pricing.currency)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-1.5">
          <dt className="text-[#4A635C]">Taxes and fees</dt>
          <dd className="font-semibold">{fees > 0 ? money(fees, pricing.currency) : "Included"}</dd>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3 border-t border-[#E6E4DC] pt-3">
          <dt className="font-bold">Total</dt>
          <dd className="text-lg font-bold">{money(pricing.totalCents, pricing.currency)}</dd>
        </div>
      </dl>
      <span className="mt-3 inline-flex items-center rounded-full bg-[#EEF7F1] px-3 py-1 text-[12px] font-bold text-[#073B30]">
        {pricing.cancellationLabel}
      </span>
    </div>
  );
}

function toRequest(data: unknown): BookingCheckoutRequest | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (typeof d.tripId !== "string" || !d.tripId || typeof d.exploreItemId !== "string" || !d.exploreItemId) {
    return null;
  }
  return {
    tripId: d.tripId,
    exploreItemId: d.exploreItemId,
    offerId: typeof d.offerId === "string" ? d.offerId : null,
    title: typeof d.title === "string" ? d.title : undefined,
    bookingType: typeof d.bookingType === "string" ? d.bookingType : undefined,
  };
}

/**
 * Travis-branded booking checkout drawer. Opens from a same-origin
 * `travis:booking-checkout` postMessage sent by the Explore workspace.
 */
export function BookingCheckoutSheet() {
  const [state, setState] = useState<SheetState>({ kind: "closed" });
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const attempt = useRef(0);
  const open = state.kind !== "closed";
  useBodyScrollLock(open);

  const close = useCallback(() => {
    attempt.current += 1;
    setState({ kind: "closed" });
  }, []);

  const startCheckout = useCallback(async (request: BookingCheckoutRequest, accepted?: Pricing) => {
    const id = ++attempt.current;
    const settle = (next: SheetState) => {
      if (attempt.current === id) setState(next);
    };

    if (!PUBLISHABLE_KEY) {
      settle({ kind: "error", request, message: "Checkout is not available yet. Try again later." });
      return;
    }

    settle({ kind: "loading", request });
    try {
      const [res, stripe] = await Promise.all([
        fetch("/api/payments/booking-intent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tripId: request.tripId,
            exploreItemId: request.exploreItemId,
            offerId: request.offerId || undefined,
            expectedAmountCents: accepted?.totalCents,
            expectedCurrency: accepted?.currency,
          }),
        }),
        getStripe(),
      ]);
      const data = (await res.json().catch(() => null)) as IntentResponse | null;
      if (res.status === 401) {
        settle({ kind: "error", request, message: "Sign in to book with Travis.", signIn: true });
        return;
      }
      if (res.status === 409 && data?.pricing) {
        settle({ kind: "review", request, pricing: data.pricing, message: data.error || "This offer changed." });
        return;
      }
      if (!res.ok || !data?.ok || !data.clientSecret || !data.pricing || !data.bookingId) {
        settle({ kind: "error", request, message: data?.error || "Could not start checkout. Try again." });
        return;
      }
      if (!stripe) {
        settle({ kind: "error", request, message: "Could not load secure payment. Try again." });
        return;
      }
      settle({
        kind: "ready",
        request,
        bookingId: data.bookingId,
        clientSecret: data.clientSecret,
        pricing: data.pricing,
        stripe,
      });
    } catch {
      settle({ kind: "error", request, message: "Could not start checkout. Check your connection and try again." });
    }
  }, []);

  useEffect(() => {
    function fromMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if ((event.data as { type?: unknown } | null)?.type !== TRAVIS_BOOKING_CHECKOUT_EVENT) return;
      const request = toRequest(event.data);
      if (request) void startCheckout(request);
    }
    window.addEventListener("message", fromMessage);
    return () => window.removeEventListener("message", fromMessage);
  }, [startCheckout]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (state.kind === "closed") return null;

  const pricing = "pricing" in state ? state.pricing : null;
  const title = pricing?.title || state.request.title || "Checkout";

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center sm:p-6">
      <div className="absolute inset-0 bg-[#073B30]/35 backdrop-blur-[2px]" aria-hidden="true" onClick={close} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] border border-[#E6E4DC] bg-[#F6F5EF] text-[#073B30] shadow-[0_-12px_40px_rgba(7,59,48,0.18)] outline-none sm:rounded-[28px]"
      >
        <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-5">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#4A635C]">Travis checkout</p>
            <h2 id={titleId} className="mt-1 font-display text-xl font-bold">
              {title}
            </h2>
            {pricing?.dateLabel ? <p className="mt-0.5 text-sm text-[#4A635C]">{pricing.dateLabel}</p> : null}
          </div>
          <button
            type="button"
            onClick={close}
            className="shrink-0 rounded-full px-3 py-1.5 text-sm font-bold text-[#073B30]/70 transition hover:bg-black/5"
          >
            Close
          </button>
        </div>

        <div className="overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2">
          {state.kind === "loading" ? (
            <div role="status" className="flex min-h-40 flex-col items-center justify-center gap-3 text-sm font-semibold text-[#4A635C]">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-[#19C76B]/30 border-t-[#19C76B]" aria-hidden="true" />
              Checking live price…
            </div>
          ) : null}

          {state.kind === "error" ? (
            <div className="space-y-4">
              <p role="alert" className="rounded-2xl border border-[#E8C4C4] bg-[#FFF6F6] px-4 py-3 text-sm font-semibold text-[#7A2E2E]">
                {state.message}
              </p>
              {state.signIn ? (
                <Link href={`/app/auth?next=${encodeURIComponent(window.location.pathname)}`} className={PRIMARY}>
                  Sign in
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => void startCheckout(state.request)}
                  className="flex h-11 w-full items-center justify-center rounded-2xl bg-[#073B30] text-sm font-bold text-[#F6F5EF]"
                >
                  Try again
                </button>
              )}
            </div>
          ) : null}

          {state.kind === "review" ? (
            <div className="space-y-4">
              <p role="status" className="text-sm font-semibold text-[#4A635C]">{state.message}</p>
              <Breakdown pricing={state.pricing} />
              <button type="button" className={PRIMARY} onClick={() => void startCheckout(state.request, state.pricing)}>
                Continue with {money(state.pricing.totalCents, state.pricing.currency)}
              </button>
            </div>
          ) : null}

          {state.kind === "confirmed" ? (
            <div role="status" className="space-y-4 pt-2">
              <div className="text-center">
                <p className="font-display text-2xl font-bold">Booking confirmed</p>
                <p className="mt-1 text-sm text-[#4A635C]">
                  Your confirmation email is on its way from hello@travis.run.
                </p>
                {state.confirmationCode || state.pnr ? (
                  <p className="mt-3 rounded-2xl border border-[#D7EADF] bg-[#EEF7F1] px-4 py-3 text-sm font-bold text-[#073B30]">
                    {state.pnr ? `PNR ${state.pnr}` : null}
                    {state.pnr && state.confirmationCode && state.pnr !== state.confirmationCode
                      ? " · "
                      : null}
                    {state.confirmationCode && state.confirmationCode !== state.pnr
                      ? `Ref ${state.confirmationCode}`
                      : null}
                  </p>
                ) : null}
              </div>
              <Breakdown pricing={state.pricing} />
              <button type="button" onClick={close} className={PRIMARY}>
                Back to trip
              </button>
            </div>
          ) : null}

          {state.kind === "failed" ? (
            <div className="space-y-4 pt-2">
              <p role="alert" className="rounded-2xl border border-[#E8C4C4] bg-[#FFF6F6] px-4 py-3 text-sm font-semibold text-[#7A2E2E]">
                {state.message}
              </p>
              <p className="text-sm text-[#4A635C]">
                {state.released
                  ? "Your card hold was released. You were not charged."
                  : "If a hold remains on your card, it will clear automatically."}
              </p>
              <Breakdown pricing={state.pricing} />
              <button
                type="button"
                onClick={() => void startCheckout(state.request)}
                className="flex h-11 w-full items-center justify-center rounded-2xl bg-[#073B30] text-sm font-bold text-[#F6F5EF]"
              >
                Try again
              </button>
            </div>
          ) : null}

          {state.kind === "ready" ? (
            <div className="space-y-5">
              <Breakdown pricing={state.pricing} />
              <Elements
                key={state.clientSecret}
                stripe={state.stripe}
                options={{
                  clientSecret: state.clientSecret,
                  appearance: {
                    theme: "stripe",
                    variables: {
                      colorPrimary: "#073B30",
                      colorBackground: "#FFFFFF",
                      colorText: "#073B30",
                      colorTextSecondary: "#4A635C",
                      colorDanger: "#C0392B",
                      borderRadius: "14px",
                    },
                  },
                }}
              >
                <PaymentForm
                  pricing={state.pricing}
                  bookingId={state.bookingId}
                  onConfirmed={(result) =>
                    setState({
                      kind: "confirmed",
                      request: state.request,
                      pricing: state.pricing,
                      confirmationCode: result.confirmationCode,
                      pnr: result.pnr,
                    })
                  }
                  onFailed={(message, released) =>
                    setState({
                      kind: "failed",
                      request: state.request,
                      pricing: state.pricing,
                      message,
                      released,
                    })
                  }
                />
              </Elements>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
