/**
 * Browser-safe return-path cookie for OTP / 1-click confirm emails.
 * Kept separate from otp-click.ts so client components never pull in node:crypto.
 */
import { safeNextPath } from "@/lib/auth/safe-next";

export const AUTH_NEXT_COOKIE = "travis_auth_next";
export const AUTH_NEXT_COOKIE_MAX_AGE = 60 * 10;

/** Cookie write string for the short-lived auth return-path hint. */
export function authNextCookieWriteValue(next: string): string {
  const safe = safeNextPath(next);
  return `${AUTH_NEXT_COOKIE}=${encodeURIComponent(safe)}; Path=/; Max-Age=${AUTH_NEXT_COOKIE_MAX_AGE}; SameSite=Lax`;
}

/** Persist return path in the browser before requesting an OTP email. */
export function rememberAuthNext(next: string): void {
  if (typeof document === "undefined") return;
  document.cookie = authNextCookieWriteValue(next);
}
