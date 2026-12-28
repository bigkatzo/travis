/**
 * Stripe server client for Travis Wallet + manual-capture booking holds.
 * Safe when STRIPE_SECRET_KEY is unset (CI / local / preview builds).
 */
import Stripe from "stripe";
import {
  assertCurrencyCode,
  assertPositiveIntegerCents,
  LedgerValidationError,
} from "@/lib/ledger/tab";

export type BookingProvider = "duffel" | "nuitee" | "travala" | "direct";
export type BookingType = "flight" | "stay" | "experience" | "esim" | "car";

const apiVersion = "2026-12-16.endive" as Stripe.LatestApiVersion;

let cached: { key: string; stripe: Stripe } | undefined;

export function getStripeSecretKey(): string | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim() || "";
  return key || null;
}

export function isStripeConfigured(): boolean {
  return Boolean(getStripeSecretKey());
}

export function getStripeWebhookSecret(): string | null {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || "";
  return secret || null;
}

/** Lazy Stripe SDK. Returns null when the secret key is unset. */
export function getStripe(): Stripe | null {
  const key = getStripeSecretKey();
  if (!key) return null;
  if (cached?.key === key) return cached.stripe;
  const stripe = new Stripe(key, {
    apiVersion,
    typescript: true,
    appInfo: { name: "Travis", url: "https://travis.run" },
  });
  cached = { key, stripe };
  return stripe;
}

export function requireStripe(): Stripe {
  const stripe = getStripe();
  if (!stripe) {
    throw new Error("STRIPE_SECRET_KEY is not configured");
  }
  return stripe;
}

export function normalizeCurrency(currency: unknown): string {
  if (typeof currency !== "string") {
    throw new LedgerValidationError("currency must be a 3-letter ISO 4217 code");
  }
  return assertCurrencyCode(currency.trim().toUpperCase());
}

/**
 * Find or create a Stripe Customer tagged with travis_user_id metadata.
 * Prefers an existing customer when searchable; falls back to create.
 */
export async function getOrCreateStripeCustomer(input: {
  userId: string;
  email?: string | null;
  name?: string | null;
  stripe?: Stripe;
}): Promise<Stripe.Customer> {
  const stripe = input.stripe ?? requireStripe();
  const userId = input.userId.trim();
  if (!userId) throw new Error("userId is required");

  try {
    const found = await stripe.customers.search({
      query: `metadata['travis_user_id']:'${userId.replace(/'/g, "")}'`,
      limit: 1,
    });
    if (found.data[0]) return found.data[0];
  } catch {
    // Search may be unavailable on some test keys; fall through to create.
  }

  return stripe.customers.create({
    email: input.email?.trim() || undefined,
    name: input.name?.trim() || undefined,
    metadata: { travis_user_id: userId },
  });
}

export async function createWalletSetupIntent(input: {
  userId: string;
  email?: string | null;
  name?: string | null;
  stripe?: Stripe;
}): Promise<{ customerId: string; setupIntentId: string; clientSecret: string }> {
  const stripe = input.stripe ?? requireStripe();
  const customer = await getOrCreateStripeCustomer({ ...input, stripe });
  const setupIntent = await stripe.setupIntents.create({
    customer: customer.id,
    usage: "off_session",
    allowed_payment_method_types: ["card"],
    metadata: { travis_user_id: input.userId },
  });
  if (!setupIntent.client_secret) {
    throw new Error("Stripe SetupIntent missing client_secret");
  }
  return {
    customerId: customer.id,
    setupIntentId: setupIntent.id,
    clientSecret: setupIntent.client_secret,
  };
}

export type CreateBookingIntentInput = {
  amountCents: number;
  currency: string;
  customerId: string;
  tripId: string;
  bookingId: string;
  userId: string;
  bookingType: BookingType;
  provider: BookingProvider;
  description?: string;
  stripe?: Stripe;
};

/** Manual-capture PaymentIntent used as a pre-booking authorization hold. */
export async function createManualCapturePaymentIntent(
  input: CreateBookingIntentInput,
): Promise<{ paymentIntentId: string; clientSecret: string }> {
  const amount = assertPositiveIntegerCents(input.amountCents);
  const currency = normalizeCurrency(input.currency);
  const stripe = input.stripe ?? requireStripe();

  const paymentIntent = await stripe.paymentIntents.create({
    amount,
    currency: currency.toLowerCase(),
    customer: input.customerId,
    capture_method: "manual",
    confirm: false,
    allowed_payment_method_types: ["card"],
    description: input.description ?? `Travis ${input.bookingType} hold`,
    metadata: {
      travis_trip_id: input.tripId,
      travis_booking_id: input.bookingId,
      travis_user_id: input.userId,
      travis_provider: input.provider,
      travis_booking_type: input.bookingType,
    },
  });

  if (!paymentIntent.client_secret) {
    throw new Error("Stripe PaymentIntent missing client_secret");
  }

  return {
    paymentIntentId: paymentIntent.id,
    clientSecret: paymentIntent.client_secret,
  };
}

export async function retrievePaymentIntent(
  paymentIntentId: string,
  opts?: { stripe?: Stripe },
): Promise<Stripe.PaymentIntent> {
  const stripe = opts?.stripe ?? requireStripe();
  return stripe.paymentIntents.retrieve(paymentIntentId);
}

export async function capturePaymentIntent(
  paymentIntentId: string,
  opts?: { amountToCapture?: number; stripe?: Stripe },
): Promise<Stripe.PaymentIntent> {
  const stripe = opts?.stripe ?? requireStripe();
  const params: Stripe.PaymentIntentCaptureParams = {};
  if (opts?.amountToCapture != null) {
    params.amount_to_capture = assertPositiveIntegerCents(opts.amountToCapture);
  }
  return stripe.paymentIntents.capture(paymentIntentId, params);
}

/** Cancel an uncaptured PaymentIntent so the traveler is never charged. */
export async function releasePaymentIntent(
  paymentIntentId: string,
  opts?: { stripe?: Stripe },
): Promise<Stripe.PaymentIntent> {
  const stripe = opts?.stripe ?? requireStripe();
  return stripe.paymentIntents.cancel(paymentIntentId);
}

export async function refundPaymentIntent(input: {
  paymentIntentId: string;
  amountCents?: number;
  reason?: Stripe.RefundCreateParams.Reason;
  idempotencyKey?: string;
  stripe?: Stripe;
}): Promise<Stripe.Refund> {
  const stripe = input.stripe ?? requireStripe();
  const params: Stripe.RefundCreateParams = {
    payment_intent: input.paymentIntentId,
  };
  if (input.amountCents != null) {
    params.amount = assertPositiveIntegerCents(input.amountCents);
  }
  if (input.reason) params.reason = input.reason;
  const requestOptions = input.idempotencyKey
    ? { idempotencyKey: input.idempotencyKey }
    : undefined;
  return stripe.refunds.create(params, requestOptions);
}

/** Verify Stripe webhook signature against the raw request body. */
export function constructStripeEvent(
  rawBody: string,
  signatureHeader: string | null,
  opts?: { secret?: string | null; stripe?: Stripe },
): Stripe.Event {
  const secret = opts?.secret ?? getStripeWebhookSecret();
  if (!secret) {
    throw new Error("STRIPE_WEBHOOK_SECRET is not configured");
  }
  if (!signatureHeader) {
    throw new Error("Missing stripe-signature header");
  }
  const stripe = opts?.stripe ?? requireStripe();
  return stripe.webhooks.constructEvent(rawBody, signatureHeader, secret);
}
