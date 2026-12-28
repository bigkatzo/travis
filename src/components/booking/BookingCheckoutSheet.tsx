"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { formatMoney } from "@/lib/finance";

export const TRAVIS_BOOKING_CHECKOUT_EVENT = "travis:booking-checkout";

export type BookingCheckoutRequest = {
  tripId: string;
  exploreItemId: string;
  offerId?: string | null;
  title?: string;
  bookingType?: "flight" | "stay" | string;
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
};

type IntentResponse = {
  ok?: boolean;
  error?: string;
  code?: string;
  bookingId?: string;
  clientSecret?: string;
  pricing?: Pricing;
};

type SheetState =
  | { kind: "closed" }
  | { kind: "loading"; request: BookingCheckoutRequest }
  | { kind: "ready"; request: BookingCheckoutRequest; clientSecret: string; pricing: Pricing; bookingId: string }
  | { kind: "error"; request: BookingCheckoutRequest; message: string }
  | { kind: "confirmed"; request: BookingCheckoutRequest; pricing: Pricing };

let stripePromise: Promise<Stripe | null> | null = null;

function getStripePromise() {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim();
  if (!key) return null;
  stripePromise ??= loadStripe(key);
  return stripePromise;
}

function PaymentForm({
  pricing,
  onConfirmed,
  onError,
}: {
  pricing: Pricing;
  onConfirmed: () => void;
  onError: (message: string) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements || submitting) return;
    setSubmitting(true);
    try {
      const result = await stripe.confirmPayment({
        elements,
        redirect: "if_required",
        confirmParams: {
          return_url:
            typeof window !== "undefined" ? window.location.href : undefined,
        },
      });
      if (result.error) {
        onError(result.error.message || "Payment failed. Try another card.");
        return;
      }
      onConfirmed();
    } catch {
      onError("Payment failed. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <PaymentElement
        options={{
          layout: "tabs",
        }}
      />
      <button
        type="submit"
        disabled={!stripe || !elements || submitting}
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985] disabled:opacity-50"
      >
        {submitting
          ? "Authorizing…"
          : `Pay ${formatMoney(pricing.totalCents, pricing.currency)}`}
      </button>
    </form>
  );
}

