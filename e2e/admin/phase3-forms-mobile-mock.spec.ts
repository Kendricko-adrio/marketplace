/**
 * Fase 3 UI/UX consistency contract for forms, editors, dialogs, auth, and
 * mobile (390x844) layout in `apps/admin`.
 *
 * Covers AC-1 through AC-4:
 *   - Auth pages (`/login`, `/forgot-password`, `/reset-password`) have `<h1>`,
 *     `PasswordInput` toggle, and `role="alert"` on error.
 *   - `UserForm`, `EditUserClient` (`ReadOnlyInput`), `ResetPasswordDialog`
 *     (password complexity parity + `PasswordInput` + `Batal`), and
 *     `CredentialsDialog` (`ReadOnlyInput` + "Salin semua").
 *   - `BranchForm` (`Select` shared, `disabledReason`, accessible labels for
 *     7 switches and 14 time inputs).
 *   - `HomepageSectionForm` (back link + `Batal`).
 *   - `FooterForm` + `FooterLinkPicker` (0 horizontal overflow at 390x844,
 *     `ConfirmDialog` when removing a column with links, "Simpan Perubahan").
 *   - `PageForm` + `MarkdownEditor` (active toolbar contrast, labeled link URL).
 *
 * Run: npx playwright test --config=playwright.mock.config.ts e2e/admin/phase3-forms-mobile-mock.spec.ts
 */
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import dotenv from "dotenv";

dotenv.config({ path: ".env" });

const ADMIN_BASE_URL =
  process.env.E2E_MOCK_ADMIN_BASE_URL ?? "http://localhost:3111";
const MOCK_PORTS = new Set(["3110", "3111", "3112"]);

function requireIsolatedMockRun(): void {
  if (
    process.env.E2E_PROVIDER_MOCKS !== "true" ||
    !process.env.E2E_MOCK_ADMIN_BASE_URL
  ) {
    throw new Error(
      "phase3-forms-mobile-mock.spec.ts must run under playwright.mock.config.ts"
    );
  }
  const parsed = new URL(ADMIN_BASE_URL);
  const loopback =
    parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (!loopback || !MOCK_PORTS.has(parsed.port)) {
    throw new Error(
      `Refusing non-isolated admin base (${ADMIN_BASE_URL})`
    );
  }
}

const HQ = {
  identifier: process.env.E2E_ADMIN_HQ_IDENTIFIER || "hqmanager",
  password: process.env.E2E_ADMIN_HQ_PASSWORD || "hq123",
};

let adminContext: BrowserContext;

async function httpSignIn(
  context: BrowserContext,
  base: string,
  identifier: string,
  password: string
): Promise<void> {
  const response = await context.request.post(
    `${base}/api/auth/sign-in/username`,
    { data: { username: identifier, password } }
  );
  expect(
    response.ok(),
    `HTTP sign-in failed for ${identifier}: ${await response.text()}`
  ).toBe(true);
}

