/**
 * Signed 1-click OTP confirm links for Travis sign-in emails.
 * HMAC payload carries email + otp + next so the same OTP can be redeemed
 * via a button tap or by typing the 6-digit code.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { SITE_URL } from "@/lib/seo";
import { safeNextPath, SAFE_NEXT_DEFAULT } from "@/lib/auth/safe-next";

export { AUTH_NEXT_COOKIE } from "@/lib/auth/auth-next-cookie";
export const OTP_CLICK_PATH = "/api/auth/otp-click";

const DEV_FALLBACK_SECRET = "travis-dev-otp-click-v1";
const TOKEN_VERSION = 1 as const;

export type OtpClickPayload = {
  v: typeof TOKEN_VERSION;
  email: string;
  otp: string;
  next: string;
  /** Unix seconds */
  exp: number;
  /** Intake draft captured with this sign-in code, if any. */
  draftId?: string;
};

function getSigningKey(): Buffer | null {
  const secret =
    process.env.BETTER_AUTH_SECRET?.trim() ||
    (process.env.NODE_ENV !== "production" ? DEV_FALLBACK_SECRET : "");
  if (!secret) return null;
  return createHmac("sha256", secret).update("travis:otp-click:v1").digest();
}

function requireSigningKey(): Buffer {
  const key = getSigningKey();
  if (!key) {
    throw new Error("BETTER_AUTH_SECRET is required to sign OTP click tokens");
  }
  return key;
}

function sign(payloadPart: string, key: Buffer): Buffer {
  return createHmac("sha256", key).update(payloadPart).digest();
}

function encodeSigned(body: object, key: Buffer): string {
  const payloadPart = Buffer.from(JSON.stringify(body), "utf8").toString(
    "base64url",
  );
  return `${payloadPart}.${sign(payloadPart, key).toString("base64url")}`;
}

function decodeSigned(raw: string, key: Buffer): unknown | null {
  if (!raw || raw.length > 4096) return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [payloadPart, sigPart] = parts;
  if (!payloadPart || !sigPart) return null;

  const expected = sign(payloadPart, key);
  const actual = Buffer.from(sigPart, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  try {
    return JSON.parse(
      Buffer.from(payloadPart, "base64url").toString("utf8"),
    ) as unknown;
  } catch {
    return null;
  }
}

function isOtpClickPayload(value: unknown): value is OtpClickPayload {
  if (!value || typeof value !== "object") return false;
  const body = value as Partial<OtpClickPayload>;
  if (body.v !== TOKEN_VERSION) return false;
  if (typeof body.email !== "string" || !body.email.includes("@")) return false;
  if (typeof body.otp !== "string" || !/^\d{6}$/.test(body.otp)) return false;
  if (typeof body.next !== "string") return false;
  if (typeof body.exp !== "number" || !Number.isFinite(body.exp)) return false;
  if (
    body.draftId !== undefined &&
    (typeof body.draftId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.draftId))
  ) {
    return false;
  }
  return true;
}

/** Resolve the public origin used in email links. */
export function resolveAuthOrigin(fallback?: string | null): string {
  const fromEnv = process.env.BETTER_AUTH_URL?.trim();
  const raw = (fromEnv || fallback || SITE_URL).replace(/\/$/, "");
  try {
    return new URL(raw).origin;
  } catch {
    return SITE_URL;
  }
}

export function signOtpClickToken(input: {
  email: string;
  otp: string;
  next?: string | null;
  expiresInSeconds?: number;
  nowSeconds?: number;
  draftId?: string | null;
}): string {
  const key = requireSigningKey();
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = Math.max(30, Math.round(input.expiresInSeconds ?? 300));
  const body: OtpClickPayload = {
    v: TOKEN_VERSION,
    email: input.email.trim().toLowerCase(),
    otp: input.otp.trim(),
    next: safeNextPath(input.next),
    exp: now + ttl,
    ...(input.draftId && /^[0-9a-f-]{36}$/i.test(input.draftId)
      ? { draftId: input.draftId }
      : {}),
  };
  return encodeSigned(body, key);
}

export type OtpClickVerifyResult =
  | { ok: true; payload: OtpClickPayload }
  | { ok: false; reason: "missing" | "invalid" | "expired" };

export function verifyOtpClickToken(
  raw: string | null | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
): OtpClickVerifyResult {
  if (!raw?.trim()) return { ok: false, reason: "missing" };
  const key = getSigningKey();
  if (!key) return { ok: false, reason: "invalid" };
  const decoded = decodeSigned(raw.trim(), key);
  if (!isOtpClickPayload(decoded)) return { ok: false, reason: "invalid" };
  if (decoded.exp < nowSeconds) return { ok: false, reason: "expired" };
  return {
    ok: true,
    payload: {
      ...decoded,
      next: safeNextPath(decoded.next),
      email: decoded.email.trim().toLowerCase(),
      otp: decoded.otp.trim(),
    },
  };
}

/** Absolute 1-click confirm URL embedded in the OTP email. */
export function buildOtpClickUrl(input: {
  email: string;
  otp: string;
  next?: string | null;
  expiresInSeconds?: number;
  origin?: string | null;
  draftId?: string | null;
}): string {
  const token = signOtpClickToken(input);
  const origin = resolveAuthOrigin(input.origin);
  const url = new URL(OTP_CLICK_PATH, `${origin}/`);
  url.searchParams.set("t", token);
  return url.toString();
}

/** Auth page redirect for expired / invalid 1-click links. */
export function otpClickErrorRedirect(input: {
  origin: string;
  next?: string | null;
  reason: "missing" | "invalid" | "expired" | "verify_failed";
}): string {
  const next = safeNextPath(input.next, SAFE_NEXT_DEFAULT);
  const url = new URL("/app/auth", `${input.origin.replace(/\/$/, "")}/`);
  url.searchParams.set("next", next);
  url.searchParams.set("error", "otp_link");
  url.searchParams.set("reason", input.reason);
  return url.toString();
}
