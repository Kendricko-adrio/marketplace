import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { config } from "dotenv";

export default function nextConfig(phase: string): NextConfig {
  // Load shared root .env first, then app-local .env.local overrides. Derive
  // NODE_ENV from Next's phase afterwards: dotenv must never turn `next dev`
  // into a live-write production runtime.
  const isStandardE2e = process.env.E2E_STANDARD_ISOLATED === "true";
  const isMockE2e = !isStandardE2e && process.env.E2E_PROVIDER_MOCKS === "true";

  config({ path: "../../.env" });
  // Isolated E2E runs supply loopback URLs; app-local defaults must not stomp them.
  config({ path: ".env.local", override: !isStandardE2e && !isMockE2e });
  Reflect.set(
    process.env,
    "NODE_ENV",
    phase === PHASE_DEVELOPMENT_SERVER ? "development" : "production"
  );

  return {
    output: "standalone",
    // Isolasi E2E standar (.next/standard) dan mock (.next/mock) dari dev server.
    distDir: isStandardE2e
      ? ".next/standard"
      : isMockE2e
        ? ".next/mock"
        : ".next",
    transpilePackages: ["@marketplace/ui"],
    images: {
      unoptimized: true,
    },
  };
}
