/**
 * Trip share-code helpers for /plan (mirrors src/lib/share-code.ts join parsing).
 * Keep in sync when changing parseTripJoinInput / canonicalizeShareCode.
 */

export const MADRID_SHARE_CODE = "mad-9k4x7p2q";
export const MADRID_LEGACY_ALIASES = ["madr27"];
export const SAFE_JOIN_QUERY_KEYS = ["tab"];

function mapAmbiguousChar(ch) {
  if (ch === "0") return "2";
  if (ch === "o") return "q";
  if (ch === "1" || ch === "i" || ch === "l") return "j";
  return ch;
}

export function shareCodeMatchKey(raw) {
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

function isLegacyMadridKey(key) {
  return MADRID_LEGACY_ALIASES.includes(key);
}

export function canonicalizeShareCode(raw) {
  const key = shareCodeMatchKey(raw);
  if (!key) return "";
  if (isLegacyMadridKey(key) || key === shareCodeMatchKey(MADRID_SHARE_CODE)) {
    return MADRID_SHARE_CODE;
  }

  const dashed = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  const dashedMatch = dashed.match(
    /^([a-z]{3})-([23456789abcdefghjkmnpqrstuvwxyz]{8})$/,
  );
  if (dashedMatch) return `${dashedMatch[1]}-${dashedMatch[2]}`;

  const compact = dashed.replace(/[^a-z0-9]/g, "");
  if (
    compact.length === 11 &&
    /^[a-z]{3}[23456789abcdefghjkmnpqrstuvwxyz]{8}$/.test(compact)
  ) {
    return `${compact.slice(0, 3)}-${compact.slice(3)}`;
  }
  if (key.length === 10) return key;
  return key;
}

function pickSafeJoinQuery(search) {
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

function tripJoinResult(code, query = "") {
  if (!code) return null;
  return { code, href: `/t/${code}${query}` };
}

/**
 * Accept a bare code, legacy code, or Travis `/t/` / `/join/` URL.
 * Returns `{ code, href }` or null. Preserves safe query params like `tab`.
 */
export function parseTripJoinInput(input) {
  const raw = String(input || "").trim();
  if (!raw) return null;

  const pathMatch = raw.match(
    /(?:https?:\/\/[^\s/]+)?\/(?:t|join)\/([A-Za-z0-9_-]+)(?:\/(?:explore|plan|tab|votes))?\/?(?:(\?[^\s#]*)|(#[^\s]*))?/i,
  );
  if (pathMatch?.[1]) {
    const code = canonicalizeShareCode(pathMatch[1]);
    if (!code) return null;
    return tripJoinResult(code, pickSafeJoinQuery(pathMatch[2] || ""));
  }

  const barePath = raw.match(/^(?:t|join)\/([A-Za-z0-9_-]+)\/?(?:(\?[^\s#]*))?$/i);
  if (barePath?.[1]) {
    const code = canonicalizeShareCode(barePath[1]);
    if (!code) return null;
    return tripJoinResult(code, pickSafeJoinQuery(barePath[2] || ""));
  }

  try {
    if (/^https?:\/\//i.test(raw)) {
      const url = new URL(raw.split(/\s+/)[0] || raw);
      const m = url.pathname.match(/^\/(?:t|join)\/([A-Za-z0-9_-]+)\/?$/i);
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

export function parseShareCodeInput(input) {
  return parseTripJoinInput(input)?.code ?? null;
}
