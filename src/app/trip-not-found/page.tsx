import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Trip not found",
  robots: NOINDEX_ROBOTS,
};

/** Rewrite target for unknown /t/<code> links. notFound() at prerender keeps the 404 status. */
export default function TripNotFoundPage() {
  notFound();
}
