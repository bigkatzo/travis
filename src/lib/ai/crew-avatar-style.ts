/**
 * Illustrated traveler avatars in the Oktoberhouse style: the Madrid demo
 * portraits in public/plan/avatars (soft painterly illustration, warm peach
 * background, head and shoulders). The uploaded photo is the first reference
 * image and the Oktoberhouse portraits are style references.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { generateImage, generateText } from "ai";
import { assertAiGatewayConfigured, sanitizeErrorMessage } from "@/lib/ai/gateway";

export const CREW_AVATAR_STYLE_FILES = ["arik.jpg", "batya.jpg", "adina.jpg", "noy-sebas.jpg"] as const;

/** Edit / reference capable gateway image models, strongest likeness first. */
export const CREW_AVATAR_MODELS = [
  "bfl/flux-kontext-max",
  "google/gemini-3.1-flash-image",
  "google/gemini-2.5-flash-image",
  "bfl/flux-2-pro",
] as const;

const MODEL_TIMEOUT_MS = 60_000;

export const CREW_AVATAR_PROMPT = [
  "Turn the person in the FIRST image into an illustrated profile picture.",
  "Match the art style of the other reference images exactly: a soft painterly digital illustration with clean shapes, gentle shading, warm skin tones, and a plain warm peach background.",
  "Keep the person's likeness clearly recognizable: same face shape, skin tone, hairstyle and hair color, facial hair, glasses or sunglasses, and general age.",
  "Head and shoulders, facing the camera, centered, friendly relaxed expression, wearing the same kind of clothing as in the photo.",
  "Square portrait. Only one person unless the photo clearly shows a couple posing together. No text, letters, logos, borders or watermarks.",
].join(" ");

export type CrewAvatarGeneration = {
  bytes: Uint8Array;
  mediaType: string;
  model: string;
  latencyMs: number;
  attempts: Array<{ model: string; error: string }>;
};

export type CrewAvatarGenerator = (photo: { bytes: Uint8Array; mediaType: string }) => Promise<CrewAvatarGeneration>;

/** Read from the deployed bundle, or fetch from the site if the file was not traced in. */
async function readStyleReference(file: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(path.join(process.cwd(), "public", "plan", "avatars", file)));
  } catch (error) {
    const base = (
      process.env.NEXT_PUBLIC_APP_URL?.trim() ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : "") ||
      (process.env.VERCEL_URL ? "https://" + process.env.VERCEL_URL : "")
    ).replace(/[/]+$/, "");
    if (!base) throw error;
    const res = await fetch(base + "/plan/avatars/" + file, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw error;
    return new Uint8Array(await res.arrayBuffer());
  }
}

let styleCache: Promise<Uint8Array[]> | null = null;

export function loadCrewAvatarStyleReferences(): Promise<Uint8Array[]> {
  styleCache ??= Promise.all(
    CREW_AVATAR_STYLE_FILES.map(readStyleReference),
  ).catch((error) => {
    styleCache = null;
    throw error;
  });
  return styleCache;
}

export function crewAvatarModels(): string[] {
  const override = process.env.TRAVIS_IMAGE_MODEL_CREW_AVATAR?.trim();
  return [...new Set([override, ...CREW_AVATAR_MODELS].filter((m): m is string => Boolean(m)))];
}

/**
 * Gemini image models are language models on the gateway, so they are called
 * through generateText and the image comes back as a file. Image models take
 * the photo and style references through generateImage.
 */
async function callAvatarModel(model: string, images: Uint8Array[]): Promise<{ bytes: Uint8Array; mediaType: string }> {
  if (model.startsWith("google/")) {
    const result = await generateText({
      model,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: CREW_AVATAR_PROMPT },
          ...images.map((data, i) => ({ type: "file" as const, data, mediaType: i === 0 ? "image/jpeg" : "image/jpeg" })),
        ],
      }],
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
    });
    const file = result.files?.find((f) => f.mediaType?.startsWith("image/"));
    return { bytes: file?.uint8Array ?? new Uint8Array(), mediaType: file?.mediaType || "image/png" };
  }
  const result = await generateImage({
    model,
    prompt: { text: CREW_AVATAR_PROMPT, images },
    aspectRatio: "1:1",
    n: 1,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
  });
  const image = result.image;
  const bytes = image?.uint8Array?.length
    ? image.uint8Array
    : image?.base64
      ? new Uint8Array(Buffer.from(image.base64, "base64"))
      : new Uint8Array();
  return { bytes, mediaType: image?.mediaType || "image/png" };
}

/** Generate one illustrated avatar from a photo. Throws when every model fails. */
export const generateCrewAvatar: CrewAvatarGenerator = async (photo) => {
  assertAiGatewayConfigured();
  const styles = await loadCrewAvatarStyleReferences().catch(() => [] as Uint8Array[]);
  const images = [photo.bytes, ...styles];
  const attempts: Array<{ model: string; error: string }> = [];
  const started = Date.now();
  let lastError: unknown;
  for (const model of crewAvatarModels()) {
    try {
      const out = await callAvatarModel(model, images);
      const bytes = out.bytes;
      if (!bytes.length) throw new Error("AI Gateway returned no image bytes");
      return {
        bytes,
        mediaType: out.mediaType || "image/png",
        model,
        latencyMs: Date.now() - started,
        attempts,
      };
    } catch (error) {
      lastError = error;
      attempts.push({ model, error: sanitizeErrorMessage(error) });
    }
  }
  throw new Error(`Avatar generation failed after ${attempts.length} attempt(s): ${sanitizeErrorMessage(lastError)}`);
};
