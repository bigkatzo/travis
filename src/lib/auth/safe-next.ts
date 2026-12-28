/**
 * Strict relative-path validator for auth `next` redirects.
 * Blocks open redirects (protocol-relative, absolute URLs, backslashes).
 */

const DEFAULT_NEXT = "/app";

/**
 * Returns a safe in-app path. Must start with `/`, must not start with `//`,
 * and must not contain a protocol or backslash. Otherwise returns `/app`.
 */
export function safeNextPath(raw: string | null | undefined, fallback = DEFAULT_NEXT): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (!value) return fallback;
  if (!value.startsWith("/")) return fallback;
  if (value.startsWith("//")) return fallback;
  if (value.includes("\\")) return fallback;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return fallback;
  // Reject embedded absolute URLs after the leading slash (e.g. /https://evil).
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) return fallback;
  return value;
}

export { DEFAULT_NEXT as SAFE_NEXT_DEFAULT };
