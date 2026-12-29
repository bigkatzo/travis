/**
 * Better Auth server config for Travis.
 * Lazy: only constructs when DATABASE_URL + BETTER_AUTH_SECRET are present so
 * preview / CI / demo builds stay healthy without Postgres.
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, magicLink } from "better-auth/plugins";
import { getDb, isDatabaseConfigured, schema, type TravisDb } from "@/db";
import {
  renderMagicLinkEmail,
  renderOtpSignInEmail,
  renderPasswordResetEmail,
} from "@/lib/email";
import { sendAuthEmail } from "@/lib/mail";
import { AUTH_NEXT_COOKIE } from "@/lib/auth/auth-next-cookie";
import {
  buildOtpClickUrl,
  resolveAuthOrigin,
} from "@/lib/auth/otp-click";
import { safeNextPath } from "@/lib/auth/safe-next";

export function isAuthConfigured(): boolean {
  return (
    isDatabaseConfigured() && Boolean(process.env.BETTER_AUTH_SECRET?.trim())
  );
}

const OTP_EXPIRES_SECONDS = 300;
const OTP_EXPIRES_MINUTES = OTP_EXPIRES_SECONDS / 60;

function createAuth(db: TravisDb, secret: string) {
  return betterAuth({
    appName: "Travis",
    secret,
    baseURL: process.env.BETTER_AUTH_URL?.trim() || undefined,
    database: drizzleAdapter(db, {
      provider: "pg",
      transaction: true,
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      sendResetPassword: async ({ user, url }) => {
        const email = renderPasswordResetEmail({
          url,
          recipientName: user.name || undefined,
        });
        await sendAuthEmail({
          to: user.email,
          subject: email.subject,
          text: email.text,
          html: email.html,
        });
      },
    },
    plugins: [
      magicLink({
        storeToken: "hashed",
        sendMagicLink: async ({ email, url }) => {
          const content = renderMagicLinkEmail({ url });
          await sendAuthEmail({
            to: email,
            subject: content.subject,
            text: content.text,
            html: content.html,
          });
        },
      }),
      emailOTP({
        otpLength: 6,
        expiresIn: OTP_EXPIRES_SECONDS,
        allowedAttempts: 3,
        storeOTP: "hashed",
        sendVerificationOTP: async ({ email, otp, type }, ctx) => {
          // Bind a pending intake draft (captured with this send) to this exact code.
          let draftId: string | null = null;
          if (type === "sign-in") {
            try {
              const { bindPendingDraftToOtp } = await import(
                "@/lib/create-trip/intake-draft-store"
              );
              draftId = await bindPendingDraftToOtp(email, otp);
            } catch {
              draftId = null;
            }
          }
          const next =
            type === "sign-in"
              ? safeNextPath(ctx?.getCookie?.(AUTH_NEXT_COOKIE) ?? null)
              : undefined;
          const confirmUrl =
            type === "sign-in"
              ? buildOtpClickUrl({
                  email,
                  otp,
                  next,
                  expiresInSeconds: OTP_EXPIRES_SECONDS,
                  draftId,
                  origin: resolveAuthOrigin(
                    typeof ctx?.context?.baseURL === "string"
                      ? ctx.context.baseURL
                      : null,
                  ),
                })
              : undefined;
          const content = renderOtpSignInEmail({
            code: otp,
            expiresMinutes: OTP_EXPIRES_MINUTES,
            confirmUrl,
          });
          await sendAuthEmail({
            to: email,
            subject: content.subject,
            text: content.text,
            html: content.html,
          });
        },
      }),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let cached: { db: TravisDb; auth: Auth } | undefined;

/** Returns the Better Auth instance. Throws when env is not configured. */
export function getAuth(): Auth {
  const db = getDb();
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!db || !secret) {
    throw new Error("Auth is not configured (DATABASE_URL / BETTER_AUTH_SECRET)");
  }
  if (cached?.db !== db) {
    cached = { db, auth: createAuth(db, secret) };
  }
  return cached.auth;
}

/**
 * Lazy auth accessor. Prefer getAuth() after isAuthConfigured(); this Proxy
 * keeps `import { auth }` working without constructing at module load.
 */
export const auth: Auth = new Proxy({} as Auth, {
  get(_target, prop) {
    if (prop === "then") return undefined;
    const instance = getAuth();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
  has(_target, prop) {
    return Reflect.has(getAuth(), prop);
  },
});
