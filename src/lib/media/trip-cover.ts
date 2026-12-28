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
  sanitizeErrorMessage,
  type AssetPurpose,
} from "@/lib/ai/image-router";
import {
  isTravisAssetsConfigured,
  isTravisAssetUrl,
  uploadTripCoverAsset,
} from "@/lib/media/storage";

type TripRow = typeof schema.trips.$inferSelect;
type Metadata = Record<string, unknown>;

/** A generation older than this is treated as abandoned. */
const GENERATION_LOCK_MS = 3 * 60_000;

export type TripCoverMeta = {
  coverImageUrl?: string | null;
  coverSource?: "default" | "ai_generated" | "upload" | string;
  coverStatus?: "idle" | "generating" | "ready" | "failed" | string;
  coverPrompt?: string | null;
  coverModel?: string | null;
  coverGeneratedAt?: string | null;
  coverStartedAt?: string | null;
};

function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

export function readTripCoverMeta(
  metadata: Metadata | null | undefined,
): TripCoverMeta {
  const meta = metadata || {};
  return {
    coverImageUrl: str(meta.coverImageUrl) ?? str(meta.cover_image_url) ?? null,
    coverSource: str(meta.coverSource) ?? str(meta.cover_source),
    coverStatus: str(meta.coverStatus) ?? str(meta.cover_status),
    coverPrompt: str(meta.coverPrompt) ?? str(meta.cover_prompt) ?? null,
    coverModel: str(meta.coverModel) ?? null,
    coverGeneratedAt: str(meta.coverGeneratedAt) ?? null,
    coverStartedAt: str(meta.coverStartedAt) ?? null,
  };
}

/**
 * True when the trip already has a bespoke cover. Curated /images presets
 * are placeholders that generation replaces.
 */
export function hasCachedAiCover(metadata: Metadata | null | undefined): boolean {
  const { coverImageUrl, coverSource } = readTripCoverMeta(metadata);
  if (!coverImageUrl) return false;
  if (isTravisAssetUrl(coverImageUrl)) return true;
  return coverSource === "upload" && /^https:\/\//i.test(coverImageUrl);
}

export function isTripCoverGenerationConfigured(): boolean {
  return isAiGatewayConfigured() && isTravisAssetsConfigured();
}

function planOf(meta: Metadata): { party?: { travelers?: unknown }; vibe?: unknown } {
  return meta.plan && typeof meta.plan === "object"
    ? (meta.plan as { party?: { travelers?: unknown }; vibe?: unknown })
    : {};
}

export function plannedTravelerCount(meta: Metadata | null | undefined): number | null {
  const raw = meta || {};
  const fromMeta = raw.travelerCount;
  if (typeof fromMeta === "number" && Number.isFinite(fromMeta) && fromMeta > 0) {
    return Math.floor(fromMeta);
  }
  const n = planOf(raw).party?.travelers;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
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
        | "in_progress"
        | "upload_failed"
        | "generation_failed";
      detail?: string;
    };

/** Read-modify-write trip metadata under a row lock. */
async function updateCoverMetadata<T>(
  db: TravisDb,
  tripId: string,
  mutate: (meta: Metadata) => { patch?: TripCoverMeta; value: T },
): Promise<T> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ metadata: schema.trips.metadata })
      .from(schema.trips)
      .where(eq(schema.trips.id, tripId))
      .for("update");
    const current = (row?.metadata || {}) as Metadata;
    const { patch, value } = mutate(current);
    if (row && patch) {
      await tx
        .update(schema.trips)
        .set({ metadata: { ...current, ...patch }, updatedAt: new Date() })
        .where(eq(schema.trips.id, tripId));
    }
    return value;
  });
}

function cachedResult(meta: Metadata): GenerateTripCoverResult {
  const existing = readTripCoverMeta(meta);
  return {
    ok: true,
    cached: true,
    coverImageUrl: existing.coverImageUrl!,
    model: existing.coverModel || undefined,
    prompt: existing.coverPrompt || undefined,
  };
}

function isLocked(meta: Metadata): boolean {
  const { coverStatus, coverStartedAt } = readTripCoverMeta(meta);
  if (coverStatus !== "generating" || !coverStartedAt) return false;
  const started = Date.parse(coverStartedAt);
  return Number.isFinite(started) && Date.now() - started < GENERATION_LOCK_MS;
}

/**
 * Generate a bespoke trip cover, upload to travis-assets, and persist the CDN URL.
 * Idempotent: returns the cached coverImageUrl unless force is true.
 */
