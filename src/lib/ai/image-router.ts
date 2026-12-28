/**
 * 3-tier generative image router through Vercel AI Gateway.
 * Mirrors the text intelligence router in gateway.ts: env overrides,
 * ordered cross-provider fallbacks, and sanitized attempt meta.
 *
 * Tiers (live-verified Gateway model IDs):
 * - cover: trip hero & OG covers (~$0.0075)
 * - illustration: editorial illustrations & UI art (~$0.007)
 * - style_locked: multi-reference style-locked art (~$0.022)
 *
 * Truthfulness: every call requires an assetPurpose. Travis never generates
 * fake photos of real hotels, rooms, or restaurants.
 */

import { generateImage } from "ai";
import {
  AiGatewayAuthError,
  assertAiGatewayConfigured,
  isAiGatewayConfigured,
  sanitizeErrorMessage,
} from "@/lib/ai/gateway";

export { AiGatewayAuthError, isAiGatewayConfigured, sanitizeErrorMessage };

export type ImageTier = "cover" | "illustration" | "style_locked";

/** Allowed generation intents. Never invent photoreal hotel/room/restaurant shots. */
export type AssetPurpose =
  | "trip_cover"
  | "og_card"
  | "editorial_illustration"
  | "custom_activity";

export type ImageAttemptFailure = {
  model: string;
  error: string;
};

export type ImageRouteMeta = {
  tier: ImageTier;
  model: string;
  latencyMs: number;
  attempts: ImageAttemptFailure[];
  assetPurpose: AssetPurpose;
  prompt: string;
};

export type GeneratedTravisImage = {
  /** Raw image bytes */
  bytes: Uint8Array;
  /** Base64 (no data: prefix) */
  base64: string;
  /** MIME type from the provider (defaults to image/png) */
  mediaType: string;
} & ImageRouteMeta;

export class ImageTruthfulnessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageTruthfulnessError";
  }
}

type TierDefaults = {
  primary: string;
  fallbacks: readonly string[];
  envKeys: readonly string[];
  /** Extra providerOptions applied on every attempt for this tier. */
  providerOptions?: Record<string, Record<string, unknown>>;
};

/**
 * Live-verified Vercel AI Gateway image model IDs.
 * Primary + cross-provider fallbacks per tier (overridable by env).
 */
export const IMAGE_TIER_DEFAULTS: Record<ImageTier, TierDefaults> = {
  cover: {
    primary: "bfl/flux-3.1-image",
    fallbacks: ["bfl/flux-3-image-klein", "meta/muse-image-2.0"],
    envKeys: ["TRAVIS_IMAGE_MODEL_COVER", "TRAVIS_COVER_IMAGE_MODEL"],
    providerOptions: {
      blackForestLabs: { quality: "fast", outputFormat: "webp" },
    },
  },
  illustration: {
    primary: "recraft/recraft-v4.1-flash-v2",
    fallbacks: ["bfl/flux-3-image-klein"],
    envKeys: ["TRAVIS_IMAGE_MODEL_ILLUSTRATION", "TRAVIS_ILLUSTRATION_IMAGE_MODEL"],
  },
  style_locked: {
    primary: "minimax/minimax-h3-image",
    fallbacks: ["bytedance/seedream-5.5"],
    envKeys: ["TRAVIS_IMAGE_MODEL_STYLE_LOCKED", "TRAVIS_STYLE_LOCKED_IMAGE_MODEL"],
  },
};

const ASSET_PURPOSES: readonly AssetPurpose[] = [
  "trip_cover",
  "og_card",
  "editorial_illustration",
  "custom_activity",
] as const;

/**
 * Positive requests for deceptive hospitality venue photography.
 * Mentions inside a "never depict…" safety clause must not match.
 */
