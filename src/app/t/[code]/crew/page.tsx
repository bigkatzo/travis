import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { isDatabaseConfigured } from "@/db";
import { loadShareLink } from "@/lib/trips/resolve-share-page";
import { CrewLaterClient } from "./crew-later-client";

async function CrewGate({ params }: { params: Promise<{ code: string }> }) {
  await connection();
  const { code } = await params;
  if (!isDatabaseConfigured()) notFound();
  const link = await loadShareLink(code);
  if (link.kind !== "trip") notFound();
  return <CrewLaterClient slug={link.trip.slug} title={link.trip.title} />;
}

export default function CrewPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense fallback={null}>
      <CrewGate params={params} />
    </Suspense>
  );
}
