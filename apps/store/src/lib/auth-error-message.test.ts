import { describe, expect, it } from "vitest";
import {
  isEmailVerificationError,
  mapAuthErrorMessage,
} from "./auth-error-message";

describe("mapAuthErrorMessage", () => {
  it("maps known Better Auth codes to Indonesian", () => {
    expect(mapAuthErrorMessage({ code: "INVALID_EMAIL_OR_PASSWORD" })).toBe(
      "Email atau password salah."
    );
    expect(mapAuthErrorMessage({ code: "USER_ALREADY_EXISTS" })).toBe(
      "Email sudah terdaftar."
    );
    expect(mapAuthErrorMessage({ code: "EMAIL_NOT_VERIFIED" })).toBe(
      "Email belum diverifikasi. Silakan cek kotak masuk Anda."
    );
    expect(mapAuthErrorMessage({ code: "INVALID_TOKEN" })).toBe(
      "Tautan tidak valid atau sudah kedaluwarsa."
    );
    expect(mapAuthErrorMessage({ code: "TOO_MANY_REQUESTS" })).toBe(
      "Terlalu banyak percobaan. Silakan coba beberapa saat lagi."
    );
  });

  it("maps raw English Better Auth messages when code is absent", () => {
    expect(mapAuthErrorMessage({ message: "Invalid credentials" })).toBe(
      "Email atau password salah."
    );
    expect(
      mapAuthErrorMessage({ message: "User already exists. Use another email." })
    ).toBe("Email sudah terdaftar.");
    expect(
      mapAuthErrorMessage({ message: "Email is not verified" })
    ).toBe("Email belum diverifikasi. Silakan cek kotak masuk Anda.");
  });

  it("returns safe Indonesian fallback instead of leaking unknown technical text", () => {
    expect(
      mapAuthErrorMessage(
        { message: "ECONNREFUSED postgres://internal:5432" },
        "Gagal mendaftar."
      )
    ).toBe("Gagal mendaftar.");
  });
});

describe("isEmailVerificationError", () => {
  it("detects verification errors by code or message", () => {
    expect(isEmailVerificationError({ code: "EMAIL_NOT_VERIFIED" })).toBe(true);
    expect(
      isEmailVerificationError({ message: "Please verify your email" })
    ).toBe(true);
    expect(isEmailVerificationError({ code: "INVALID_PASSWORD" })).toBe(false);
  });
});
