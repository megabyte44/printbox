import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ["@electric-sql/pglite"],
  // Lets a second server (e.g. e2e on another port) use its own build dir without touching the main dev server's.
  // Isolated runs (e2e/build) must not rewrite tsconfig.json or type-check another server's .next output.
  typescript: { tsconfigPath: process.env.NEXT_TSCONFIG ?? "tsconfig.json" },
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
};

export default nextConfig;
