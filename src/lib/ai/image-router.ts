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

import { generateImage, type DataContent } from "ai";
import {
  AiGatewayAuthError,
  assertAiGatewayConfigured,
  isAiGatewayConfigured,
  sanitizeErrorMessage,
} from "@/lib/ai/gateway";

export { AiGatewayAuthError, isAiGatewayConfigured, sanitizeErrorMessage };

export type ImageTier = "cover" | "illustration" | "style_locked";

export const ASSET_PURPOSES = [
  "trip_cover",
  "og_card",
  "editorial_illustration",
  "custom_activity",
] as const;

/** Allowed generation intents. Never invent photoreal hotel/room/restaurant shots. */
export type AssetPurpose = (typeof ASSET_PURPOSES)[number];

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

type ProviderOptionMap = Record<string, Record<string, string | number | boolean>>;

type TierDefaults = {
  primary: string;
  fallbacks: readonly string[];
  envKeys: readonly string[];
  /** Provider options applied only when that specific model is called. */
  modelOptions?: Record<string, ProviderOptionMap>;
};

/**
 * Live-verified Vercel AI Gateway image model IDs.
 * Prefer free-tier / open-weights models first; keep stronger paid models later
 * (overridable by TRAVIS_IMAGE_MODEL_* env). Live QA: flux-3.1-image often
 * returns "Free tier users do not have access to this model".
 */
export const IMAGE_TIER_DEFAULTS: Record<ImageTier, TierDefaults> = {
  cover: {
    primary: "bfl/flux-2-klein-4b",
    fallbacks: [
      "bfl/flux-3-image-klein",
      "meta/muse-image-2.0",
      "bfl/flux-3.1-image",
    ],
    envKeys: ["TRAVIS_IMAGE_MODEL_COVER", "TRAVIS_COVER_IMAGE_MODEL"],
    modelOptions: {
      "bfl/flux-2-klein-4b": {
        blackForestLabs: { outputFormat: "png" },
      },
      // FLUX 3.1 exposes its quality setting as `mode` and only emits png/jpeg.
      "bfl/flux-3.1-image": {
        blackForestLabs: { mode: "fast", outputFormat: "png" },
      },
      "bfl/flux-3-image-klein": {
        blackForestLabs: { outputFormat: "png" },
      },
    },
  },
  illustration: {
    primary: "bfl/flux-2-klein-4b",
    fallbacks: ["bfl/flux-3-image-klein", "recraft/recraft-v4.1-flash-v2"],
    envKeys: ["TRAVIS_IMAGE_MODEL_ILLUSTRATION", "TRAVIS_ILLUSTRATION_IMAGE_MODEL"],
    modelOptions: {
      "bfl/flux-2-klein-4b": {
        blackForestLabs: { outputFormat: "png" },
      },
      "bfl/flux-3-image-klein": {
        blackForestLabs: { outputFormat: "png" },
      },
    },
  },
  style_locked: {
    primary: "minimax/minimax-h3-image",
    fallbacks: ["bytedance/seedream-5.5", "meta/muse-image-2.0"],
    envKeys: ["TRAVIS_IMAGE_MODEL_STYLE_LOCKED", "TRAVIS_STYLE_LOCKED_IMAGE_MODEL"],
  },
};

export const PURPOSE_TIERS: Record<AssetPurpose, ImageTier> = {
  trip_cover: "cover",
  og_card: "cover",
  editorial_illustration: "illustration",
  custom_activity: "illustration",
};

const MODEL_TIMEOUT_MS = 40_000;

/** Hospitality venue subjects that must come from real provider photos. */
const VENUE_SUBJECT =
  /\b(?:hotels?|hostels?|motels?|resorts?|guesthouses?|guest\s+houses?|bed\s+and\s+breakfast|lodging|accommodations?|airbnb|vrbo|aparthotel|ryokan|boutique\s+stays?|rooms?|bedrooms?|suites?|lobb(?:y|ies)|penthouse|restaurants?|ristorante|trattoria|osteria|bistros?|brasseries?|eater(?:y|ies)|caf[eé]s?|diners?|dining\s+(?:room|hall)|steakhouses?|pizzerias?|izakayas?|taverns?|pubs?|(?:cocktail|wine|rooftop|sports)\s+bars?)(?![a-z])/i;

const VENUE_BRAND =
  /\b(?:hilton|marriott|hyatt|ihg|intercontinental|four\s+seasons|ritz[- ]?carlton|accor|novotel|sheraton|westin|radisson|sofitel|mandarin\s+oriental|booking\.com|tripadvisor|expedia|opentable|resy)\b/i;

const SAFETY_CLAUSE =
  "Show only public outdoor scenery or a generic atmosphere. Do not depict any specific bookable venue or branded property. Absolutely no text, letters, numbers, signage, logos, or watermarks.";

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

