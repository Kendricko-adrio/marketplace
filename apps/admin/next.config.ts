import type { NextConfig } from "next";
import { config } from "dotenv";

const isStandardE2e = process.env.E2E_STANDARD_ISOLATED === "true";
const isMockE2e = !isStandardE2e && process.env.E2E_PROVIDER_MOCKS === "true";

// Load shared root .env first, then app-local .env.local overrides.
config({ path: "../../.env" });
// Isolated E2E runs supply loopback URLs; preserve those explicit overrides.
config({ path: ".env.local", override: !isStandardE2e && !isMockE2e });

const storeUrl = process.env.NEXT_PUBLIC_STORE_URL || "http://localhost:3000";
let storeHost = "";
try {
  storeHost = new URL(storeUrl).hostname;
} catch {
  storeHost = "localhost";
}

const nextConfig: NextConfig = {
  output: "standalone",
  // Isolasi E2E standar (.next/standard) dan mock (.next/mock) dari dev server.
  distDir: isStandardE2e
    ? ".next/standard"
    : isMockE2e
      ? ".next/mock"
      : ".next",
  transpilePackages: ["@marketplace/ui"],
  images: {
    remotePatterns: [
      { protocol: "http", hostname: storeHost },
      { protocol: "https", hostname: storeHost },
    ],
    unoptimized: true,
  },
};

export default nextConfig;