export async function generateAndCacheTripCover(
  db: TravisDb,
  trip: TripRow,
  options: {
    force?: boolean;
    assetPurpose?: AssetPurpose;
    travelerCount?: number | null;
    occasion?: string | null;
    vibe?: string | null;
  } = {},
): Promise<GenerateTripCoverResult> {
  const meta = (trip.metadata || {}) as Metadata;

  if (!options.force && hasCachedAiCover(meta)) return cachedResult(meta);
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

  const planVibe = planOf(meta).vibe;
  const vibe =
    options.vibe ||
    (Array.isArray(planVibe)
      ? planVibe.filter((v): v is string => typeof v === "string").slice(0, 3).join(", ")
      : null);
  const prompt = buildTripCoverPrompt({
    destination,
    title: trip.title,
    occasion: options.occasion,
    vibe,
    travelerCount: options.travelerCount ?? plannedTravelerCount(meta),
  });

  const startedAt = new Date().toISOString();
  const blocked = await updateCoverMetadata<GenerateTripCoverResult | null>(
    db,
    trip.id,
    (current) => {
      if (!options.force && hasCachedAiCover(current)) {
        return { value: cachedResult(current) };
      }
      if (isLocked(current)) {
        return { value: { ok: false, skipped: true, reason: "in_progress" } };
      }
      return {
        patch: { coverStatus: "generating", coverStartedAt: startedAt },
        value: null,
      };
    },
  );
  if (blocked) return blocked;

  const fail = async (
    reason: "storage_unconfigured" | "upload_failed" | "generation_failed",
    detail?: string,
  ): Promise<GenerateTripCoverResult> => {
    try {
      await updateCoverMetadata(db, trip.id, (current) => ({
        patch: { coverStatus: hasCachedAiCover(current) ? "ready" : "failed" },
        value: null,
      }));
    } catch {
      /* best-effort status update */
    }
    return { ok: false, skipped: true, reason, detail };
  };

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
      return fail(
        uploaded.reason === "storage_unconfigured"
          ? "storage_unconfigured"
          : "upload_failed",
        uploaded.detail,
      );
    }

    const generatedAt = new Date().toISOString();
    // A forced regeneration overwrites the same object, so bust CDN caches.
    const coverImageUrl = options.force
      ? `${uploaded.publicUrl}?v=${Date.parse(generatedAt)}`
      : uploaded.publicUrl;

    await updateCoverMetadata(db, trip.id, () => ({
      patch: {
        coverImageUrl,
        coverSource: "ai_generated",
        coverStatus: "ready",
        coverPrompt: prompt,
        coverModel: image.model,
        coverGeneratedAt: generatedAt,
      },
      value: null,
    }));

    return { ok: true, cached: false, coverImageUrl, model: image.model, prompt };
  } catch (error) {
    // Graceful fallback: keep the trip usable with a curated destination cover
    // instead of leaving the client on a hard generation_failed 502.
    try {
      const { coverForDestination } = await import("@/lib/trip-covers");
      const curated = coverForDestination(destination);
      await updateCoverMetadata(db, trip.id, (current) => ({
        patch: {
          coverImageUrl: curated,
          coverSource: "curated_fallback",
          coverStatus: "ready",
          coverPrompt: prompt,
          coverModel: "curated-fallback",
          coverGeneratedAt: new Date().toISOString(),
        },
        value: null,
      }));
      console.warn("[travis/trip-cover] AI generation failed; using curated cover", {
        slug: trip.slug,
        detail: sanitizeErrorMessage(error),
        curated,
      });
      return {
        ok: true,
        cached: false,
        coverImageUrl: curated,
        model: "curated-fallback",
        prompt,
      };
    } catch {
      return fail("generation_failed", sanitizeErrorMessage(error));
    }
  }
}

export function shouldGenerateTripCover(trip: TripRow): boolean {
  return (
    isTripCoverGenerationConfigured() &&
    Boolean((trip.destination || "").trim()) &&
    !hasCachedAiCover((trip.metadata || {}) as Metadata)
  );
}

/**
 * Background cover generation for a newly created trip. Never throws.
 */
export async function maybeGenerateTripCoverInBackground(
  db: TravisDb,
  trip: TripRow,
): Promise<void> {
  try {
    if (!shouldGenerateTripCover(trip)) return;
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
      error: sanitizeErrorMessage(error),
    });
  }
}
