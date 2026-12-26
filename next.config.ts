import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // beforeFiles so /plan wins over the public/plan directory trailing-slash hop.
  // `/t/:code` is rewritten in proxy.ts (bots still hit App Router for OG).
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/plan", destination: "/plan/index.html" },
        { source: "/plan/", destination: "/plan/index.html" },
        // Always serve the canonical Travis Voyager mark (never a stale default).
        { source: "/plan/favicon.ico", destination: "/favicon.ico" },
        { source: "/plan/favicon-32.png", destination: "/favicon-32x32.png" },
        { source: "/plan/apple-touch-icon.png", destination: "/apple-touch-icon.png" },
      ],
    };
  },
  async headers() {
    // Short cache on bare /favicon.ico so browsers drop a cached Next.js "N".
    const faviconHeaders = [
      {
        key: "Cache-Control",
        value: "public, max-age=86400, must-revalidate",
      },
    ];
    return [
      { source: "/favicon.ico", headers: faviconHeaders },
      { source: "/favicon.svg", headers: faviconHeaders },
      { source: "/icon.svg", headers: faviconHeaders },
      { source: "/favicon-16x16.png", headers: faviconHeaders },
      { source: "/favicon-32x32.png", headers: faviconHeaders },
      { source: "/apple-touch-icon.png", headers: faviconHeaders },
      { source: "/plan/favicon.ico", headers: faviconHeaders },
    ];
  },
};

export default nextConfig;
