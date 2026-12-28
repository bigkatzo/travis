/**
 * Thin Resend wrapper for auth mail.
 * When RESEND_API_KEY is unset, development logs the message to the console.
 * Production refuses to send and never logs sign-in secrets.
 */
import { Resend } from "resend";

let resendClient: Resend | null = null;

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return null;
  resendClient ??= new Resend(key);
  return resendClient;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendAuthEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<void> {
  const client = getResend();
  if (!client) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("RESEND_API_KEY is required to send auth email in production");
    }
    console.info("[travis/mail] RESEND_API_KEY unset; dev fallback", {
      to: input.to,
      subject: input.subject,
      text: input.text,
    });
    return;
  }

  const from =
    process.env.RESEND_FROM_EMAIL?.trim() || "Travis <onboarding@travis.run>";

  const result = await client.emails.send({
    from,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html ?? `<p>${escapeHtml(input.text).replace(/\n/g, "<br/>")}</p>`,
  });

  if (result.error) {
    throw new Error(result.error.message || "Failed to send email via Resend");
  }
}
