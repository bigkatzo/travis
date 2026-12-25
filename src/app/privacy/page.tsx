import Link from "next/link";
import type { Metadata } from "next";
import { Voyager } from "@/components/voyager/Voyager";

export const metadata: Metadata = {
  title: "Privacy",
  description: "Travis privacy policy. How we handle trip and account data.",
  alternates: { canonical: "/privacy" },
  robots: { index: true, follow: true },
};

export default function PrivacyPage() {
  return (
    <main className="min-h-dvh bg-[#F6F5EF] px-5 py-12 text-[#0B1215] sm:px-8">
      <div className="mx-auto max-w-2xl">
        <Link href="/" className="inline-flex items-center gap-2.5">
          <Voyager size={28} expression="idle" pose="hover" color="#19C76B" animate={false} />
          <span className="font-display text-lg font-bold tracking-tight">Travis</span>
        </Link>
        <h1 className="mt-10 font-display text-3xl font-bold tracking-tight sm:text-4xl">
          Privacy
        </h1>
        <p className="mt-4 text-base leading-relaxed text-[#4B5563]">
          Travis uses the information you and your co-travelers share (trip preferences,
          votes, and bookings) only to plan and run your trips. We do not sell personal
          data. Contact us if you need a copy or deletion of your account data.
        </p>
        <p className="mt-8 text-sm text-[#6B7280]">
          <Link href="/" className="font-semibold text-[#0B1215] underline-offset-2 hover:underline">
            ← Back home
          </Link>
        </p>
      </div>
    </main>
  );
}
