/**
 * Pemetaan error Better Auth (code/message bahasa Inggris) ke pesan bahasa
 * Indonesia yang ramah customer. Mencegah pesan teknis atau bahasa Inggris
 * mentah dari library auth tampil langsung di UI.
 */

export interface AuthErrorLike {
  code?: string | null;
  message?: string | null;
}

const CODE_MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Email atau password salah.",
  INVALID_PASSWORD: "Email atau password salah.",
  INVALID_CREDENTIALS: "Email atau password salah.",
  USER_NOT_FOUND: "Email atau password salah.",
  USER_ALREADY_EXISTS: "Email sudah terdaftar.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Email sudah terdaftar.",
  EMAIL_NOT_VERIFIED:
    "Email belum diverifikasi. Silakan cek kotak masuk Anda.",
  INVALID_TOKEN: "Tautan tidak valid atau sudah kedaluwarsa.",
  TOKEN_EXPIRED: "Tautan tidak valid atau sudah kedaluwarsa.",
  TOO_MANY_REQUESTS:
    "Terlalu banyak percobaan. Silakan coba beberapa saat lagi.",
  PASSWORD_TOO_SHORT: "Password minimal 8 karakter.",
  PASSWORD_TOO_LONG: "Password terlalu panjang.",
  INVALID_EMAIL: "Format email tidak valid.",
};

export function isEmailVerificationError(
  error: AuthErrorLike | null | undefined
): boolean {
  if (!error) return false;
  if (error.code?.toUpperCase() === "EMAIL_NOT_VERIFIED") return true;
  const lower = (error.message ?? "").toLowerCase();
  return (
    lower.includes("verify") ||
    lower.includes("verifikasi") ||
    lower.includes("email is not verified")
  );
}

export function mapAuthErrorMessage(
  error: AuthErrorLike | null | undefined,
  fallback = "Terjadi kesalahan. Silakan coba lagi."
): string {
  if (!error) return fallback;

  const code = error.code?.trim().toUpperCase();
  if (code && CODE_MESSAGES[code]) {
    return CODE_MESSAGES[code];
  }

  const lower = (error.message ?? "").toLowerCase();
  if (!lower) return fallback;

  if (
    lower.includes("verify") ||
    lower.includes("verifikasi") ||
    lower.includes("email is not verified")
  ) {
    return CODE_MESSAGES.EMAIL_NOT_VERIFIED;
  }
  if (
    lower.includes("invalid email or password") ||
    lower.includes("invalid credentials") ||
    lower.includes("invalid password")
  ) {
    return CODE_MESSAGES.INVALID_EMAIL_OR_PASSWORD;
  }
  if (lower.includes("already exists") || lower.includes("sudah terdaftar")) {
    return CODE_MESSAGES.USER_ALREADY_EXISTS;
  }
  if (lower.includes("invalid token") || lower.includes("expired")) {
    return CODE_MESSAGES.INVALID_TOKEN;
  }
  if (lower.includes("too many requests") || lower.includes("rate limit")) {
    return CODE_MESSAGES.TOO_MANY_REQUESTS;
  }
  if (lower.includes("password too short")) {
    return CODE_MESSAGES.PASSWORD_TOO_SHORT;
  }
  if (lower.includes("invalid email")) {
    return CODE_MESSAGES.INVALID_EMAIL;
  }

  return fallback;
}
