import Link from "next/link";
import type { Metadata } from "next";
import { TripContextGate, type TripSearchParams } from "@/components/trip-companion/TripContextGate";
import { TripLegalBackLink, TripLegalHeaderMenu } from "@/components/trip-companion/TripSubpageNav";
import { Travis } from "@/components/travis/Travis";

export const metadata: Metadata = {
  title: "Privacy",
  description: "Travis privacy policy. How we handle trip and account data.",
  alternates: { canonical: "/privacy" },
  robots: { index: true, follow: true },
};

export default function PrivacyPage({ searchParams }: { searchParams: TripSearchParams }) {
  return (
    <TripContextGate searchParams={searchParams}>
      <PrivacyContent />
    </TripContextGate>
  );
}

function PrivacyContent() {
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
          Privacy
        </h1>
        <p className="mt-4 text-base leading-relaxed text-[#4B5563]">
          Travis uses the information you and your co-travelers share (trip preferences,
          votes, and bookings) only to plan and run your trips. We do not sell personal
          data. Contact us if you need a copy or deletion of your account data.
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
