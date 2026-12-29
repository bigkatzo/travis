/**
 * Meta WhatsApp Cloud API webhook signature helpers.
 * GET: hub.verify_token match. POST: X-Hub-Signature-256 = sha256=<hmac>.
 * Zero long em dashes.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

/** Constant-time hex compare. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  try {
    const left = Buffer.from(a, "hex");
    const right = Buffer.from(b, "hex");
    if (left.length !== right.length || left.length === 0) return false;
    return timingSafeEqual(left, right);
  } catch {
    return false;
  }
}

/**
 * Verify Meta X-Hub-Signature-256 header against the raw POST body.
 * Header form: `sha256=<hex>` (also accepts bare hex).
 */
export function verifyWhatsAppSignature(input: {
  appSecret: string;
  rawBody: string;
  signatureHeader: string | null | undefined;
}): boolean {
  if (!input.appSecret || !input.signatureHeader) return false;
  const raw = input.signatureHeader.trim();
  const hex = raw.toLowerCase().startsWith("sha256=")
    ? raw.slice("sha256=".length).trim()
    : raw;
  if (!/^[0-9a-f]+$/i.test(hex)) return false;

  const expected = createHmac("sha256", input.appSecret)
    .update(input.rawBody, "utf8")
    .digest("hex");

  return timingSafeEqualHex(expected, hex.toLowerCase());
}

/** GET hub.verify_token check for Meta webhook subscription. */
export function verifyWhatsAppHubToken(input: {
  expectedToken: string;
  providedToken: string | null | undefined;
}): boolean {
  if (!input.expectedToken || !input.providedToken) return false;
  const left = Buffer.from(input.expectedToken);
  const right = Buffer.from(input.providedToken);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
