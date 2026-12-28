/**
 * Strict relative-path validator for auth `next` redirects.
 * Blocks open redirects (protocol-relative, absolute URLs, backslashes).
 */

const DEFAULT_NEXT = "/app";
const PROTOCOL_RE = /[a-z][a-z0-9+.-]*:\/\//i;
const SCHEME_RE = /^\/?[a-z][a-z0-9+.-]*:/i;
// Browsers strip tabs and newlines from URLs, so "/\t/evil" becomes "//evil".
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

function isUnsafe(value: string): boolean {
  if (!value.startsWith("/") || value.startsWith("//")) return true;
  if (value.includes("\\") || CONTROL_RE.test(value)) return true;
  if (PROTOCOL_RE.test(value) || SCHEME_RE.test(value)) return true;
  return /(^|[/?&=#])(javascript|data|vbscript):/i.test(value);
}

/**
 * Returns a safe in-app path. Must start with `/`, must not start with `//`,
 * and must not contain a protocol or backslash. Otherwise returns `/app`.
 */
export function safeNextPath(raw: string | null | undefined, fallback = DEFAULT_NEXT): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (!value || value.length > 2048 || isUnsafe(value)) return fallback;

  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }
  if (isUnsafe(decoded)) return fallback;

  try {
    const base = "https://travis.invalid";
    if (new URL(value, base).origin !== base) return fallback;
  } catch {
    return fallback;
  }
  return value;
}

export { DEFAULT_NEXT as SAFE_NEXT_DEFAULT };
