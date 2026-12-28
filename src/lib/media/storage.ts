/**
 * Supabase Storage helper for the public `travis-assets` bucket.
 * Uploads via the Storage REST API with SUPABASE_SERVICE_ROLE_KEY and
 * returns permanent public CDN URLs. Graceful no-op when env is missing.
 */

export const TRAVIS_ASSETS_BUCKET =
  process.env.TRAVIS_ASSETS_BUCKET?.trim() || "travis-assets";

export type UploadAssetInput = {
  /** Object path inside the bucket, e.g. trips/abc/cover.webp */
  path: string;
  bytes: Uint8Array | ArrayBuffer | Buffer;
  contentType: string;
  /** Overwrite an existing object (default true for generate-once cache). */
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
  reason: "storage_unconfigured" | "empty_bytes" | "upload_failed";
  detail?: string;
};

function supabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || undefined;
}

function serviceRoleKey(): string | undefined {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || undefined;
}

/** True when URL + service role are present for server-side uploads. */
export function isTravisAssetsConfigured(): boolean {
  return Boolean(supabaseUrl() && serviceRoleKey());
}

export function publicAssetUrl(path: string): string | null {
  const base = supabaseUrl();
  if (!base) return null;
  const clean = path.replace(/^\/+/, "");
  return `${base.replace(/\/+$/, "")}/storage/v1/object/public/${TRAVIS_ASSETS_BUCKET}/${clean}`;
}

export function tripCoverObjectPath(
  tripSlug: string,
  ext: "webp" | "png" | "jpg" = "webp",
): string {
  const slug =
    tripSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "trip";
  return `trips/${slug}/cover.${ext}`;
}

function extensionForContentType(contentType: string): "webp" | "png" | "jpg" {
  const ct = contentType.toLowerCase();
  if (ct.includes("webp")) return "webp";
  if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg";
  return "png";
}

export function contentTypeForExtension(ext: "webp" | "png" | "jpg"): string {
  if (ext === "webp") return "image/webp";
  if (ext === "jpg") return "image/jpeg";
  return "image/png";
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

  const path = input.path.replace(/^\/+/, "");
  const upsert = input.upsert !== false;
  const endpoint = `${base.replace(/\/+$/, "")}/storage/v1/object/${TRAVIS_ASSETS_BUCKET}/${path}`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        apikey: key,
        "Content-Type": input.contentType,
        "x-upsert": upsert ? "true" : "false",
        "cache-control": "public, max-age=31536000, immutable",
      },
      body: Buffer.from(bytes),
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

    const publicUrl = publicAssetUrl(path);
    if (!publicUrl) {
      return { ok: false, skipped: true, reason: "storage_unconfigured" };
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
  const ext = extensionForContentType(options.contentType);
  return uploadTravisAsset({
    path: tripCoverObjectPath(options.tripSlug, ext),
    bytes: options.bytes,
    contentType: contentTypeForExtension(ext),
    upsert: true,
  });
}