export function mentionsHospitalityVenue(text: string): boolean {
  return VENUE_SUBJECT.test(text) || VENUE_BRAND.test(text);
}

/**
 * Strict truthfulness guard: require a known purpose and reject requests that
 * depict hotels, rooms, or restaurants.
 */
export function assertImageTruthfulness(options: {
  assetPurpose: AssetPurpose;
  prompt: string;
}): void {
  if (!isAssetPurpose(options.assetPurpose)) {
    throw new ImageTruthfulnessError(
      `assetPurpose is required and must be one of: ${ASSET_PURPOSES.join(", ")}`,
    );
  }

  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new ImageTruthfulnessError("Image prompt must not be empty");
  }

  if (mentionsHospitalityVenue(prompt)) {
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

function cleanPromptField(value: string | null | undefined, max = 80): string {
  const cleaned = String(value ?? "")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/["“”`\n\r\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
  return mentionsHospitalityVenue(cleaned) ? "" : cleaned;
}

/**
 * Art direction for trip hero / OG covers.
 * Warm sunlit minimalist editorial photography matching Travis brand mood.
 * Zero text/watermarks. Kinfolk / Cereal travel editorial aesthetic.
 * Never uses em dashes.
 */
export function buildTripCoverPrompt(input: TripCoverPromptInput): string {
  const destination = cleanPromptField(input.destination) || "a scenic travel destination";
  const title = cleanPromptField(input.title);
  const occasion =
    [
      cleanPromptField(input.occasion || input.vibe),
      title.toLowerCase() !== destination.toLowerCase() ? title : "",
    ]
      .filter(Boolean)
      .join(", ") || "group trip";
  const travelers =
    typeof input.travelerCount === "number" && input.travelerCount > 0
      ? `${Math.min(Math.floor(input.travelerCount), 12)} friends traveling together`
      : "a small group of friends";

  return [
    `Warm, sunlit travel editorial photograph of ${destination}.`,
    `Mood: ${occasion}, for ${travelers}.`,
    "Minimalist Kinfolk and Cereal magazine aesthetic: soft natural light, shallow depth of field, quiet composition, tactile textures, generous negative space.",
    "Palette: warm canvas light #F6F5EF, deep natural greens #073B30, gentle golden hour highlights.",
    `Focus on recognizable streets, architecture, landmarks, or landscape of ${destination}, from a respectful distance.`,
    "Any people are small, distant, and turned away.",
    "No text, no typography, no signage, no logos, no watermarks.",
    "High-taste widescreen travel cover.",
  ].join(" ");
}

function mediaTypeFrom(result: { mediaType?: string } | undefined): string {
  const raw = result?.mediaType?.trim().toLowerCase();
  if (raw?.startsWith("image/")) return raw;
  return "image/png";
}

/**
 * Generate an image via AI Gateway, retrying sequentially across the tier
 * model list so each model receives only its own provider options.
 */
export async function generateTravisImage(options: {
  prompt: string;
  assetPurpose: AssetPurpose;
  tier?: ImageTier;
  model?: string;
  models?: string[];
  aspectRatio?: `${number}:${number}`;
  /** Optional reference images for style_locked flows. */
  referenceImages?: DataContent[];
}): Promise<GeneratedTravisImage> {
  assertImageTruthfulness({
    assetPurpose: options.assetPurpose,
    prompt: options.prompt,
  });
  assertAiGatewayConfigured();

  const hasReferences = Boolean(options.referenceImages?.length);
  const tier =
    options.tier ??
    (hasReferences ? "style_locked" : PURPOSE_TIERS[options.assetPurpose]);

  const models = options.models?.length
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
  const aspectRatio = options.aspectRatio ?? "16:9";
  const text = `${options.prompt.trim()} ${SAFETY_CLAUSE}`;
  const prompt = hasReferences
    ? { text, images: options.referenceImages! }
    : text;

  for (const model of models) {
    try {
      const result = await generateImage({
        model,
        prompt,
        aspectRatio,
        n: 1,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
        providerOptions: IMAGE_TIER_DEFAULTS[tier].modelOptions?.[model],
      });

      const image = result.image;
      const bytes =
        image?.uint8Array?.length > 0
          ? image.uint8Array
          : image?.base64
            ? new Uint8Array(Buffer.from(image.base64, "base64"))
            : new Uint8Array();
      if (!bytes.length) {
        throw new Error("AI Gateway returned no image bytes");
      }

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
      lastError = error;
      attempts.push({ model, error: sanitizeErrorMessage(error) });
    }
  }

  const detail = sanitizeErrorMessage(lastError);
  throw new Error(
    `All ${tier} image tier models failed after ${attempts.length} attempt(s): ${detail}`,
  );
}
