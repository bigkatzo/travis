/**
 * Travis email brand tokens + shared helpers.
 * Matches homepage canvas / Deep Forest / Travis green language.
 */

export const EMAIL_BRAND = {
  canvas: "#F6F5EF",
  card: "#FFFFFF",
  cardBorder: "#E6E4DC",
  ink: "#073B30",
  muted: "#4A635C",
  accent: "#19C76B",
  mint: "#EEF7F1",
  ctaText: "#073B30",
  radiusPx: 20,
} as const;

export const TRAVIS_EMAIL_REPLY_TO = "hello@travis.run";

export const DEFAULT_TRAVIS_EMAIL_FROM = "Travis <hello@travis.run>";

/** Absolute mark used in email headers (PNG for client compatibility). */
export const TRAVIS_EMAIL_MARK_URL = "https://travis.run/icon-192.png";

export const TRAVIS_SITE_URL = "https://travis.run";

export type TravisEmailContent = {
  subject: string;
  html: string;
  text: string;
};

/** Escape user-provided values before interpolating into HTML. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Default from address for every Travis email.
 * Prefer TRAVIS_EMAIL_FROM, then RESEND_FROM_EMAIL, then hello@travis.run.
 */
export function resolveTravisEmailFrom(
  env: Record<string, string | undefined> = process.env,
): string {
  return (
    env.TRAVIS_EMAIL_FROM?.trim() ||
    env.RESEND_FROM_EMAIL?.trim() ||
    DEFAULT_TRAVIS_EMAIL_FROM
  );
}

/** Soft greeting when a recipient name is available. */
export function greetingFor(recipientName?: string): string {
  const name = recipientName?.trim();
  if (!name) return "Hey there";
  return `Hey ${name}`;
}
