import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  createWalletSetupIntent,
  isStripeConfigured,
} from "@/lib/payments/stripe";
import {
  paymentsError,
  paymentsOk,
  paymentsUnauthorized,
  paymentsUnavailable,
} from "@/lib/payments/responses";

/**
 * POST /api/payments/setup-intent
 * Creates or reuses a Stripe Customer and returns a SetupIntent clientSecret
 * for saving a card in Travis Wallet.
 */
export async function POST(request: NextRequest) {
  await connection();

  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return paymentsUnavailable("Database auth is not configured");
  }
  if (!isStripeConfigured()) {
    return paymentsUnavailable("Stripe is not configured");
  }

  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session?.user?.id) return paymentsUnauthorized();

    const result = await createWalletSetupIntent({
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
    });

    return paymentsOk({
      customerId: result.customerId,
      setupIntentId: result.setupIntentId,
      clientSecret: result.clientSecret,
    });
  } catch (error) {
    return paymentsError(error, "Failed to create SetupIntent");
  }
}
