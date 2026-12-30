import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Madrid demo",
  description: "Try the Travis Madrid demo trip.",
};

/** Public Madrid demo. Opens without login; visitor changes stay in their browser. */
export default function MadridDemoPage() {
  return (
    <iframe
      src="/plan/index.html?trip=rafa-maia-madrid-2027&demo=local"
      title="Madrid demo trip"
      className="fixed inset-0 h-[100dvh] w-full border-0 bg-[#F6F5EF]"
      allow="clipboard-write"
    />
  );
}
