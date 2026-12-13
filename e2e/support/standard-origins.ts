/**
 * Satu sumber kebenaran port dan origin untuk suite Playwright standar
 * (`playwright.config.ts`). Terisolasi dari server dev lokal (3000/3001)
 * dan suite provider-mock (3110/3111/3112).
 */
export const STANDARD_E2E_PORTS = {
  store: 3200,
  admin: 3201,
  fixture: 3202,
} as const;

export const STANDARD_E2E_ORIGINS = {
  store: `http://localhost:${STANDARD_E2E_PORTS.store}`,
  storeInternal: `http://127.0.0.1:${STANDARD_E2E_PORTS.store}`,
  admin: `http://localhost:${STANDARD_E2E_PORTS.admin}`,
  fixture: `http://127.0.0.1:${STANDARD_E2E_PORTS.fixture}`,
} as const;
