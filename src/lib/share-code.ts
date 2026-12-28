/**
 * Mass-ready trip share codes: cryptographically random, destination-prefixed hashes.
 *
 * Format: `<3-letter-prefix>-<8-char-hash>` (e.g. `mad-9k4x7p2q`)
 * or a 10-char pure hash when no destination is set yet.
 *
 * Alphabet is Crockford/base32 without ambiguous 0/O/1/I/L.
 * Canonical form is lowercase (URLs); pills may display uppercase.
 * Matching strips hyphens, spaces, and case.
 */

import { SITE_URL } from "./seo";

/** Unambiguous 32-char alphabet (lowercase canonical) for the random hash. */
export const SHARE_CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

/**
 * Destination prefix may keep i/l/o so city names stay readable
 * (Tulum → tul, not tuj). Hash chars still use SHARE_CODE_ALPHABET.
 */
export const SHARE_CODE_PREFIX_ALPHABET = "abcdefghijklmnopqrstuvwxyz";

/** Canonical Madrid demo code (stable hashed form). */
export const MADRID_SHARE_CODE = "mad-9k4x7p2q";

/**
 * Legacy city+year demo code. Accepted for join/lookup only; never shown in UI.
 * Thousands of Madrid 2027 groups make `MADR27` collide and guessable.
 */
export const MADRID_LEGACY_ALIASES = ["madr27"] as const;

const PREFIX_LEN = 3;
const HASH_LEN = 8;
/** Legacy pure-hash length (no longer minted; still accepted for lookup). */
const PURE_HASH_LEN = 10;
/** Fallback prefix when destination/title yields no letters (`trp-xxxxxxxx`). */
export const DEFAULT_SHARE_CODE_PREFIX = "trp";

function getCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c?.getRandomValues) {
    throw new Error("crypto.getRandomValues is required for trip share codes");
  }
  return c;
}

/** Cryptographically random chars from the unambiguous alphabet. */
export function cryptoRandomChars(length: number): string {
  const bytes = new Uint8Array(length);
  getCrypto().getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += SHARE_CODE_ALPHABET[bytes[i]! % SHARE_CODE_ALPHABET.length]!;
  }
  return out;
}

/** Map ambiguous typed glyphs into the safe alphabet (lowercase). */
function mapAmbiguousChar(ch: string): string {
  if (ch === "0") return "2";
  if (ch === "o") return "q";
  if (ch === "1" || ch === "i" || ch === "l") return "j";
  return ch;
}

/**
 * Compact match key: lowercase, no hyphens/spaces, ambiguous glyphs mapped.
 * `mad-9k4x7p2q`, `MAD 9K4X7P2Q`, and `mad9k4x7p2q` all share one key.
 */
export function shareCodeMatchKey(raw: string): string {
  const lower = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  let out = "";
  for (const ch of lower) {
    if (!/[a-z0-9]/.test(ch)) continue;
    out += mapAmbiguousChar(ch);
  }
  return out;
}

function isLegacyMadridKey(key: string): boolean {
  return (MADRID_LEGACY_ALIASES as readonly string[]).includes(key);
}

/**
 * Canonical URL form (lowercase, hyphenated when prefix+hash).
 * Resolves legacy `MADR27` → `mad-9k4x7p2q`.
 */
export function canonicalizeShareCode(raw: string): string {
  const key = shareCodeMatchKey(raw);
  if (!key) return "";
  if (isLegacyMadridKey(key) || key === shareCodeMatchKey(MADRID_SHARE_CODE)) {
    return MADRID_SHARE_CODE;
  }

  // Already hyphenated prefix-hash (prefix may include i/l/o for city names).
  const dashed = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  const dashedMatch = dashed.match(
    /^([a-z]{3})-([23456789abcdefghjkmnpqrstuvwxyz]{8})$/,
  );
  if (dashedMatch) return `${dashedMatch[1]}-${dashedMatch[2]}`;

  // Compact 3+8 → insert hyphen (preserve destination letters i/l/o).
  const compact = dashed.replace(/[^a-z0-9]/g, "");
  if (
    compact.length === PREFIX_LEN + HASH_LEN &&
    /^[a-z]{3}[23456789abcdefghjkmnpqrstuvwxyz]{8}$/.test(compact)
  ) {
    return `${compact.slice(0, PREFIX_LEN)}-${compact.slice(PREFIX_LEN)}`;
  }

  // Pure random hash (no destination yet)
  if (key.length === PURE_HASH_LEN) return key;

  // Fallback: keep compact lowercase key
  return key;
}