const FORBIDDEN_VENUE_REQUEST =
  /\b(?:(?:photoreal(?:istic)?|realistic)\s+(?:photo|photograph|image|shot)\s+of|(?:photo|photograph|image|shot)\s+of\s+(?:(?:an?|the)\s+)?(?:hotel|hostel|motel|resort|inn|restaurant|bistro|cafe|café)|(?:hotel|hostel|motel|resort)\s+(?:room|suite)\s+(?:photo|interior|tour|image)|(?:interior|lobby)\s+shot\s+of|(?:fake|staged)\s+(?:hotel|restaurant)\s+(?:photo|review))\b/i;

const FORBIDDEN_VENUE_BRAND =
  /\b(?:hilton|marriott|hyatt|ihg|intercontinental|four\s+seasons|ritz[- ]?carlton|accor|novotel|ibis|airbnb|booking\.com|tripadvisor)\b/i;

function readEnvModel(keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

/** Ordered model list for a tier: [primary, ...fallbacks], with env primary override. */
export function resolveImageTierModels(tier: ImageTier): string[] {
  const defaults = IMAGE_TIER_DEFAULTS[tier];
  const override = readEnvModel(defaults.envKeys);
  const primary = override || defaults.primary;
  const candidates = [primary, defaults.primary, ...defaults.fallbacks];
  const seen = new Set<string>();
  const models: string[] = [];
  for (const id of candidates) {
    if (seen.has(id)) continue;
    seen.add(id);
    models.push(id);
  }
  return models;
}

export function isAssetPurpose(value: unknown): value is AssetPurpose {
  return (
    typeof value === "string" &&
    (ASSET_PURPOSES as readonly string[]).includes(value)
  );
}

/**
 * Strict truthfulness guard: require a known purpose and reject requests that
 * ask for photoreal photos of real hotels, rooms, or restaurants.
 */
export function assertImageTruthfulness(options: {
  assetPurpose: AssetPurpose;
  prompt: string;
}): void {
  if (!isAssetPurpose(options.assetPurpose)) {
    throw new ImageTruthfulnessError(
      "assetPurpose is required and must be one of: trip_cover, og_card, editorial_illustration, custom_activity",
    );
  }

  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new ImageTruthfulnessError("Image prompt must not be empty");
  }

  // Atmospheric destination covers / editorial art are allowed. Photoreal
  // hospitality venue photography that could pass as a real listing is not.
  if (FORBIDDEN_VENUE_REQUEST.test(prompt) || FORBIDDEN_VENUE_BRAND.test(prompt)) {
    throw new ImageTruthfulnessError(
      "Travis never generates fake photos of real hotels, rooms, or restaurants. Use atmospheric destination covers or editorial illustration instead.",
    );
  }
}

export type TripCoverPromptInput = {
  destination?: string | null;
  title?: string | null;
  occasion?: string | null;
  vibe?: string | null;
  travelerCount?: number | null;
};

/**
 * Art direction for trip hero / OG covers.
 * Warm sunlit minimalist editorial photography matching Travis brand mood.
 * Zero text/watermarks. Kinfolk / Cereal travel editorial aesthetic.
 * Never uses em dashes.
 */
export function buildTripCoverPrompt(input: TripCoverPromptInput): string {
  const destination = (input.destination || "a beautiful destination").trim();
  const title = (input.title || "").trim();
  const occasion = (input.occasion || input.vibe || "group trip").trim();
  const travelers =
    typeof input.travelerCount === "number" && input.travelerCount > 0
      ? `${Math.min(Math.floor(input.travelerCount), 12)} friends traveling together`
      : "a small group of friends";

  const subject = title
    ? `${destination}, inspired by "${title}", ${occasion}`
    : `${destination}, ${occasion}`;

  return [
    `Warm sunlit travel editorial photograph of ${subject}.`,
    `Atmosphere for ${travelers}.`,
    "Minimalist Kinfolk and Cereal magazine aesthetic: soft natural light, shallow depth of field, quiet composition, tactile textures.",
    "Palette: warm canvas light #F6F5EF, deep forest greens #073B30, gentle golden hour highlights.",
    "Focus on place, landscape, street atmosphere, or architecture from a respectful distance.",
    "Never depict a specific hotel room, restaurant interior, or branded lodging listing.",
    "No people faces in sharp focus, no logos, no watermarks, no typography, no text overlays.",
    "High-taste cinematic 16:9 travel cover, photoreal but never deceptive about a bookable venue.",
  ].join(" ");
}

