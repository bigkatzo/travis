/**
 * Supabase Storage helper for the public `travis-assets` bucket.
 * Uploads via the Storage REST API with SUPABASE_SERVICE_ROLE_KEY and
 * returns permanent public CDN URLs. Graceful no-op when env is missing.
 */

export const TRAVIS_ASSETS_BUCKET =
  process.env.TRAVIS_ASSETS_BUCKET?.trim() || "travis-assets";

const STORAGE_TIMEOUT_MS = 15_000;
const MAX_ASSET_BYTES = 15 * 1024 * 1024;

export type AssetExtension = "webp" | "png" | "jpg";

export type UploadAssetInput = {
  /** Object path inside the bucket, e.g. trips/abc/cover.webp */
  path: string;
  bytes: Uint8Array | ArrayBuffer | Buffer;
  contentType: string;
  /** Overwrite an existing object (default true). */
  upsert?: boolean;
};

export type UploadAssetResult = {
  ok: true;
  bucket: string;
  path: string;
  publicUrl: string;
  contentType: string;
};

export type UploadAssetSkipped = {
  ok: false;
  skipped: true;
  reason: "storage_unconfigured" | "empty_bytes" | "invalid_path" | "upload_failed";
  detail?: string;
};

function supabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "") || undefined;
}

function serviceRoleKey(): string | undefined {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || undefined;
}

function normalizePath(path: string): string | null {
  const clean = path.replace(/^\/+/, "");
  const parts = clean.split("/");
  const valid = parts.every(
    (part) => /^[a-zA-Z0-9._-]+$/.test(part) && part !== "." && part !== "..",
  );
  return valid ? clean : null;
}

/** True when URL + service role are present for server-side uploads. */
export function isTravisAssetsConfigured(): boolean {
  return Boolean(supabaseUrl() && serviceRoleKey());
}

function publicPrefix(): string | null {
  const base = supabaseUrl();
  return base ? `${base}/storage/v1/object/public/${TRAVIS_ASSETS_BUCKET}/` : null;
}

export function publicAssetUrl(path: string): string | null {
  const prefix = publicPrefix();
  const clean = normalizePath(path);
  return prefix && clean ? `${prefix}${clean}` : null;
}

/** True only for URLs served from this project's travis-assets bucket. */
export function isTravisAssetUrl(url: string | null | undefined): url is string {
  const prefix = publicPrefix();
  if (!prefix || !url || !url.startsWith(prefix)) return false;
  const rest = url.slice(prefix.length).split("?")[0] ?? "";
  return normalizePath(rest) === rest;
}

export function tripCoverObjectPath(
  tripSlug: string,
  ext: AssetExtension = "webp",
): string {
  const slug =
    tripSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "trip";
  return `trips/${slug}/cover.${ext}`;
}

function extensionForContentType(contentType: string): AssetExtension {
  const ct = contentType.toLowerCase();
  if (ct.includes("webp")) return "webp";
  if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg";
  return "png";
}

export function contentTypeForExtension(ext: AssetExtension): string {
  if (ext === "webp") return "image/webp";
  if (ext === "jpg") return "image/jpeg";
  return "image/png";
}

/** Detect the raster format from magic bytes. */
export function sniffImageContentType(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/**
 * Upload bytes to travis-assets and return the permanent public URL.
 * Does not throw when Storage is unconfigured (local/CI); returns skipped.
 */
export async function uploadTravisAsset(
  input: UploadAssetInput,
): Promise<UploadAssetResult | UploadAssetSkipped> {
  const bytes =
    input.bytes instanceof Uint8Array
      ? input.bytes
      : new Uint8Array(input.bytes);

  if (!bytes.byteLength) {
    return { ok: false, skipped: true, reason: "empty_bytes" };
  }

  const base = supabaseUrl();
  const key = serviceRoleKey();
  if (!base || !key) {
    return { ok: false, skipped: true, reason: "storage_unconfigured" };
  }

  const path = normalizePath(input.path);
  const publicUrl = path ? publicAssetUrl(path) : null;
  if (!path || !publicUrl) {
    return { ok: false, skipped: true, reason: "invalid_path" };
  }
  const upsert = input.upsert !== false;
  const endpoint = `${base}/storage/v1/object/${TRAVIS_ASSETS_BUCKET}/${path}`;

  try {
    const headers: Record<string, string> = {
      apikey: key,
      "Content-Type": input.contentType,
      "x-upsert": upsert ? "true" : "false",
      "cache-control": "max-age=31536000",
    };
    // sb_secret_ keys are not JWTs; Authorization: Bearer rejects them.
    if (!key.startsWith("sb_secret_")) {
      headers.Authorization = `Bearer ${key}`;
    }
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: Buffer.from(bytes),
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 280);
      return {
        ok: false,
        skipped: true,
        reason: "upload_failed",
        detail: `${response.status} ${detail}`.trim(),
      };
    }

    return {
      ok: true,
      bucket: TRAVIS_ASSETS_BUCKET,
      path,
      publicUrl,
      contentType: input.contentType,
    };
  } catch (error) {
    const detail =
      error instanceof Error ? error.message.slice(0, 280) : "upload failed";
    return { ok: false, skipped: true, reason: "upload_failed", detail };
  }
}

/** Convenience: upload a trip cover under trips/<slug>/cover.<ext>. */
export async function uploadTripCoverAsset(options: {
  tripSlug: string;
  bytes: Uint8Array | ArrayBuffer | Buffer;
  contentType: string;
}): Promise<UploadAssetResult | UploadAssetSkipped> {
  const bytes =
    options.bytes instanceof Uint8Array ? options.bytes : new Uint8Array(options.bytes);
  const ext = extensionForContentType(sniffImageContentType(bytes) ?? options.contentType);
  return uploadTravisAsset({
    path: tripCoverObjectPath(options.tripSlug, ext),
    bytes,
    contentType: contentTypeForExtension(ext),
    upsert: true,
  });
}

/** Download a travis-assets image for server-side rendering. */
export async function fetchTravisAsset(
  url: string,
): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!isTravisAssetUrl(url)) return null;
  try {
    const res = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;
    const length = Number(res.headers.get("content-length") || 0);
    if (length > MAX_ASSET_BYTES) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_ASSET_BYTES) return null;
    const contentType = sniffImageContentType(bytes);
    return contentType ? { bytes, contentType } : null;
  } catch {
    return null;
  }
}
