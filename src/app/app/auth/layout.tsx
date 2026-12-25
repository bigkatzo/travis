import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Travis to plan trips with friends.",
  robots: NOINDEX_ROBOTS,
  alternates: { canonical: "/app/auth" },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
