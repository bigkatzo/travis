import type { Metadata, Viewport } from "next";
import { Nunito, Sora } from "next/font/google";
import { DemoStoreProvider } from "@/lib/demo-store";
import { GlassSurfaceProvider } from "@/components/liquid-glass";
import { ThemeSync } from "@/components/ThemeSync";
import { BodyScrollLockObserver } from "@/components/BodyScrollLockObserver";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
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

const siteUrl = "https://travis.run";
const title = "Travis — Travel, made multiplayer";
const description =
  "Start trip, invite friends, the group votes — Travis is travel, made multiplayer.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: title,
    template: "%s · Travis",
  },
  description,
  applicationName: "Travis",
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: siteUrl,
    siteName: "Travis",
    title,
    description,
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Travis — Travel, made multiplayer",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: ["/og-image.png"],
  },
  appleWebApp: {
    title: "Travis",
    statusBarStyle: "default",
  },
  other: {
    "color-scheme": "light dark",
  },
};

export const viewport: Viewport = {
  themeColor: "#073B30",
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${sora.variable} ${nunito.variable} h-full`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col font-[family-name:var(--font-body)]">
        <ThemeSync />
        <BodyScrollLockObserver />
        <GlassSurfaceProvider surface="liquid">
          <DemoStoreProvider>{children}</DemoStoreProvider>
        </GlassSurfaceProvider>
      </body>
    </html>
  );
}
