import { defineConfig, devices } from "@playwright/test";
import { AUTH } from "./e2e/config";
import {
  STANDARD_E2E_ORIGINS,
  STANDARD_E2E_PORTS,
} from "./e2e/support/standard-origins";

const IS_CI = !!process.env.CI;

/**
 * Playwright E2E configuration for the marketplace monorepo.
 *
 * - `setup` project logs in once per app and saves the session to
 *   `e2e/.auth/*.json` (see e2e/auth.setup.ts). The `store`/`admin` projects
 *   depend on it and load that session by default, so every test file starts
 *   authenticated. Login-flow specs opt out with
 *   `test.use({ storageState: { cookies: [], origins: [] } })`.
 * - `store` / `admin` projects scope test files to their own app + baseURL.
 * - Isolated standard E2E ports (3200 store, 3201 admin, 3202 fixture) with
 *   `reuseExistingServer: false` so local dev servers (3000/3001) and mock
 *   servers (3110-3112) are never reused or disrupted.
 */
export default defineConfig({
  testDir: "./e2e",
  // Spec mock hanya boleh dimuat oleh playwright.mock.config.ts.
  testIgnore: /-mock\.spec\.ts$/,
  outputDir: "playwright/results/default",
  fullyParallel: true,
  forbidOnly: IS_CI,
  retries: IS_CI ? 2 : 0,
  // Turbopack on Windows can contend on .next manifest renames with the host's
  // default 8 workers. Four still exercises parallel browser behavior without
  // turning compiler file locks into application failures.
  workers: IS_CI ? 1 : 4,
  reporter: IS_CI
    ? [["dot"], ["html", { outputFolder: "playwright/reports/default", open: "never" }]]
    : [["list"], ["html", { outputFolder: "playwright/reports/default", open: "on-failure" }]],
  use: {
    // Next.js dev servers compile on first request — allow for that.
    navigationTimeout: 60_000,
    actionTimeout: 15_000,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "setup",
      testDir: "./e2e",
      testMatch: /auth\.setup\.ts/,
      use: { baseURL: STANDARD_E2E_ORIGINS.store },
    },
    {
      name: "store",
      testDir: "./e2e/store",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STANDARD_E2E_ORIGINS.store,
        storageState: AUTH.store,
        extraHTTPHeaders: { "x-e2e-payment-mock": "true" },
      },
      dependencies: ["setup"],
    },
    {
      name: "admin",
      testDir: "./e2e/admin",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STANDARD_E2E_ORIGINS.admin,
        storageState: AUTH.admin,
      },
      dependencies: ["setup"],
    },
  ],
  webServer: [
    {
      command: "node --import tsx e2e/fixtures/jubelio/server.ts",
      url: `${STANDARD_E2E_ORIGINS.fixture}/health`,
      env: {
        JUBELIO_MOCK_HOST: "127.0.0.1",
        JUBELIO_MOCK_PORT: String(STANDARD_E2E_PORTS.fixture),
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `node ../../node_modules/next/dist/bin/next dev --port ${STANDARD_E2E_PORTS.store}`,
      cwd: "apps/store",
      url: STANDARD_E2E_ORIGINS.store,
      env: {
        E2E_STANDARD_ISOLATED: "true",
        BETTER_AUTH_URL: STANDARD_E2E_ORIGINS.store,
        NEXT_PUBLIC_APP_URL: STANDARD_E2E_ORIGINS.store,
        MIDTRANS_MOCK_API_BASE_URL: STANDARD_E2E_ORIGINS.fixture,
      },
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: `node ../../node_modules/next/dist/bin/next dev --port ${STANDARD_E2E_PORTS.admin}`,
      cwd: "apps/admin",
      url: STANDARD_E2E_ORIGINS.admin,
      env: {
        E2E_STANDARD_ISOLATED: "true",
        BETTER_AUTH_URL: STANDARD_E2E_ORIGINS.admin,
        NEXT_PUBLIC_APP_URL: STANDARD_E2E_ORIGINS.admin,
        NEXT_PUBLIC_STORE_URL: STANDARD_E2E_ORIGINS.store,
        STORE_INTERNAL_URL: STANDARD_E2E_ORIGINS.storeInternal,
      },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
