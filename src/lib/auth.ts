/**
 * Better Auth server config for Travis.
 * Lazy: only constructs when DATABASE_URL + BETTER_AUTH_SECRET are present so
 * preview / CI / demo builds stay healthy without Postgres.
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, magicLink } from "better-auth/plugins";
import { getDb, isDatabaseConfigured, schema } from "@/db";
import { sendAuthEmail } from "@/lib/mail";

export function isAuthConfigured(): boolean {
  return (
    isDatabaseConfigured() && Boolean(process.env.BETTER_AUTH_SECRET?.trim())
  );
}

function createAuth() {
  const db = getDb();
  if (!db) {
    throw new Error("DATABASE_URL is not configured");
  }

  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET is not configured");
  }

  return betterAuth({
    appName: "Travis",
    secret,
    baseURL: process.env.BETTER_AUTH_URL?.trim() || undefined,
    database: drizzleAdapter(db, {
      provider: "pg",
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
    },
    plugins: [
      magicLink({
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
        sendVerificationOTP: async ({ email, otp, type }) => {
          await sendAuthEmail({
            to: email,
            subject: "Your Travis code",
            text: `Your Travis ${type} code is ${otp}.\n\nIt expires in 5 minutes.`,
          });
        },
      }),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let authInstance: Auth | undefined;

/** Returns the Better Auth instance. Throws when env is not configured. */
export function getAuth(): Auth {
  if (authInstance) return authInstance;
  if (!isAuthConfigured()) {
    throw new Error("Auth is not configured (DATABASE_URL / BETTER_AUTH_SECRET)");
  }
  authInstance = createAuth();
  return authInstance;
}

/**
 * Lazy auth accessor used by route handlers.
 * Prefer getAuth() after isAuthConfigured(); this Proxy keeps `import { auth }` working
 * without constructing at module load.
 */
export const auth: Auth = new Proxy({} as Auth, {
  get(_target, prop, receiver) {
    const instance = getAuth();
    const value = Reflect.get(instance as object, prop, receiver);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
