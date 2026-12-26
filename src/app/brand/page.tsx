import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Brand",
  description: "Travis brand kit — Voyager mark, colors, and app icons.",
  robots: { index: false, follow: false },
  alternates: { canonical: "/brand" },
};

/** Brand asset preview lives as a static HTML page under public/. */
export default function BrandPage() {
  redirect("/brand/preview/index.html");
}
