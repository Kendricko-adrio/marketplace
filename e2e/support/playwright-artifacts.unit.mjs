import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));

const RESULT_MARKER = "__PLAYWRIGHT_ARTIFACTS_UNIT_RESULT__";

function parseMarkedJson(stdout) {
  const line = stdout
    .split(/\r?\n/)
    .findLast((entry) => entry.startsWith(RESULT_MARKER));
  assert.ok(line, `Marker hasil tidak ditemukan pada stdout:\n${stdout}`);
  return JSON.parse(line.slice(RESULT_MARKER.length));
}

function loadConfig(file, ci, t) {
  const logs = mkdtempSync(join(tmpdir(), "playwright-config-test-"));
  t.after(() => rmSync(logs, { recursive: true, force: true }));
  const moduleUrl = pathToFileURL(join(root, file)).href;
  const code = `
    const module = await import(${JSON.stringify(moduleUrl)});
    const config = module.default.default ?? module.default;
    console.log(${JSON.stringify(RESULT_MARKER)} + JSON.stringify({
      outputDir: config.outputDir,
      reporter: config.reporter,
      projects: config.projects,
      webServer: config.webServer,
    }));
  `;
  return parseMarkedJson(execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, CI: ci ? "1" : "", E2E_LOGGING_DIR: logs },
  }));
}

function loadNextConfig(app, extraEnv = {}) {
  const appDir = join(root, "apps", app);
  const moduleUrl = pathToFileURL(join(appDir, "next.config.ts")).href;
  const code = `
    const module = await import(${JSON.stringify(moduleUrl)});
    const exported = module.default.default ?? module.default;
    const resolved = typeof exported === "function"
      ? exported("phase-development-server")
      : exported;
    console.log(${JSON.stringify(RESULT_MARKER)} + JSON.stringify({
      distDir: resolved.distDir,
      env: {
        BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "",
        NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "",
        NEXT_PUBLIC_STORE_URL: process.env.NEXT_PUBLIC_STORE_URL ?? "",
        STORE_INTERNAL_URL: process.env.STORE_INTERNAL_URL ?? "",
        E2E_STANDARD_ISOLATED: process.env.E2E_STANDARD_ISOLATED ?? "",
        E2E_PROVIDER_MOCKS: process.env.E2E_PROVIDER_MOCKS ?? "",
      },
    }));
  `;
  return parseMarkedJson(execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], {
    cwd: appDir,
    encoding: "utf8",
    env: {
      ...process.env,
      E2E_STANDARD_ISOLATED: "",
      E2E_PROVIDER_MOCKS: "",
      ...extraEnv,
    },
  }));
}

for (const ci of [false, true]) {
  test(`standard config memusatkan report dan artifacts (CI=${ci})`, (t) => {
    const config = loadConfig("playwright.config.ts", ci, t);
    assert.equal(config.outputDir, "playwright/results/default");
    assert.equal(config.reporter.find(([name]) => name === "html")[1].outputFolder, "playwright/reports/default");
  });
}

test("mock config mempunyai report dan results terpisah dari standard run", (t) => {
  const config = loadConfig("playwright.mock.config.ts", false, t);
  assert.equal(config.outputDir, "playwright/results/mock");
  assert.equal(config.reporter.find(([name]) => name === "html")[1].outputFolder, "playwright/reports/mock");
});

test("Git mengabaikan seluruh output Playwright terpusat, bukan config/spec", () => {
  const paths = [
    "playwright/reports/default/index.html",
    "playwright/reports/mock/index.html",
    "playwright/results/default/error-context.md",
    "playwright/results/mock/trace.zip",
    "playwright/mcp/snapshot.md",
    "playwright/blob/report.zip",
    "playwright.config.ts",
    "e2e/support/playwright-artifacts.unit.mjs",
  ];
  const ignored = execFileSync("git", ["check-ignore", "--no-index", "--stdin"], {
    cwd: root, input: paths.join("\n"), encoding: "utf8",
  }).trim().split(/\r?\n/);
  assert.deepEqual(ignored, paths.slice(0, 6));
});

test("MCP auto-output dan command pembuka report memakai folder terpusat", () => {
  for (const file of [".pi/mcp.json", ".mcp.json"]) {
    const args = readJson(file).mcpServers.playwright.args;
    assert.equal(args[args.indexOf("--output-dir") + 1], "playwright/mcp", file);
  }
  const scripts = readJson("package.json").scripts;
  assert.equal(scripts["test:e2e:report"], "playwright show-report playwright/reports/default");
  assert.equal(scripts["test:e2e:report:mock"], "playwright show-report playwright/reports/mock");
});

