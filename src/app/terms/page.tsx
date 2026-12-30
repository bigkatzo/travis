import Link from "next/link";
import type { Metadata } from "next";
import { TripContextGate, type TripSearchParams } from "@/components/trip-companion/TripContextGate";
import { TripLegalBackLink, TripLegalHeaderMenu } from "@/components/trip-companion/TripSubpageNav";
import { Travis } from "@/components/travis/Travis";

export const metadata: Metadata = {
  title: "Terms",
  description: "Travis terms of use for the multiplayer group travel planner.",
  alternates: { canonical: "/terms" },
  robots: { index: true, follow: true },
};

export default function TermsPage({ searchParams }: { searchParams: TripSearchParams }) {
  return (
    <TripContextGate searchParams={searchParams}>
      <TermsContent />
    </TripContextGate>
  );
}

function TermsContent() {
  return (
    <main className="min-h-dvh bg-[#F6F5EF] px-5 py-12 text-[#0B1215] sm:px-8">
      <div className="mx-auto max-w-2xl">
        <TripLegalHeaderMenu
          brand={
            <>
          <Travis size={28} expression="idle" pose="hover" color="#19C76B" animate={false} />
          <span className="font-display text-lg font-bold tracking-tight">Travis</span>
            </>
          }
          fallback={
        <Link href="/" className="inline-flex items-center gap-2.5">
          <Travis size={28} expression="idle" pose="hover" color="#19C76B" animate={false} />
          <span className="font-display text-lg font-bold tracking-tight">Travis</span>
        </Link>
          }
        />
        <h1 className="mt-10 font-display text-3xl font-bold tracking-tight sm:text-4xl">
          Terms
        </h1>
        <p className="mt-4 text-base leading-relaxed text-[#4B5563]">
          By using Travis you agree to use the product for planning trips with people you
          invite, to respect booking and payment terms of third-party providers, and to keep
          shared trip content appropriate. Travis may update these terms as the product
          evolves.
        </p>
        <p className="mt-8 text-sm text-[#6B7280]">
          <TripLegalBackLink fallback={<Link href="/" className="font-semibold text-[#0B1215] underline-offset-2 hover:underline">
            ← Back home
          </Link>} />
        </p>
      </div>
    </main>
  );
}