/** Uppercase display for copyable pills (`MAD-9K4X7P2Q`). */
export function displayShareCode(raw: string): string {
  return canonicalizeShareCode(raw).toUpperCase();
}

/** @deprecated Prefer canonicalizeShareCode; kept as alias for route helpers. */
export function normalizeShareCode(raw: string): string {
  return canonicalizeShareCode(raw);
}

/**
 * 3-letter destination prefix from a label (Madrid → mad, Tulum → tul).
 * Keeps real city letters including i/l/o (do not remap l→j).
 */
export function destinationPrefix(label: string): string {
  const letters = String(label || "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  let prefix = "";
  for (const ch of letters) {
    if (SHARE_CODE_PREFIX_ALPHABET.includes(ch)) prefix += ch;
    if (prefix.length >= PREFIX_LEN) break;
  }
  if (prefix.length >= PREFIX_LEN) return prefix.slice(0, PREFIX_LEN);
  return (prefix + cryptoRandomChars(PREFIX_LEN)).slice(0, PREFIX_LEN);
}

/** @deprecated Use destinationPrefix. */
export function slugPrefixFromLabel(label: string, maxLen = PREFIX_LEN): string {
  const p = destinationPrefix(label);
  if (maxLen === PREFIX_LEN) return p;
  return (p + cryptoRandomChars(maxLen)).slice(0, maxLen);
}

export type GenerateShareCodeOptions = {
  /** Destination or trip name → 3-letter prefix. */
  label?: string;
  /** Force a specific code (e.g. Madrid demo canonical). */
  prefer?: string;
  /** Codes already taken (compared via match key). */
  existing?: Iterable<string>;
};

function takenKeys(existing?: Iterable<string>): Set<string> {
  return new Set(
    [...(existing ?? [])]
      .map((c) => shareCodeMatchKey(c))
      .filter(Boolean),
  );
}

/**
 * Generate a unique mass-ready share code via crypto.getRandomValues.
 * With a label: `mad-9k4x7p2q`. Without: `trp-<8-char>`.
 */
export function generateShareCode(opts: GenerateShareCodeOptions = {}): string {
  const taken = takenKeys(opts.existing);

  const tryCode = (candidate: string): string | null => {
    const code = canonicalizeShareCode(candidate);
    if (!code) return null;
    const key = shareCodeMatchKey(code);
    if (!key || taken.has(key)) return null;
    return code;
  };

  if (opts.prefer) {
    const preferred = tryCode(opts.prefer);
    if (preferred) return preferred;
  }

  const prefix = opts.label?.trim()
    ? destinationPrefix(opts.label)
    : DEFAULT_SHARE_CODE_PREFIX;

  for (let attempt = 0; attempt < 64; attempt++) {
    const candidate = `${prefix}-${cryptoRandomChars(HASH_LEN)}`;
    const ok = tryCode(candidate);
    if (ok) return ok;
  }

  // Extremely unlikely fallback
  return canonicalizeShareCode(
    `${prefix || DEFAULT_SHARE_CODE_PREFIX}-${cryptoRandomChars(HASH_LEN)}`,
  );
}

export function isCanonicalHashFormat(code: string): boolean {
  const c = canonicalizeShareCode(code);
  return (
    /^[a-z]{3}-[23456789abcdefghjkmnpqrstuvwxyz]{8}$/.test(c) ||
    /^[23456789abcdefghjkmnpqrstuvwxyz]{10}$/.test(c)
  );
}

/** Canonical short share URL: https://travis.run/t/<code> */
export function shareUrlForCode(code: string, origin?: string): string {
  const normalized = canonicalizeShareCode(code);
  const base = (origin || SITE_URL).replace(/\/$/, "");
  return `${base}/t/${normalized}`;
}

/** Query keys safe to forward when joining via a pasted `/t/` link. */
export const SAFE_JOIN_QUERY_KEYS = ["tab"] as const;

export type TripJoinParse = {
  /** Canonical lowercase share code. */
  code: string;
  /** App path including safe query string, e.g. `/t/mad-9k4x7p2q?tab=votes`. */
  href: string;
};

function pickSafeJoinQuery(search: string): string {
  const raw = String(search || "").trim();
  if (!raw) return "";
  try {
    const params = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
    const out = new URLSearchParams();
    for (const key of SAFE_JOIN_QUERY_KEYS) {
      const v = params.get(key);
      if (v) out.set(key, v);
    }
    const s = out.toString();
    return s ? `?${s}` : "";
  } catch {
    return "";
  }
}

function tripJoinResult(code: string, query = ""): TripJoinParse | null {
  if (!code) return null;
  return { code, href: `/t/${code}${query}` };
}

/**
 * Accept a bare code, legacy code, or Travis `/t/` / `/join/` URL (with or without
 * protocol, host, trailing slash, query, or surrounding chat text).
 * Returns canonical code + href; preserves safe query params like `tab`.
 * Legacy `MADR27` resolves to `mad-9k4x7p2q`.
 */
export function parseTripJoinInput(input: string): TripJoinParse | null {
  const raw = String(input || "").trim();
  if (!raw) return null;

  // `/t/<code>` or `/join/<code>` anywhere in pasted text (host optional).
  // Examples: travis.run/t/mad-9k4x7p2q, https://localhost:3000/t/mad-9k4x7p2q?tab=votes
  const pathMatch = raw.match(
    /(?:https?:\/\/[^\s/]+)?\/(?:t|join)\/([A-Za-z0-9_-]+)(?:\/(?:explore|plan|tab|votes))?\/?(?:(\?[^\s#]*)|(#[^\s]*))?/i,
  );
  if (pathMatch?.[1]) {
    const code = canonicalizeShareCode(pathMatch[1]);
    if (!code) return null;
    return tripJoinResult(code, pickSafeJoinQuery(pathMatch[2] || ""));
  }

  // Host without leading scheme slash edge case: `travis.run/t/code` already matched above.
  // Bare `t/code` (rare paste truncation).
  const barePath = raw.match(/^(?:t|join)\/([A-Za-z0-9_-]+)\/?(?:(\?[^\s#]*))?$/i);
  if (barePath?.[1]) {
    const code = canonicalizeShareCode(barePath[1]);
    if (!code) return null;
    return tripJoinResult(code, pickSafeJoinQuery(barePath[2] || ""));
  }

  try {
    const candidate = /^https?:\/\//i.test(raw)
      ? raw
      : raw.includes("://")
        ? raw
        : "";
    if (candidate) {
      const url = new URL(candidate.split(/\s+/)[0] || candidate);
      const m = url.pathname.match(
        /^\/(?:t|join)\/([A-Za-z0-9_-]+)(?:\/(?:explore|plan|tab|votes))?\/?$/i,
      );
      if (m?.[1]) {
        const code = canonicalizeShareCode(m[1]);
        if (!code) return null;
        return tripJoinResult(code, pickSafeJoinQuery(url.search));
      }
      const invite = url.searchParams.get("invite");
      if (invite && /madrid/i.test(invite)) {
        return tripJoinResult(MADRID_SHARE_CODE, pickSafeJoinQuery(url.search));
      }
    }
  } catch {
    /* not a URL */
  }

  // Strip wrapping quotes / punctuation from chat pastes of a bare code.
  const stripped = raw
    .replace(/^['"`([{<]+/, "")
    .replace(/['"`)\]}>.,;:!?]+$/, "")
    .replace(/^#/, "")
    .trim();
  const code = canonicalizeShareCode(stripped);
  if (!code) return null;
  const key = shareCodeMatchKey(code);
  if (key.length >= 6 && key.length <= 20) return tripJoinResult(code);
  return null;
}

/**
 * Accept a raw code or Travis URL; returns canonical lowercase code.
 * Legacy `MADR27` resolves to `mad-9k4x7p2q`.
 */
export function parseShareCodeInput(input: string): string | null {
  return parseTripJoinInput(input)?.code ?? null;
}

export function isValidShareCodeFormat(code: string): boolean {
  const n = canonicalizeShareCode(code);
  if (!n) return false;
  if (isLegacyMadridKey(shareCodeMatchKey(n))) return true;
  return isCanonicalHashFormat(n);
}

export function codesMatch(a: string, b: string): boolean {
  const ka = shareCodeMatchKey(a);
  const kb = shareCodeMatchKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  // Legacy Madrid alias ↔ canonical
  if (
    (isLegacyMadridKey(ka) || ka === shareCodeMatchKey(MADRID_SHARE_CODE)) &&
    (isLegacyMadridKey(kb) || kb === shareCodeMatchKey(MADRID_SHARE_CODE))
  ) {
    return true;
  }
  return false;
}
