/**
 * Smart /get download targets — swap live store URLs via env (1-line each).
 * Fallback placeholders keep redirects valid until App Store / Play links land.
 */
export const TRAVIS_GET_URL = "https://travis.run/get";

/** Live App Store URL — set NEXT_PUBLIC_IOS_APP_STORE_URL in env when ready. */
export const IOS_APP_STORE_URL =
  process.env.NEXT_PUBLIC_IOS_APP_STORE_URL?.trim() ||
  "https://apps.apple.com/app/travis";

/** Live Play Store URL — set NEXT_PUBLIC_ANDROID_PLAY_STORE_URL in env when ready. */
export const ANDROID_PLAY_STORE_URL =
  process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL?.trim() ||
  "https://play.google.com/store/apps/details?id=run.travis.app";

export const WEB_APP_URL = "/app";

export type GetPlatform = "ios" | "android" | "desktop";

export function detectGetPlatform(userAgent: string): GetPlatform {
  const ua = userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

/** Prefer store deep-links when env is set; otherwise still return fallback store URLs. */
export function resolveStoreUrl(platform: Exclude<GetPlatform, "desktop">): string {
  return platform === "ios" ? IOS_APP_STORE_URL : ANDROID_PLAY_STORE_URL;
}

export function hasLiveStoreUrl(platform: Exclude<GetPlatform, "desktop">): boolean {
  if (platform === "ios") return Boolean(process.env.NEXT_PUBLIC_IOS_APP_STORE_URL?.trim());
  return Boolean(process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL?.trim());
}
