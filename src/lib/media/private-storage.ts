/**
 * Supabase Storage helper for the PRIVATE `travis-private` bucket.
 * Used for traveler photos: originals and illustrated avatars are written with
 * SUPABASE_SERVICE_ROLE_KEY and only ever read back server-side. No public or
 * signed URL is ever produced here, so objects are unreachable without the
 * service role. The bucket is private (public: false).
 */

export const TRAVIS_PRIVATE_BUCKET =
  process.env.TRAVIS_PRIVATE_BUCKET?.trim() || "travis-private";

const STORAGE_TIMEOUT_MS = 15_000;
const MAX_PRIVATE_BYTES = 10 * 1024 * 1024;

function supabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "") || undefined;
}

function serviceRoleKey(): string | undefined {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || undefined;
}

export function isPrivateStorageConfigured(): boolean {
  return Boolean(supabaseUrl() && serviceRoleKey());
}

function normalizePath(path: string): string | null {
  const clean = path.replace(/^\/+/, "");
  const parts = clean.split("/");
  const valid = parts.length > 0 && parts.every(
    (part) => /^[a-zA-Z0-9._-]+$/.test(part) && part !== "." && part !== "..",
  );
  return valid ? clean : null;
}

function authHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: key };
  // sb_secret_ keys are not JWTs; Authorization: Bearer rejects them.
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  return headers;
}

export async function uploadPrivateObject(input: {
  path: string;
  bytes: Uint8Array | Buffer;
  contentType: string;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const base = supabaseUrl();
  const key = serviceRoleKey();
  const path = normalizePath(input.path);
  if (!base || !key) return { ok: false, reason: "storage_unconfigured" };
  if (!path) return { ok: false, reason: "invalid_path" };
  if (!input.bytes.byteLength) return { ok: false, reason: "empty_bytes" };
  try {
    const response = await fetch(`${base}/storage/v1/object/${TRAVIS_PRIVATE_BUCKET}/${path}`, {
      method: "POST",
      headers: {
        ...authHeaders(key),
        "Content-Type": input.contentType,
        "x-upsert": "true",
        "cache-control": "no-store",
      },
      body: Buffer.from(input.bytes),
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 200);
      return { ok: false, reason: `upload_failed ${response.status} ${detail}`.trim() };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message.slice(0, 200) : "upload_failed" };
  }
}

/** Read a private object server-side. Returns null when missing. */
export async function downloadPrivateObject(
  path: string,
): Promise<{ bytes: Buffer; contentType: string } | null> {
  const base = supabaseUrl();
  const key = serviceRoleKey();
  const clean = normalizePath(path);
  if (!base || !key || !clean) return null;
  try {
    const response = await fetch(`${base}/storage/v1/object/${TRAVIS_PRIVATE_BUCKET}/${clean}`, {
      headers: authHeaders(key),
      cache: "no-store",
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_PRIVATE_BYTES) return null;
    return { bytes, contentType: response.headers.get("content-type") || "application/octet-stream" };
  } catch {
    return null;
  }
}

export async function deletePrivateObjects(paths: string[]): Promise<void> {
  const base = supabaseUrl();
  const key = serviceRoleKey();
  const prefixes = paths.map(normalizePath).filter((p): p is string => Boolean(p));
  if (!base || !key || !prefixes.length) return;
  try {
    await fetch(`${base}/storage/v1/object/${TRAVIS_PRIVATE_BUCKET}`, {
      method: "DELETE",
      headers: { ...authHeaders(key), "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes }),
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
    });
  } catch {
    // Best effort cleanup.
  }
}
