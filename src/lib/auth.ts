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
import { eq } from "drizzle-orm";
import { sendAuthEmail } from "@/lib/mail";
import { GUEST_EMAIL_DOMAIN } from "@/lib/guest-session";

function isGuestOwnerEmail(email: string | null | undefined): boolean {
  return Boolean(email?.toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`));
}

export function isAuthConfigured(): boolean {
  return (
    isDatabaseConfigured() && Boolean(process.env.BETTER_AUTH_SECRET?.trim())
  );
}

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
    databaseHooks: {
      user: {
        create: {
          // Shadow guest owners are created by POST /api/trips only.
          before: async (user) => !isGuestOwnerEmail(user.email),
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [owner] = await db
              .select({ email: schema.user.email })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId))
              .limit(1);
            return !isGuestOwnerEmail(owner?.email);
          },
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      sendResetPassword: async ({ user, url }) => {
        await sendAuthEmail({
          to: user.email,
          subject: "Reset your Travis password",
          text: `Reset your Travis password:\n\n${url}\n\nIf you did not request this, you can ignore this email.`,
        });
      },
    },
    plugins: [
      magicLink({
        storeToken: "hashed",
        sendMagicLink: async ({ email, url }) => {
          await sendAuthEmail({
            to: email,
            subject: "Your Travis sign-in link",
            text: `Sign in to Travis:\n\n${url}\n\nThis link expires soon. If you did not request it, you can ignore this email.`,
          });
        },
      }),
      emailOTP({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 3,
        storeOTP: "hashed",
        sendVerificationOTP: async ({ email, otp }) => {
          await sendAuthEmail({
            to: email,
            subject: "Your Travis code",
            text: `Your Travis verification code is ${otp}.\n\nIt expires in 5 minutes.`,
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