function Breakdown({ pricing }: { pricing: Pricing }) {
  return (
    <div className="rounded-2xl border border-[#E6E4DC] bg-white/80 px-4 py-3 text-[14px] text-[#073B30]">
      <div className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-[#4A635C]">Offer</span>
        <span className="font-semibold">
          {formatMoney(pricing.offerAmountCents, pricing.currency)}
        </span>
      </div>
      {pricing.taxCents > 0 ? (
        <div className="flex items-center justify-between gap-3 py-1.5">
          <span className="text-[#4A635C]">Taxes</span>
          <span className="font-semibold">
            {formatMoney(pricing.taxCents, pricing.currency)}
          </span>
        </div>
      ) : null}
      {pricing.platformFeeCents > 0 ? (
        <div className="flex items-center justify-between gap-3 py-1.5">
          <span className="text-[#4A635C]">Travis fee</span>
          <span className="font-semibold">
            {formatMoney(pricing.platformFeeCents, pricing.currency)}
          </span>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 py-1.5">
          <span className="text-[#4A635C]">Travis fee</span>
          <span className="font-semibold text-[#19C76B]">Included</span>
        </div>
      )}
      <div className="mt-2 flex items-center justify-between gap-3 border-t border-[#E6E4DC] pt-3">
        <span className="font-bold">Total</span>
        <span className="text-lg font-bold">
          {formatMoney(pricing.totalCents, pricing.currency)}
        </span>
      </div>
      <div className="mt-3 inline-flex items-center rounded-full bg-[#EEF7F1] px-3 py-1 text-[12px] font-bold text-[#073B30]">
        {pricing.cancellationLabel}
      </div>
    </div>
  );
}

/**
 * Warm Travis-branded booking drawer. Opens via:
 * - controlled `request` prop, or
 * - window / iframe `travis:booking-checkout` CustomEvent / postMessage.
 */
export function BookingCheckoutSheet({
  request: controlledRequest,
  onClose,
}: {
  request?: BookingCheckoutRequest | null;
  onClose?: () => void;
} = {}) {
  const [state, setState] = useState<SheetState>({ kind: "closed" });
  const publishable = Boolean(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim());
  const stripe = useMemo(() => getStripePromise(), []);

  const close = useCallback(() => {
    setState({ kind: "closed" });
    onClose?.();
  }, [onClose]);

  const startCheckout = useCallback(async (request: BookingCheckoutRequest) => {
    if (!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim()) {
      setState({
        kind: "error",
        request,
        message: "Checkout is not configured yet. Ask the Captain to enable Stripe.",
      });
      return;
    }

    setState({ kind: "loading", request });
    try {
      const res = await fetch("/api/payments/booking-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripId: request.tripId,
          exploreItemId: request.exploreItemId,
          offerId: request.offerId || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as IntentResponse | null;
      if (!res.ok || !data?.ok || !data.clientSecret || !data.pricing || !data.bookingId) {
        setState({
          kind: "error",
          request,
          message: data?.error || "Could not start checkout. Try again.",
        });
        return;
      }
      setState({
        kind: "ready",
        request,
        clientSecret: data.clientSecret,
        pricing: data.pricing,
        bookingId: data.bookingId,
      });
    } catch {
      setState({
        kind: "error",
        request,
        message: "Could not start checkout. Check your connection and try again.",
      });
    }
  }, []);

  useEffect(() => {
    if (controlledRequest) {
      void startCheckout(controlledRequest);
    }
  }, [controlledRequest, startCheckout]);

  useEffect(() => {
    function fromCustomEvent(event: Event) {
      const detail = (event as CustomEvent<BookingCheckoutRequest>).detail;
      if (detail?.tripId && detail?.exploreItemId) void startCheckout(detail);
    }

    function fromMessage(event: MessageEvent) {
      const data = event.data as {
        type?: string;
        tripId?: string;
        exploreItemId?: string;
        offerId?: string;
        title?: string;
        bookingType?: string;
      } | null;
      if (!data || data.type !== TRAVIS_BOOKING_CHECKOUT_EVENT) return;
      if (!data.tripId || !data.exploreItemId) return;
      void startCheckout({
        tripId: data.tripId,
        exploreItemId: data.exploreItemId,
        offerId: data.offerId,
        title: data.title,
        bookingType: data.bookingType,
      });
    }

    window.addEventListener(TRAVIS_BOOKING_CHECKOUT_EVENT, fromCustomEvent);
    window.addEventListener("message", fromMessage);
    return () => {
      window.removeEventListener(TRAVIS_BOOKING_CHECKOUT_EVENT, fromCustomEvent);
      window.removeEventListener("message", fromMessage);
    };
  }, [startCheckout]);

  if (state.kind === "closed") return null;

  const title =
    state.kind === "ready" || state.kind === "confirmed"
      ? state.pricing.title
      : state.request.title || "Checkout";

  return (
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Booking checkout"
    >
      <button
        type="button"
        className="absolute inset-0 bg-[#073B30]/35 backdrop-blur-[2px]"
        aria-label="Close checkout"
        onClick={close}
      />
      <div className="relative z-[1] flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] border border-[#E6E4DC] bg-[#F6F5EF] shadow-[0_-12px_40px_rgba(7,59,48,0.18)] sm:rounded-[28px]">
        <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#4A635C]">
              Travis checkout
            </p>
            <h2 className="mt-1 font-display text-xl font-bold text-[#073B30]">{title}</h2>
          </div>
          <button
            type="button"
            onClick={close}
            className="rounded-full px-3 py-1.5 text-sm font-bold text-[#073B30]/70 transition hover:bg-black/5"
          >
            Close
          </button>
        </div>

        <div className="overflow-y-auto px-5 pb-6 pt-2">
          {state.kind === "loading" ? (
            <div className="flex min-h-40 items-center justify-center text-sm font-semibold text-[#4A635C]">
              Checking live price…
            </div>
          ) : null}

          {state.kind === "error" ? (
            <div className="space-y-4">
              <p className="rounded-2xl border border-[#E8C4C4] bg-[#FFF6F6] px-4 py-3 text-sm font-semibold text-[#7A2E2E]">
                {state.message}
              </p>
              <button
                type="button"
                onClick={() => void startCheckout(state.request)}
                className="flex h-11 w-full items-center justify-center rounded-2xl bg-[#073B30] text-sm font-bold text-[#F6F5EF]"
              >
                Try again
              </button>
            </div>
          ) : null}

          {state.kind === "confirmed" ? (
            <div className="space-y-4 py-4 text-center">
              <p className="text-2xl font-bold text-[#073B30]">You are booked</p>
              <p className="text-sm text-[#4A635C]">
                {formatMoney(state.pricing.totalCents, state.pricing.currency)} hold placed for{" "}
                {state.pricing.title}.
              </p>
              <Breakdown pricing={state.pricing} />
              <button
                type="button"
                onClick={close}
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12]"
              >
                Back to trip
              </button>
            </div>
          ) : null}

          {state.kind === "ready" && publishable && stripe ? (
            <div className="space-y-5">
              <Breakdown pricing={state.pricing} />
              <Elements
                stripe={stripe}
                options={{
                  clientSecret: state.clientSecret,
                  appearance: {
                    theme: "stripe",
                    variables: {
                      colorPrimary: "#19C76B",
                      colorBackground: "#F6F5EF",
                      colorText: "#073B30",
                      colorDanger: "#C0392B",
                      borderRadius: "16px",
                      fontFamily: "inherit",
                    },
                  },
                }}
              >
                <PaymentForm
                  pricing={state.pricing}
                  onConfirmed={() =>
                    setState({
                      kind: "confirmed",
                      request: state.request,
                      pricing: state.pricing,
                    })
                  }
                  onError={(message) =>
                    setState({
                      kind: "error",
                      request: state.request,
                      message,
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

/** Open checkout from non-React surfaces (plan iframe parent). */
export function openBookingCheckout(request: BookingCheckoutRequest) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(TRAVIS_BOOKING_CHECKOUT_EVENT, { detail: request }),
  );
}
