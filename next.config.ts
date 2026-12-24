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
  async redirects() {
    return [
      { source: "/plan", destination: "/plan/index.html", permanent: false },
      { source: "/plan/", destination: "/plan/index.html", permanent: false },
    ];
  },
};

export default nextConfig;
