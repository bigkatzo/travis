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
  // `/t/:code` is rewritten in middleware (bots still hit App Router for OG).
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/plan", destination: "/plan/index.html" },
        { source: "/plan/", destination: "/plan/index.html" },
      ],
    };
  },
};

export default nextConfig;
