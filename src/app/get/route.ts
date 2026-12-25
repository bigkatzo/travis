import { NextResponse } from "next/server";
import {
  WEB_APP_URL,
  detectGetPlatform,
  resolveStoreUrl,
} from "@/lib/get-app";

/**
 * Smart /get redirect from the landing QR + share links.
 *
 * - iOS → App Store (`NEXT_PUBLIC_IOS_APP_STORE_URL` or placeholder in get-app.ts)
 * - Android → Play Store (`NEXT_PUBLIC_ANDROID_PLAY_STORE_URL` or placeholder)
 * - Desktop / other → web app (`/app`)
 */
export function GET(request: Request) {
  const ua = request.headers.get("user-agent") || "";
  const platform = detectGetPlatform(ua);
  const origin = new URL(request.url).origin;

  if (platform === "ios" || platform === "android") {
    return NextResponse.redirect(resolveStoreUrl(platform), 302);
  }

  return NextResponse.redirect(new URL(WEB_APP_URL, origin), 302);
}
