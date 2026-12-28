import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("travis-assets storage helper", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.resetModules();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.TRAVIS_ASSETS_BUCKET;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.clearAllMocks();
  });

  it("reports unconfigured when service role or URL is missing", async () => {
    const { isTravisAssetsConfigured, uploadTravisAsset, publicAssetUrl } =
      await import("@/lib/media/storage");

    expect(isTravisAssetsConfigured()).toBe(false);
    expect(publicAssetUrl("trips/abc/cover.webp")).toBeNull();

    const result = await uploadTravisAsset({
      path: "trips/abc/cover.webp",
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "image/webp",
    });
    expect(result).toEqual({
      ok: false,
      skipped: true,
      reason: "storage_unconfigured",
    });
  });

  it("builds public CDN URLs and trip cover object paths", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";

    const {
      isTravisAssetsConfigured,
      publicAssetUrl,
      tripCoverObjectPath,
      TRAVIS_ASSETS_BUCKET,
    } = await import("@/lib/media/storage");

    expect(isTravisAssetsConfigured()).toBe(true);
    expect(TRAVIS_ASSETS_BUCKET).toBe("travis-assets");
    expect(tripCoverObjectPath("Lisbon!!")).toBe("trips/lisbon/cover.webp");
    expect(publicAssetUrl("trips/lisbon/cover.webp")).toBe(
      "https://example.supabase.co/storage/v1/object/public/travis-assets/trips/lisbon/cover.webp",
    );
  });

  it("uploads via Storage REST API and returns the permanent public URL", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co/";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-secret";

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => "",
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { uploadTripCoverAsset } = await import("@/lib/media/storage");
    const result = await uploadTripCoverAsset({
      tripSlug: "mad-xyz",
      bytes: Uint8Array.from([9, 8, 7]),
      contentType: "image/webp",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.publicUrl).toBe(
      "https://example.supabase.co/storage/v1/object/public/travis-assets/trips/mad-xyz/cover.webp",
    );
    expect(result.path).toBe("trips/mad-xyz/cover.webp");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://example.supabase.co/storage/v1/object/travis-assets/trips/mad-xyz/cover.webp",
    );
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer service-role-secret",
    );
    expect((init.headers as Record<string, string>)["x-upsert"]).toBe("true");
  });

  it("returns skipped upload_failed without throwing on HTTP errors", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => "forbidden bucket",
    }) as unknown as typeof fetch;

    const { uploadTravisAsset } = await import("@/lib/media/storage");
    const result = await uploadTravisAsset({
      path: "trips/x/cover.png",
      bytes: new Uint8Array([1]),
      contentType: "image/png",
    });

    expect(result).toMatchObject({
      ok: false,
      skipped: true,
      reason: "upload_failed",
    });
  });
});

describe("trip cover metadata helpers", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("reads camelCase and snake_case cover fields from trip metadata", async () => {
    const { readTripCoverMeta, hasCachedAiCover } = await import(
      "@/lib/media/trip-cover"
    );

    expect(
      readTripCoverMeta({
        coverImageUrl: "https://cdn.example/cover.webp",
        coverSource: "ai_generated",
      }).coverImageUrl,
    ).toBe("https://cdn.example/cover.webp");

    expect(
      readTripCoverMeta({
        cover_image_url: "https://cdn.example/cover2.webp",
      }).coverImageUrl,
    ).toBe("https://cdn.example/cover2.webp");

    expect(
      hasCachedAiCover({
        coverImageUrl: "https://cdn.example/cover.webp",
        coverSource: "ai_generated",
      }),
    ).toBe(true);

    expect(
      hasCachedAiCover({
        coverImageUrl: "/images/trips/destination-plaza.jpg",
      }),
    ).toBe(false);

    expect(hasCachedAiCover({ coverImageUrl: null })).toBe(false);
  });
});
