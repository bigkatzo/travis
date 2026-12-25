/**
 * Short, URL-safe, case-insensitive invite codes for trips.
 * Alphabet omits ambiguous 0/O/1/I so codes stay readable when spoken or typed.
 */

import { SITE_URL } from "./seo";

/** Crockford-ish set without 0, O, 1, I. */
export const SHARE_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export const MADRID_SHARE_CODE = "MADR27";

function randomChars(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += SHARE_CODE_ALPHABET[Math.floor(Math.random() * SHARE_CODE_ALPHABET.length)]!;
  }
  return out;
}

/**
 * Normalize for lookup / storage: uppercase, strip junk,
 * map ambiguous typed glyphs (O→Q-style avoidance via drop-to-safe).
 */
export function normalizeShareCode(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/O/g, "Q")
    .replace(/[IL]/g, "J")
    .replace(/0/g, "2")
    .replace(/1/g, "3")
    .replace(/[^A-Z0-9-]/g, "");
}

/**
 * Build a short readable prefix from a destination or trip name
 * (e.g. "Madrid, Spain" → "MADR", "Lisbon" → "LISB").
 */
export function slugPrefixFromLabel(label: string, maxLen = 4): string {
  const letters = String(label || "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  let cleaned = "";
  for (const ch of letters) {
    if (ch === "O") cleaned += "Q";
    else if (ch === "I" || ch === "L") cleaned += "J";
    else cleaned += ch;
  }
  if (cleaned.length >= maxLen) return cleaned.slice(0, maxLen);
  return (cleaned + randomChars(maxLen)).slice(0, maxLen);
}

export type GenerateShareCodeOptions = {
  /** Prefer a readable prefix from destination / name. */
  label?: string;
  /** Force a specific code (e.g. Madrid demo). */
  prefer?: string;
  /** Codes already taken (case-insensitive). */
  existing?: Iterable<string>;
  /** Random suffix length when using a slug prefix. */
  suffixLen?: number;
};

/**
 * Generate a unique share code. Prefers `prefer` when free,
 * else `PREFIX-XXXX` / compact random (6–8 chars).
 */
export function generateShareCode(opts: GenerateShareCodeOptions = {}): string {
  const taken = new Set(
    [...(opts.existing ?? [])].map((c) => normalizeShareCode(c)).filter(Boolean),
  );

  const tryCode = (candidate: string): string | null => {
    const code = normalizeShareCode(candidate);
    if (!code || code.length < 4 || code.length > 16) return null;
    if (taken.has(code)) return null;
    return code;
  };

  if (opts.prefer) {
    const preferred = tryCode(opts.prefer);
    if (preferred) return preferred;
  }

  const prefix = opts.label ? slugPrefixFromLabel(opts.label) : "";
  const suffixLen = opts.suffixLen ?? 4;

  for (let attempt = 0; attempt < 48; attempt++) {
    const candidate = prefix
      ? `${prefix}-${randomChars(suffixLen)}`
      : randomChars(attempt < 24 ? 6 : 8);
    const ok = tryCode(candidate);
    if (ok) return ok;
  }

  return normalizeShareCode(`T${randomChars(7)}`);
}

/** Canonical short share URL: https://travis.run/t/<code> */
export function shareUrlForCode(code: string, origin?: string): string {
  const normalized = normalizeShareCode(code);
  const base = (origin || SITE_URL).replace(/\/$/, "");
  return `${base}/t/${normalized}`;
}

/**
 * Accept a raw code (`MADR27`) or a full/partial Travis URL
 * (`https://travis.run/t/MADR27`, `/t/madr27`, `/join/…`).
 */
export function parseShareCodeInput(input: string): string | null {
  const raw = String(input || "").trim();
  if (!raw) return null;

  const fromPath = raw.match(/(?:travis\.run)?\/(?:t|join)\/([A-Za-z0-9-]+)/i);
  if (fromPath?.[1]) {
    const code = normalizeShareCode(fromPath[1]);
    return code || null;
  }

  try {
    if (/^https?:\/\//i.test(raw)) {
      const url = new URL(raw);
      const m = url.pathname.match(/^\/(?:t|join)\/([A-Za-z0-9-]+)/i);
      if (m?.[1]) return normalizeShareCode(m[1]) || null;
      const invite = url.searchParams.get("invite");
      if (invite && /madrid/i.test(invite)) return MADRID_SHARE_CODE;
    }
  } catch {
    /* not a URL */
  }

  const code = normalizeShareCode(raw.replace(/^#/, ""));
  if (code.length >= 4 && code.length <= 16) return code;
  return null;
}

export function isValidShareCodeFormat(code: string): boolean {
  const n = normalizeShareCode(code);
  return n.length >= 4 && n.length <= 16 && /^[A-Z0-9-]+$/.test(n);
}