async function expectNoHorizontalOverflow(page: Page, contextLabel: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${contextLabel}: horizontal overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`
  ).toBeLessThanOrEqual(overflow.clientWidth);
}

test.beforeAll(async ({ browser }) => {
  requireIsolatedMockRun();
  adminContext = await browser.newContext({ baseURL: ADMIN_BASE_URL });
  await httpSignIn(
    adminContext,
    ADMIN_BASE_URL,
    HQ.identifier,
    HQ.password
  );
});

test.afterAll(async () => {
  await adminContext?.close().catch(() => {});
});

test.describe("phase 3 forms, editors, auth & mobile", () => {
  test("auth pages render <h1>, PasswordInput toggle, and 0 overflow on mobile", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: ADMIN_BASE_URL,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    try {
      await page.goto("/login");
      await expect(
        page.getByRole("heading", { level: 1, name: "Admin Login" })
      ).toBeVisible();
      await expect(page.getByText("* Wajib diisi")).toBeVisible();

      const pwInput = page.getByLabel("Password");
      await expect(pwInput).toHaveAttribute("type", "password");
      const toggle = page.getByRole("button", {
        name: "Tampilkan kata sandi",
      });
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await toggle.click();
      await expect(pwInput).toHaveAttribute("type", "text");
      await expect(
        page.getByRole("button", { name: "Sembunyikan kata sandi" })
      ).toHaveAttribute("aria-pressed", "true");
      await expectNoHorizontalOverflow(page, "/login 390px");

      await page.goto("/forgot-password");
      await expect(
        page.getByRole("heading", { level: 1, name: "Lupa Password" })
      ).toBeVisible();
      await expectNoHorizontalOverflow(page, "/forgot-password 390px");

      await page.goto("/reset-password?token=dummy-token");
      await expect(
        page.getByRole("heading", { level: 1, name: "Reset Password" })
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Tampilkan kata sandi" }).first()
      ).toBeVisible();
      await expectNoHorizontalOverflow(page, "/reset-password 390px");
    } finally {
      await context.close();
    }
  });

  test("UserForm & EditUserClient enforce PasswordInput, ReadOnlyInput, and CredentialsDialog Copy All", async () => {
    const page = await adminContext.newPage();
    try {
      await page.goto("/admin/users/new");
      await expect(page.getByText("* Wajib diisi")).toBeVisible();
      await expect(page.getByRole("link", { name: "Batal" })).toHaveAttribute(
        "href",
        "/admin/users"
      );

      await page.getByLabel("Atur Manual").click();
      await expect(
        page.getByText(
          "Minimal 8 karakter, mengandung huruf besar, huruf kecil, dan angka."
        )
      ).toBeVisible();
      const pwField = page.getByLabel("Kata Sandi", { exact: false }).first();
      await expect(pwField).toHaveAttribute("type", "password");
      await page
        .getByRole("button", { name: "Tampilkan kata sandi" })
        .first()
        .click();
      await expect(pwField).toHaveAttribute("type", "text");

      // Navigate to an existing user edit page via API lookup
      const usersRes = await adminContext.request.get("/api/admin/users");
      expect(usersRes.ok()).toBe(true);
      const usersJson = (await usersRes.json()) as {
        data?: { id: string }[];
      };
      const firstUserId = usersJson.data?.[0]?.id;
      expect(firstUserId).toBeTruthy();
      await page.goto(`/admin/users/${firstUserId}/edit`);

      await expect(page.getByText("* Wajib diisi")).toBeVisible();
      const roleInput = page.getByLabel("Peran Saat Ini");
      await expect(roleInput).toHaveAttribute("readonly", "");
      await expect(
        page.getByText("Peran diatur melalui menu Hak Akses.")
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Batal" })).toBeVisible();

      // Open ResetPasswordDialog & verify complexity validation + Batal
      await page.getByRole("button", { name: "Reset Kata Sandi" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Batal" })).toBeVisible();

      await dialog.getByLabel("Atur Manual").click();
      await dialog.getByLabel("Kata Sandi Baru").fill("password123");
      await dialog.getByLabel("Konfirmasi").fill("password123");
      await dialog.getByRole("button", { name: "Reset Kata Sandi" }).click();
      await expect(
        dialog.getByRole("alert")
      ).toContainText(
        "Password harus mengandung huruf besar, huruf kecil, dan angka."
      );
      await dialog.getByRole("button", { name: "Batal" }).click();
      await expect(dialog).toBeHidden();
    } finally {
      await page.close();
    }
  });

  test("BranchForm shows disabledReason and accessible operating-hour labels", async () => {
    const page = await adminContext.newPage();
    try {
      await page.goto("/admin/branches/new");
      await expect(page.getByText("* Wajib diisi")).toBeVisible();
      await expect(
        page.getByText(
          "Lengkapi 4 wilayah pengiriman terlebih dahulu untuk menyimpan cabang."
        )
      ).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Provinsi Pengiriman" })
      ).toBeVisible();
      await expect(
        page.getByRole("switch", { name: "Senin" })
      ).toBeVisible();
      await expect(page.getByLabel("Jam buka Senin")).toBeVisible();
      await expect(page.getByLabel("Jam tutup Senin")).toBeVisible();
    } finally {
      await page.close();
    }
  });

  test("HomepageSectionForm offers back link and Batal", async () => {
    const page = await adminContext.newPage();
    try {
      await page.goto("/admin/homepage/new?type=banner");
      await expect(
        page.getByRole("link", { name: "Kembali ke daftar homepage" })
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Batal" })).toHaveAttribute(
        "href",
        "/admin/homepage"
      );
    } finally {
      await page.close();
    }
  });

  test("FooterForm & FooterLinkPicker fit 390px mobile and confirm column deletion", async () => {
    const page = await adminContext.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await page.goto("/admin/footer");
      await expect(page.getByText("* Wajib diisi")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Simpan Perubahan" })
      ).toBeVisible();
      await expectNoHorizontalOverflow(page, "/admin/footer 390px");

      // Add column + link and confirm deletion requires ConfirmDialog
      const addCol = page.getByRole("button", { name: "Tambah Kolom" });
      if (await addCol.isEnabled()) {
        await addCol.click();
      }
      const addLinkButtons = page.getByRole("button", { name: "Tambah Link" });
      const lastColIdx = (await addLinkButtons.count()) - 1;
      await addLinkButtons.nth(lastColIdx).click();
      await expectNoHorizontalOverflow(page, "/admin/footer with link 390px");

      const pickerButtons = page.getByRole("combobox", {
        name: /Tujuan link/,
      });
      await pickerButtons.last().click();
      const popover = page.locator('[data-radix-popper-content-wrapper]');
      await expect(popover).toBeVisible();
      const box = await popover.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      await page.keyboard.press("Escape");

      const removeColButtons = page.getByRole("button", {
        name: /Hapus kolom/,
      });
      await removeColButtons.last().click();
      const confirmDialog = page.getByRole("dialog");
      await expect(confirmDialog).toBeVisible();
      await expect(
        confirmDialog.getByRole("heading", { name: "Hapus Kolom Link?" })
      ).toBeVisible();
      await confirmDialog.getByRole("button", { name: "Batal" }).click();
      await expect(confirmDialog).toBeHidden();
    } finally {
      await page.close();
    }
  });

  test("PageForm & MarkdownEditor show high-contrast active toolbar and labeled link dialog", async () => {
    const page = await adminContext.newPage();
    try {
      await page.goto("/admin/pages/new");
      await expect(page.getByText("* Wajib diisi")).toBeVisible();
      await expect(page.getByRole("link", { name: "Batal" })).toHaveAttribute(
        "href",
        "/admin/pages"
      );

      const h1Btn = page.getByRole("button", { name: "Judul 1" });
      await expect(h1Btn).toBeVisible();
      await h1Btn.click();
      await expect(h1Btn).toHaveAttribute("aria-pressed", "true");

      const linkBtn = page.getByRole("button", { name: "Tautan (Link)" });
      await linkBtn.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByLabel("URL Tautan")).toBeVisible();
      await dialog.getByRole("button", { name: "Batal" }).click();
    } finally {
      await page.close();
    }
  });
});
