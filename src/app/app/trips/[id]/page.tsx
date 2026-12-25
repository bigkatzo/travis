import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NOINDEX_ROBOTS } from "@/lib/seo";

type Props = { params: Promise<{ id: string }> };

export const metadata: Metadata = {
  title: "Trip",
  description: "Shared trip workspace in Travis.",
  robots: NOINDEX_ROBOTS,
};

/** `/app/trips/<id>` is retired as the primary destination; plan is the trip screen. */
export default async function TripRoutePage({ params }: Props) {
  const { id } = await params;
  redirect(`/plan?trip=${encodeURIComponent(id)}`);
}
