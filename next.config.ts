import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Style references for traveler avatars are read from disk inside the function.
  outputFileTracingIncludes: {
    "/api/maps/library/[file]": [
      "./node_modules/mapbox-gl/dist/mapbox-gl.js",
      "./node_modules/mapbox-gl/dist/mapbox-gl.css",
    ],
    "/api/trips/[slug]/crew/[memberId]/photo": ["./public/plan/avatars/**"],
  },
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
  // `/t/:code` (+ explore/plan/tab/votes) is rewritten in proxy.ts (bots still hit App Router for OG).
  async rewrites() {
    return {
      beforeFiles: [
        // Legacy `/plan?trip=` bookmarks still resolve inside the workspace.
        { source: "/plan", has: [{ type: "query", key: "trip" }], destination: "/plan/index.html" },
        // One home for the Madrid demo.
        { source: "/demo/madrid", destination: "/plan/index.html" },
        { source: "/demo/madrid/:section(explore|plan|tab|votes)", destination: "/plan/index.html" },
        // Companion screens nested under the Madrid demo.
        { source: "/demo/madrid/map", destination: "/map?trip=rafa-maia-madrid-2027" },
        { source: "/demo/madrid/keys", destination: "/keys?trip=rafa-maia-madrid-2027" },
        { source: "/demo/madrid/wallet", destination: "/wallet?trip=rafa-maia-madrid-2027" },
        // Companion screens nested under a live trip: /t/<code>/map|keys|wallet.
        { source: "/t/:code/map", destination: "/map?trip=:code" },
        { source: "/t/:code/keys", destination: "/keys?trip=:code" },
        { source: "/t/:code/wallet", destination: "/wallet?trip=:code" },
        // Always serve the canonical Travis mark (never a stale default).
        { source: "/plan/favicon.ico", destination: "/favicon.ico" },
        { source: "/plan/favicon-32.png", destination: "/favicon-32x32.png" },
        { source: "/plan/apple-touch-icon.png", destination: "/apple-touch-icon.png" },
      ],
    };
  },
  async redirects() {
    return [
      { source: "/demo", destination: "/demo/madrid", permanent: false },
      { source: "/plan", missing: [{ type: "query", key: "trip" }], destination: "/demo/madrid", permanent: false },
      { source: "/plan/:section(explore|plan|tab|votes)", destination: "/demo/madrid/:section", permanent: false },
      // Old flat companion URLs move under the trip they belong to.
      { source: "/map", has: [{ type: "query", key: "trip", value: "(?<trip>[A-Za-z0-9_-]+)" }], destination: "/t/:trip/map", permanent: true },
      { source: "/keys", has: [{ type: "query", key: "trip", value: "(?<trip>[A-Za-z0-9_-]+)" }], destination: "/t/:trip/keys", permanent: true },
      { source: "/wallet", has: [{ type: "query", key: "trip", value: "(?<trip>[A-Za-z0-9_-]+)" }], destination: "/t/:trip/wallet", permanent: true },
      { source: "/map", missing: [{ type: "query", key: "trip" }], destination: "/demo/madrid/map", permanent: true },
      { source: "/keys", missing: [{ type: "query", key: "trip" }], destination: "/demo/madrid/keys", permanent: true },
      { source: "/wallet", missing: [{ type: "query", key: "trip" }], destination: "/demo/madrid/wallet", permanent: true },
      { source: "/plan/index.html", missing: [{ type: "query", key: "trip" }], destination: "/demo/madrid", permanent: true },
    ];
  },
  async headers() {
    // Short cache on bare /favicon.ico so browsers drop a cached Next.js "N".
    const faviconHeaders = [
      {
        key: "Cache-Control",
        value: "public, max-age=86400, must-revalidate",
      },
    ];
    // Static media under /plan and /public — long-lived with SWR; HTML/JS stay short.
    const assetCache = [
      {
        key: "Cache-Control",
        value: "public, max-age=86400, stale-while-revalidate=604800",
      },
    ];
    const htmlCache = [
      {
        key: "Cache-Control",
        value: "public, max-age=0, must-revalidate",
      },
    ];
    const scriptCache = [
      {
        key: "Cache-Control",
        value: "public, max-age=0, must-revalidate",
      },
    ];
    // Production security headers. frame-ancestors 'self' + SAMEORIGIN so the
    // Captain workspace can embed same-origin /plan while still blocking
    // cross-origin framing. Broader CSP script/style allowlists stay out so
    // Stripe Elements, Mapbox, Google Maps, and Supabase assets keep working.
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      {
        key: "Content-Security-Policy",
        value: "frame-ancestors 'self'",
      },
      {
        key: "Referrer-Policy",
        value: "strict-origin-when-cross-origin",
      },
      {
        key: "Permissions-Policy",
        value:
          "camera=(), microphone=(), geolocation=(self), payment=(self), usb=(), interest-cohort=()",
      },
      {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      },
    ];
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/favicon.ico", headers: faviconHeaders },
      { source: "/favicon.svg", headers: faviconHeaders },
      { source: "/icon.svg", headers: faviconHeaders },
      { source: "/favicon-16x16.png", headers: faviconHeaders },
      { source: "/favicon-32x32.png", headers: faviconHeaders },
      { source: "/apple-touch-icon.png", headers: faviconHeaders },
      { source: "/plan/favicon.ico", headers: faviconHeaders },
      { source: "/plan/index.html", headers: htmlCache },
      { source: "/plan", headers: htmlCache },
      { source: "/demo/madrid", headers: htmlCache },
      { source: "/demo/madrid/:section(explore|plan|tab|votes)", headers: htmlCache },
      { source: "/plan/explore", headers: htmlCache },
      { source: "/plan/plan", headers: htmlCache },
      { source: "/plan/tab", headers: htmlCache },
      { source: "/plan/votes", headers: htmlCache },
      { source: "/plan/:path*.html", headers: htmlCache },
      { source: "/plan/:path*.js", headers: scriptCache },
      { source: "/plan/:path*.css", headers: scriptCache },
      { source: "/plan/:path*.png", headers: assetCache },
      { source: "/plan/:path*.jpg", headers: assetCache },
      { source: "/plan/:path*.jpeg", headers: assetCache },
      { source: "/plan/:path*.webp", headers: assetCache },
      { source: "/plan/:path*.svg", headers: assetCache },
      { source: "/plan/:path*.woff2", headers: assetCache },
      { source: "/plan/:path*.woff", headers: assetCache },
      { source: "/:path*.png", headers: assetCache },
      { source: "/:path*.jpg", headers: assetCache },
      { source: "/:path*.jpeg", headers: assetCache },
      { source: "/:path*.webp", headers: assetCache },
      { source: "/:path*.svg", headers: assetCache },
      { source: "/:path*.woff2", headers: assetCache },
    ];
  },
};

export default nextConfig;
