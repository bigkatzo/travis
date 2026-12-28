/**
 * Generate-once trip cover orchestration:
 * AI Gateway image → Supabase travis-assets → trips.metadata.coverImageUrl.
 *
 * Live Postgres has no dedicated cover_image_url column; covers live in
 * trips.metadata (camelCase coverImageUrl), matching list/create readers.
 */

import { eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import {
  buildTripCoverPrompt,
  generateTravisImage,
  isAiGatewayConfigured,
  type AssetPurpose,
} from "@/lib/ai/image-router";
import { isPlaceholderCover } from "@/lib/trip-covers";
import {
  isTravisAssetsConfigured,
  uploadTripCoverAsset,
} from "@/lib/media/storage";

export type TripCoverMeta = {
  coverImageUrl?: string | null;
  coverSource?: "default" | "ai_generated" | "upload" | string;
  coverStatus?: "idle" | "generating" | "ready" | "failed" | string;
  coverPrompt?: string | null;
  coverModel?: string | null;
  coverGeneratedAt?: string | null;
};

export function readTripCoverMeta(
  metadata: Record<string, unknown> | null | undefined,
): TripCoverMeta {
  const meta = metadata || {};
  return {
    coverImageUrl:
      typeof meta.coverImageUrl === "string"
        ? meta.coverImageUrl
        : typeof meta.cover_image_url === "string"
          ? meta.cover_image_url
          : null,
    coverSource:
      typeof meta.coverSource === "string"
        ? meta.coverSource
        : typeof meta.cover_source === "string"
          ? meta.cover_source
          : undefined,
    coverStatus:
      typeof meta.coverStatus === "string"
        ? meta.coverStatus
        : typeof meta.cover_status === "string"
          ? meta.cover_status
          : undefined,
    coverPrompt:
      typeof meta.coverPrompt === "string"
        ? meta.coverPrompt
        : typeof meta.cover_prompt === "string"
          ? meta.cover_prompt
          : null,
    coverModel: typeof meta.coverModel === "string" ? meta.coverModel : null,
    coverGeneratedAt:
      typeof meta.coverGeneratedAt === "string" ? meta.coverGeneratedAt : null,
  };
}

export function hasCachedAiCover(
  metadata: Record<string, unknown> | null | undefined,
): boolean {
  const { coverImageUrl, coverSource } = readTripCoverMeta(metadata);
  if (!coverImageUrl || isPlaceholderCover(coverImageUrl)) return false;
  // Curated destination presets are local /images paths; AI covers are remote CDN URLs
  // or explicitly marked ai_generated.
  if (coverSource === "ai_generated") return true;
  if (/^https?:\/\//i.test(coverImageUrl)) return true;
  return false;
}

export type GenerateTripCoverResult =
  | {
      ok: true;
      cached: boolean;
      coverImageUrl: string;
      model?: string;
      prompt?: string;
    }
  | {
      ok: false;
      skipped: true;
      reason:
        | "ai_gateway_unconfigured"
        | "storage_unconfigured"
        | "missing_destination"
        | "upload_failed"
        | "generation_failed";
      detail?: string;
    };

async function patchTripCoverMetadata(
  db: TravisDb,
  tripId: string,
  current: Record<string, unknown>,
  patch: TripCoverMeta & Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const next = {
    ...current,
    ...patch,
    // Keep snake_case mirrors for blueprint compatibility.
    cover_image_url: patch.coverImageUrl ?? current.cover_image_url,
    cover_source: patch.coverSource ?? current.cover_source,
    cover_status: patch.coverStatus ?? current.cover_status,
    cover_prompt: patch.coverPrompt ?? current.cover_prompt,
  };
  await db
    .update(schema.trips)
    .set({ metadata: next, updatedAt: new Date() })
    .where(eq(schema.trips.id, tripId));
  return next;
}

/**
 * Generate a bespoke trip cover, upload to travis-assets, and persist the CDN URL.
 * Idempotent: returns the cached coverImageUrl unless force is true.
 */
export async function generateAndCacheTripCover(
  db: TravisDb,
  trip: typeof schema.trips.$inferSelect,
  options: {
    force?: boolean;
    assetPurpose?: AssetPurpose;
    travelerCount?: number | null;
    occasion?: string | null;
    vibe?: string | null;
  } = {},
): Promise<GenerateTripCoverResult> {
  const meta = (trip.metadata || {}) as Record<string, unknown>;
  const existing = readTripCoverMeta(meta);

  if (!options.force && hasCachedAiCover(meta) && existing.coverImageUrl) {
    return {
      ok: true,
      cached: true,
      coverImageUrl: existing.coverImageUrl,
      model: existing.coverModel || undefined,
      prompt: existing.coverPrompt || undefined,
    };
  }

  if (!isAiGatewayConfigured()) {
    return { ok: false, skipped: true, reason: "ai_gateway_unconfigured" };
  }
  if (!isTravisAssetsConfigured()) {
    return { ok: false, skipped: true, reason: "storage_unconfigured" };
  }

  const destination = (trip.destination || "").trim();
  if (!destination) {
    return { ok: false, skipped: true, reason: "missing_destination" };
  }

  const prompt = buildTripCoverPrompt({
    destination,
    title: trip.title,
    occasion: options.occasion,
    vibe: options.vibe,
    travelerCount: options.travelerCount,
  });

  await patchTripCoverMetadata(db, trip.id, meta, {
    coverStatus: "generating",
    coverPrompt: prompt,
  });

  try {
    const image = await generateTravisImage({
      prompt,
      assetPurpose: options.assetPurpose ?? "trip_cover",
      tier: "cover",
      aspectRatio: "16:9",
    });

    const uploaded = await uploadTripCoverAsset({
      tripSlug: trip.slug,
      bytes: image.bytes,
      contentType: image.mediaType,
    });

    if (!uploaded.ok) {
      await patchTripCoverMetadata(db, trip.id, meta, {
        coverStatus: "failed",
        coverPrompt: prompt,
      });
      return {
        ok: false,
        skipped: true,
        reason:
          uploaded.reason === "storage_unconfigured"
            ? "storage_unconfigured"
            : "upload_failed",
        detail: "detail" in uploaded ? uploaded.detail : undefined,
      };
    }

    await patchTripCoverMetadata(db, trip.id, meta, {
      coverImageUrl: uploaded.publicUrl,
      coverSource: "ai_generated",
      coverStatus: "ready",
      coverPrompt: prompt,
      coverModel: image.model,
      coverGeneratedAt: new Date().toISOString(),
    });

    return {
      ok: true,
      cached: false,
      coverImageUrl: uploaded.publicUrl,
      model: image.model,
      prompt,
    };
  } catch (error) {
    const detail =
      error instanceof Error ? error.message.slice(0, 280) : "generation failed";
    try {
      await patchTripCoverMetadata(db, trip.id, meta, {
        coverStatus: "failed",
        coverPrompt: prompt,
      });
    } catch {
      /* best-effort status update */
    }
    return {
      ok: false,
      skipped: true,
      reason: "generation_failed",
      detail,
    };
  }
}

/**
 * Fire-and-forget cover generation for a newly created trip.
 * Never throws; logs and returns.
 */
export async function maybeGenerateTripCoverInBackground(
  db: TravisDb,
  trip: typeof schema.trips.$inferSelect,
): Promise<void> {
  try {
    if (hasCachedAiCover((trip.metadata || {}) as Record<string, unknown>)) {
      return;
    }
    if (!(trip.destination || "").trim()) return;
    if (!isAiGatewayConfigured() || !isTravisAssetsConfigured()) return;

    const result = await generateAndCacheTripCover(db, trip, {
      assetPurpose: "trip_cover",
    });
    if (!result.ok) {
      console.info("[travis/trip-cover] skipped", {
        slug: trip.slug,
        reason: result.reason,
        detail: result.detail,
      });
    }
  } catch (error) {
    console.error("[travis/trip-cover] background failed", {
      slug: trip.slug,
      error,
    });
  }
}