function gatewayProviderOptions(
  fallbacks: readonly string[],
  tierExtras?: Record<string, Record<string, unknown>>,
) {
  const gateway =
    fallbacks.length > 0 ? { models: [...fallbacks] } : undefined;
  return {
    ...(tierExtras || {}),
    ...(gateway ? { gateway } : {}),
  };
}

function mediaTypeFrom(result: { mediaType?: string } | undefined): string {
  const raw = result?.mediaType?.trim().toLowerCase();
  if (raw === "image/webp" || raw === "image/png" || raw === "image/jpeg") {
    return raw;
  }
  if (raw?.startsWith("image/")) return raw;
  return "image/png";
}

/**
 * Generate an image via AI Gateway with dual fallback:
 * 1) native providerOptions.gateway.models for the remaining chain
 * 2) sequential retry across the tier model list when a call throws
 */
export async function generateTravisImage(options: {
  prompt: string;
  assetPurpose: AssetPurpose;
  tier?: ImageTier;
  model?: string;
  models?: string[];
  aspectRatio?: `${number}:${number}`;
  /** Optional reference images for style_locked / edit flows. */
  referenceImages?: Array<string | Uint8Array>;
}): Promise<GeneratedTravisImage> {
  assertAiGatewayConfigured();
  assertImageTruthfulness({
    assetPurpose: options.assetPurpose,
    prompt: options.prompt,
  });

  const tier =
    options.tier ??
    (options.assetPurpose === "editorial_illustration" ||
    options.assetPurpose === "custom_activity"
      ? "illustration"
      : "cover");

  const models =
    options.models?.length
      ? options.models
      : options.model
        ? [
            options.model,
            ...resolveImageTierModels(tier).filter((m) => m !== options.model),
          ]
        : resolveImageTierModels(tier);

  const attempts: ImageAttemptFailure[] = [];
  const started = Date.now();
  let lastError: unknown;
  const tierExtras = IMAGE_TIER_DEFAULTS[tier].providerOptions;
  const aspectRatio = options.aspectRatio ?? "16:9";

  for (let i = 0; i < models.length; i++) {
    const model = models[i]!;
    const fallbacks = models.slice(i + 1);
    try {
      const prompt =
        options.referenceImages && options.referenceImages.length > 0
          ? {
              text: options.prompt,
              images: options.referenceImages,
            }
          : options.prompt;

      const result = await generateImage({
        model,
        prompt,
        aspectRatio,
        n: 1,
        providerOptions: gatewayProviderOptions(fallbacks, tierExtras),
      });

      const image = result.image;
      if (!image?.uint8Array?.length && !image?.base64) {
        throw new Error("AI Gateway returned no image bytes");
      }

      const bytes =
        image.uint8Array?.length > 0
          ? image.uint8Array
          : Uint8Array.from(Buffer.from(image.base64, "base64"));

      return {
        bytes,
        base64: image.base64 || Buffer.from(bytes).toString("base64"),
        mediaType: mediaTypeFrom(image),
        tier,
        model,
        latencyMs: Date.now() - started,
        attempts,
        assetPurpose: options.assetPurpose,
        prompt: options.prompt,
      };
    } catch (error) {
      if (error instanceof ImageTruthfulnessError) throw error;
      lastError = error;
      attempts.push({ model, error: sanitizeErrorMessage(error) });
    }
  }

  const detail = sanitizeErrorMessage(lastError);
  throw new Error(
    `All ${tier} image tier models failed after ${attempts.length} attempt(s): ${detail}`,
  );
}