for (const ci of [false, true]) {
  test(`standard config mengisolasi port 3200/3201/3202 tanpa reuse server (CI=${ci})`, (t) => {
    const config = loadConfig("playwright.config.ts", ci, t);
    const byProject = Object.fromEntries(config.projects.map((p) => [p.name, p]));

    assert.equal(byProject.setup.use.baseURL, "http://localhost:3200");
    assert.equal(byProject.store.use.baseURL, "http://localhost:3200");
    assert.equal(byProject.admin.use.baseURL, "http://localhost:3201");

    assert.equal(config.webServer.length, 3);
    const [fixtureServer, storeServer, adminServer] = config.webServer;

    assert.equal(fixtureServer.url, "http://127.0.0.1:3202/health");
    assert.equal(fixtureServer.reuseExistingServer, false);
    assert.equal(fixtureServer.env.JUBELIO_MOCK_HOST, "127.0.0.1");
    assert.equal(fixtureServer.env.JUBELIO_MOCK_PORT, "3202");

    assert.equal(storeServer.cwd, "apps/store");
    assert.equal(storeServer.url, "http://localhost:3200");
    assert.equal(storeServer.reuseExistingServer, false);
    assert.match(storeServer.command, /\bnode\b.*next\b.*\bdev\b.*--port\s+3200\b/);
    assert.equal(storeServer.env.E2E_STANDARD_ISOLATED, "true");
    assert.equal(storeServer.env.BETTER_AUTH_URL, "http://localhost:3200");
    assert.equal(storeServer.env.NEXT_PUBLIC_APP_URL, "http://localhost:3200");
    assert.equal(storeServer.env.MIDTRANS_MOCK_API_BASE_URL, "http://127.0.0.1:3202");

    assert.equal(adminServer.cwd, "apps/admin");
    assert.equal(adminServer.url, "http://localhost:3201");
    assert.equal(adminServer.reuseExistingServer, false);
    assert.match(adminServer.command, /\bnode\b.*next\b.*\bdev\b.*--port\s+3201\b/);
    assert.equal(adminServer.env.E2E_STANDARD_ISOLATED, "true");
    assert.equal(adminServer.env.BETTER_AUTH_URL, "http://localhost:3201");
    assert.equal(adminServer.env.NEXT_PUBLIC_APP_URL, "http://localhost:3201");
    assert.equal(adminServer.env.NEXT_PUBLIC_STORE_URL, "http://localhost:3200");
    assert.equal(adminServer.env.STORE_INTERNAL_URL, "http://127.0.0.1:3200");
  });
}

test("mock config tetap pada port 3110/3111/3112 dan script dev tidak berubah", (t) => {
  const config = loadConfig("playwright.mock.config.ts", false, t);
  assert.deepEqual(
    config.webServer.map((s) => s.url),
    ["http://127.0.0.1:3112/health", "http://localhost:3110", "http://localhost:3111"]
  );
  assert.equal(readJson("apps/store/package.json").scripts.dev, "next dev");
  assert.equal(readJson("apps/admin/package.json").scripts.dev, "next dev -p 3001");

  const rootScripts = readJson("package.json").scripts;
  for (const key of ["test:e2e", "test:e2e:headed", "test:e2e:ui", "test:e2e:debug"]) {
    assert.match(rootScripts[key], /^npm run build:logging && /, key);
  }
});

test("standard-origins.ts mengekspor satu sumber port dan origin 3200/3201/3202", () => {
  const moduleUrl = pathToFileURL(join(root, "e2e/support/standard-origins.ts")).href;
  const code = `
    const mod = await import(${JSON.stringify(moduleUrl)});
    console.log(JSON.stringify({
      ports: mod.STANDARD_E2E_PORTS,
      origins: mod.STANDARD_E2E_ORIGINS,
    }));
  `;
  const result = JSON.parse(
    execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], {
      cwd: root,
      encoding: "utf8",
    })
  );
  assert.deepEqual(result.ports, { store: 3200, admin: 3201, fixture: 3202 });
  assert.deepEqual(result.origins, {
    store: "http://localhost:3200",
    storeInternal: "http://127.0.0.1:3200",
    admin: "http://localhost:3201",
    fixture: "http://127.0.0.1:3202",
  });
});

for (const app of ["store", "admin"]) {
  test(`apps/${app}/next.config.ts memisahkan distDir .next/standard, menjaga env, dan mengutamakan standar`, () => {
    const devConfig = loadNextConfig(app);
    assert.equal(devConfig.distDir, ".next");

    const mockConfig = loadNextConfig(app, { E2E_PROVIDER_MOCKS: "true" });
    assert.equal(mockConfig.distDir, ".next/mock");

    const isolatedUrls =
      app === "store"
        ? {
            BETTER_AUTH_URL: "http://localhost:3200",
            NEXT_PUBLIC_APP_URL: "http://localhost:3200",
          }
        : {
            BETTER_AUTH_URL: "http://localhost:3201",
            NEXT_PUBLIC_APP_URL: "http://localhost:3201",
            NEXT_PUBLIC_STORE_URL: "http://localhost:3200",
            STORE_INTERNAL_URL: "http://127.0.0.1:3200",
          };

    const standardConfig = loadNextConfig(app, {
      E2E_STANDARD_ISOLATED: "true",
      ...isolatedUrls,
    });
    assert.equal(standardConfig.distDir, ".next/standard");
    for (const [key, expected] of Object.entries(isolatedUrls)) {
      assert.equal(standardConfig.env[key], expected, `${app}:${key}`);
    }

    const precedenceConfig = loadNextConfig(app, {
      E2E_STANDARD_ISOLATED: "true",
      E2E_PROVIDER_MOCKS: "true",
      ...isolatedUrls,
    });
    assert.equal(precedenceConfig.distDir, ".next/standard");
    assert.equal(precedenceConfig.env.E2E_PROVIDER_MOCKS, "true");
    for (const [key, expected] of Object.entries(isolatedUrls)) {
      assert.equal(precedenceConfig.env[key], expected, `${app}:precedence:${key}`);
    }
  });
}

test("spec E2E standar dan auth.setup tidak memakai hardcode port dev 3000/3001/3002", () => {
  const files = [
    "e2e/auth.setup.ts",
    "e2e/admin/analytics.spec.ts",
    "e2e/admin/cms.spec.ts",
    "e2e/admin/customers.spec.ts",
    "e2e/admin/products.spec.ts",
    "e2e/admin/rbac.spec.ts",
    "e2e/admin/users.spec.ts",
    "e2e/store/checkout.spec.ts",
  ];
  for (const file of files) {
    const content = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(
      content,
      /https?:\/\/(?:localhost|127\.0\.0\.1):(?:3000|3001|3002)\b/,
      `${file} masih mengandung URL dev hardcode`
    );
  }
});
