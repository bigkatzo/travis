import type { Metadata, Viewport } from "next";
import { Nunito, Sora } from "next/font/google";
import { DemoStoreProvider } from "@/lib/demo-store";
import { GlassSurfaceProvider } from "@/components/liquid-glass";
import { ThemeSync } from "@/components/ThemeSync";
import { BodyScrollLockObserver } from "@/components/BodyScrollLockObserver";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import {
  ICON_CACHE_BUST,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
} from "@/lib/seo";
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
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  category: "travel",
  keywords: SITE_KEYWORDS,
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  icons: {
    icon: [
      { url: `/favicon.ico?${ICON_CACHE_BUST}`, sizes: "any" },
      { url: `/icon.svg?${ICON_CACHE_BUST}`, type: "image/svg+xml" },
      {
        url: `/favicon-32x32.png?${ICON_CACHE_BUST}`,
        sizes: "32x32",
        type: "image/png",
      },
      {
        url: `/favicon-16x16.png?${ICON_CACHE_BUST}`,
        sizes: "16x16",
        type: "image/png",
      },
    ],
    shortcut: `/favicon.ico?${ICON_CACHE_BUST}`,
    apple: [
      {
        url: `/apple-touch-icon.png?${ICON_CACHE_BUST}`,
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  appleWebApp: {
    title: SITE_NAME,
    statusBarStyle: "default",
    capable: true,
  },
  other: {
    "color-scheme": "light dark",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#19C76B" },
    { media: "(prefers-color-scheme: dark)", color: "#073B30" },
  ],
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
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/map-history.js" async />
        <BodyScrollLockObserver />
        <GlassSurfaceProvider surface="liquid">
          <DemoStoreProvider>{children}</DemoStoreProvider>
        </GlassSurfaceProvider>
      </body>
    </html>
  );
}
