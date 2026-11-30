import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen is per-person and live, so we use plain dynamic rendering
  // instead of Cache Components.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
};

export default nextConfig;
