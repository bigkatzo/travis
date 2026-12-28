import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const generateImage = vi.fn();

vi.mock("ai", async () => {
  const actual = await vi.importActual<typeof import("ai")>("ai");
  return {
    ...actual,
    generateImage: (...args: unknown[]) => generateImage(...args),
  };
});

describe("3-tier generative image router", () => {
  beforeEach(() => {
    vi.resetModules();
    generateImage.mockReset();
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.VERCEL_OIDC_TOKEN;
    delete process.env.VERCEL;
    delete process.env.TRAVIS_IMAGE_MODEL_COVER;
    delete process.env.TRAVIS_COVER_IMAGE_MODEL;
    delete process.env.TRAVIS_IMAGE_MODEL_ILLUSTRATION;
    delete process.env.TRAVIS_ILLUSTRATION_IMAGE_MODEL;
    delete process.env.TRAVIS_IMAGE_MODEL_STYLE_LOCKED;
    delete process.env.TRAVIS_STYLE_LOCKED_IMAGE_MODEL;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("resolves live-verified default model chains per tier", async () => {
    const { resolveImageTierModels, IMAGE_TIER_DEFAULTS } = await import(
      "@/lib/ai/image-router"
    );

    expect(resolveImageTierModels("cover")).toEqual([
      "bfl/flux-3.1-image",
      "bfl/flux-3-image-klein",
      "meta/muse-image-2.0",
    ]);
    expect(resolveImageTierModels("illustration")).toEqual([
      "recraft/recraft-v4.1-flash-v2",
      "bfl/flux-3-image-klein",
    ]);
    expect(resolveImageTierModels("style_locked")).toEqual([
      "minimax/minimax-h3-image",
      "bytedance/seedream-5.5",
    ]);

    expect(IMAGE_TIER_DEFAULTS.cover.primary).toBe("bfl/flux-3.1-image");
    expect(IMAGE_TIER_DEFAULTS.cover.providerOptions?.blackForestLabs).toEqual({
      quality: "fast",
      outputFormat: "webp",
    });
  });

  it("honors env overrides and keeps default primary in the fallback chain", async () => {
    process.env.TRAVIS_IMAGE_MODEL_COVER = "meta/muse-image-2.0";
    process.env.TRAVIS_IMAGE_MODEL_ILLUSTRATION = "bfl/flux-3-image-klein";

    const { resolveImageTierModels } = await import("@/lib/ai/image-router");

    expect(resolveImageTierModels("cover")[0]).toBe("meta/muse-image-2.0");
    expect(resolveImageTierModels("cover")).toContain("bfl/flux-3.1-image");
    expect(resolveImageTierModels("illustration")[0]).toBe("bfl/flux-3-image-klein");
  });

  it("buildTripCoverPrompt is warm editorial art direction with zero em dashes", async () => {
    const { buildTripCoverPrompt } = await import("@/lib/ai/image-router");
    const prompt = buildTripCoverPrompt({
      destination: "Lisbon",
      title: "Coast weekend",
      occasion: "friends trip",
      travelerCount: 4,
    });

    expect(prompt).toContain("Lisbon");
    expect(prompt).toContain("Coast weekend");
    expect(prompt).toContain("#F6F5EF");
    expect(prompt).toContain("#073B30");
    expect(prompt).toMatch(/Kinfolk|Cereal/i);
    expect(prompt).toMatch(/No logos|no watermarks|no typography/i);
    expect(prompt).not.toContain("—");
    expect(prompt).toMatch(/Never depict a specific hotel room/i);
  });

  it("truthfulness guard rejects fake hotel / restaurant photo requests", async () => {
    const { assertImageTruthfulness, ImageTruthfulnessError } = await import(
      "@/lib/ai/image-router"
    );

    expect(() =>
      assertImageTruthfulness({
        assetPurpose: "trip_cover",
        prompt: "Photorealistic hotel room interior at the Marriott Lisbon",
      }),
    ).toThrow(ImageTruthfulnessError);

    expect(() =>
      assertImageTruthfulness({
        assetPurpose: "custom_activity",
        prompt: "Realistic photo of restaurant dining room at Four Seasons",
      }),
    ).toThrow(ImageTruthfulnessError);

    expect(() =>
      assertImageTruthfulness({
        assetPurpose: "og_card",
        prompt: "Warm sunlit travel editorial of Lisbon waterfront at golden hour",
      }),
    ).not.toThrow();
  });

  it("requires a known assetPurpose", async () => {
    const { assertImageTruthfulness, ImageTruthfulnessError, isAssetPurpose } =
      await import("@/lib/ai/image-router");

    expect(isAssetPurpose("trip_cover")).toBe(true);
    expect(isAssetPurpose("hotel_photo")).toBe(false);

    expect(() =>
      assertImageTruthfulness({
        // @ts-expect-error intentional invalid purpose
        assetPurpose: "hotel_photo",
        prompt: "anything",
      }),
    ).toThrow(ImageTruthfulnessError);
  });

  it("sequentially falls back across image models and records sanitized attempts", async () => {
    process.env.AI_GATEWAY_API_KEY = "test-key";

    generateImage
      .mockRejectedValueOnce(new Error("403 model denied api_key=sk-secret-value"))
      .mockRejectedValueOnce(new Error("429 rate limited"))
      .mockResolvedValueOnce({
        image: {
          base64: Buffer.from("fake-png").toString("base64"),
          uint8Array: Uint8Array.from(Buffer.from("fake-png")),
          mediaType: "image/webp",
        },
        images: [],
      });

    const { generateTravisImage } = await import("@/lib/ai/image-router");
    const result = await generateTravisImage({
      prompt: "Warm sunlit travel editorial of Lisbon hills at golden hour",
      assetPurpose: "trip_cover",
      tier: "cover",
    });

    expect(result.tier).toBe("cover");
    expect(result.model).toBe("meta/muse-image-2.0");
    expect(result.mediaType).toBe("image/webp");
    expect(result.assetPurpose).toBe("trip_cover");
    expect(result.attempts).toHaveLength(2);
    expect(result.attempts[0]?.error).not.toContain("sk-secret-value");
    expect(result.attempts[0]?.error).toContain("[redacted]");

    expect(generateImage).toHaveBeenCalledTimes(3);
    const firstCall = generateImage.mock.calls[0]?.[0] as {
      model: string;
      aspectRatio?: string;
      providerOptions?: {
        gateway?: { models?: string[] };
        blackForestLabs?: { quality?: string };
      };
    };
    expect(firstCall.model).toBe("bfl/flux-3.1-image");
    expect(firstCall.aspectRatio).toBe("16:9");
    expect(firstCall.providerOptions?.blackForestLabs?.quality).toBe("fast");
    expect(firstCall.providerOptions?.gateway?.models).toEqual([
      "bfl/flux-3-image-klein",
      "meta/muse-image-2.0",
    ]);
  });

  it("throws after every model in the tier chain fails", async () => {
    process.env.AI_GATEWAY_API_KEY = "test-key";
    generateImage.mockRejectedValue(new Error("503 upstream"));

    const { generateTravisImage } = await import("@/lib/ai/image-router");
    await expect(
      generateTravisImage({
        prompt: "Editorial illustration of a packing list on canvas paper",
        assetPurpose: "editorial_illustration",
        tier: "illustration",
      }),
    ).rejects.toThrow(/All illustration image tier models failed/);
    expect(generateImage).toHaveBeenCalledTimes(2);
  });
});
