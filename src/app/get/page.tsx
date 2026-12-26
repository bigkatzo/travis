import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import { GetAppRedirect } from "./redirect-client";

/**
 * Smart /get download landing from the marketing QR + share links.
 * Serves Travis favicons + tab title, then client-redirects to the
 * store (iOS/Android) or /app (desktop).
 */
export const metadata: Metadata = {
  title: { absolute: "Get Travis" },
  description: "Download Travis or open the web app to plan trips with friends.",
  robots: NOINDEX_ROBOTS,
  alternates: { canonical: "/get" },
};

export default function GetTravisPage() {
  return <GetAppRedirect />;
}
