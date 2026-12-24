import type { Metadata, Viewport } from "next";
import { Nunito, Sora } from "next/font/google";
import { DemoStoreProvider } from "@/lib/demo-store";
import { GlassSurfaceProvider } from "@/components/liquid-glass";
import "./globals.css";

const sora = Sora({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

const nunito = Nunito({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: {
    default: "Travis — Travel, made multiplayer",
    template: "%s · Travis",
  },
  description:
    "Everyone on the same wavelength. Round up the crew, plan together, and keep the tab — Travis is group travel planning that actually works.",
  applicationName: "Travis",
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/brand/app-icons/favicon.svg", type: "image/svg+xml" },
      { url: "/brand/app-icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/app-icons/favicon-16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/brand/app-icons/apple-touch-icon-180.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    siteName: "Travis",
    title: "Travis — Travel, made multiplayer",
    description: "Everyone on the same wavelength.",
    images: [{ url: "/brand/social/og-image.svg", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Travis — Travel, made multiplayer",
    description: "Everyone on the same wavelength.",
    images: ["/brand/social/og-image.svg"],
  },
  appleWebApp: {
    title: "Travis",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: "#19C76B",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sora.variable} ${nunito.variable} h-full`}>
      <body className="min-h-full flex flex-col font-[family-name:var(--font-body)]">
        <GlassSurfaceProvider surface="liquid">
          <DemoStoreProvider>{children}</DemoStoreProvider>
        </GlassSurfaceProvider>
      </body>
    </html>
  );
}
