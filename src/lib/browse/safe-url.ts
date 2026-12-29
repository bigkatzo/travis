/**
 * SSRF and scheme guards for outbound page fetches.
 * Blocks private/internal addresses, non-http(s) schemes, and credentials-in-URL.
 */

import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

const MAX_URL_LENGTH = 2048;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.google",
  "kubernetes.default",
  "kubernetes.default.svc",
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "::") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA
  if (normalized.startsWith("fe80")) return true; // link-local
  if (normalized.startsWith("::ffff:")) {
    const v4 = normalized.slice("::ffff:".length);
    if (isIP(v4) === 4) return isPrivateIpv4(v4);
  }
  return false;
}

export function isPrivateOrLocalIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

export type SafeUrlCheck =
  | { ok: true; url: URL }
  | { ok: false; reason: string };

/**
 * Parse and statically validate a candidate fetch URL (no DNS yet).
 */
export function validateBrowseUrl(raw: string): SafeUrlCheck {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return { ok: false, reason: "empty url" };
  if (trimmed.length > MAX_URL_LENGTH) return { ok: false, reason: "url too long" };

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "invalid url" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: `scheme not allowed: ${parsed.protocol}` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "credentials in url blocked" };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return { ok: false, reason: "missing host" };
  if (BLOCKED_HOSTNAMES.has(host)) {
    return { ok: false, reason: `blocked host: ${host}` };
  }
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
    return { ok: false, reason: `blocked host suffix: ${host}` };
  }

  if (isIP(host)) {
    if (isPrivateOrLocalIp(host)) {
      return { ok: false, reason: `private ip blocked: ${host}` };
    }
  }

  return { ok: true, url: parsed };
}

/**
 * Resolve hostname and reject private/link-local answers (SSRF).
 */
export async function assertSafeBrowseUrl(raw: string): Promise<SafeUrlCheck> {
  const staticCheck = validateBrowseUrl(raw);
  if (!staticCheck.ok) return staticCheck;

  const host = staticCheck.url.hostname;
  if (isIP(host)) return staticCheck;

  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (!records.length) {
      return { ok: false, reason: `dns empty for ${host}` };
    }
    for (const row of records) {
      if (isPrivateOrLocalIp(row.address)) {
        return { ok: false, reason: `resolved private ip blocked: ${row.address}` };
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "dns failed";
    return { ok: false, reason: `dns failed: ${message}` };
  }

  return staticCheck;
}
