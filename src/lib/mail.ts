/**
 * Thin Resend wrapper for Travis mail.
 * When RESEND_API_KEY is unset, development logs the message to the console.
 * Production refuses to send and never logs sign-in secrets.
 */
import { Resend } from "resend";
import {
  resolveTravisEmailFrom,
  TRAVIS_EMAIL_REPLY_TO,
  escapeHtml,
} from "@/lib/email";

let resendClient: Resend | null = null;

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return null;
  resendClient ??= new Resend(key);
  return resendClient;
}

export { resolveTravisEmailFrom, TRAVIS_EMAIL_REPLY_TO };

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

  const from = resolveTravisEmailFrom();

  const result = await client.emails.send({
    from,
    replyTo: TRAVIS_EMAIL_REPLY_TO,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html:
      input.html ??
      `<p>${escapeHtml(input.text).replace(/\n/g, "<br/>")}</p>`,
  });

  if (result.error) {
    throw new Error(result.error.message || "Failed to send email via Resend");
  }
}

/** Send any Travis transactional email with branded from/reply-to. */
export async function sendTravisEmail(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  await sendAuthEmail(input);
}
