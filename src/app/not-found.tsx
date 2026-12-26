import type { Metadata } from "next";
import Link from "next/link";
import { Voyager } from "@/components/voyager/Voyager";

export const metadata: Metadata = {
  title: "Not found",
  description: "This Travis page does not exist.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#F6F5EF] px-5 text-center text-[#0B1215]">
      <Voyager size={64} expression="idle" pose="hover" color="#19C76B" animate={false} />
      <h1 className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
        Page not found
      </h1>
      <p className="max-w-sm text-sm text-[#0B1215]/70">
        That link does not match a Travis trip or page.
      </p>
      <Link
        href="/"
        className="mt-2 rounded-full bg-[#19C76B] px-5 py-2.5 text-sm font-bold text-white"
      >
        Back to Travis
      </Link>
    </main>
  );
}
