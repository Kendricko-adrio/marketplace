"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeAdminRedirect } from "@/lib/safe-redirect";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { PasswordInput } from "@/components/admin/patterns/PasswordInput";
import { signIn } from "@/lib/auth-client";
import { isEmail } from "@/lib/login-utils";

// Client form component for the admin login page.
//
// Navigation after a successful sign-in uses a hard browser navigation
// (`window.location.href`) inside Better Auth's `fetchOptions.onSuccess`
// callback rather than `router.push` + `router.refresh`. Two reasons:
//
// 1. Router Cache replay: in production, the Next.js client Router Cache can
//    hold the RSC payload for `/admin` from a previous (pre-auth) visit that
//    redirected to `/login`. `router.push("/admin")` would replay that cached
//    redirect, making the login look like it failed (user has to click twice).
//    A hard navigation bypasses the Router Cache entirely.
//
// 2. Idiomatic Better Auth: the docs put post-auth navigation inside
//    `fetchOptions.onSuccess`, which fires after the Set-Cookie response has
//    been processed. Navigating after a plain `await signIn.email(...)` can
//    race the cookie being applied to `document.cookie` on some browsers.
//
// We additionally fetch `/api/admin/session-check` from inside onSuccess to
// get the authoritative `mustResetPassword` value (read server-side from the
// just-set cookie) and branch the redirect target accordingly.
export default function AdminLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = safeAdminRedirect(searchParams.get("callbackUrl"));

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    const navigateAfterLogin = async () => {
      try {
        const checkRes = await fetch("/api/admin/session-check", {
          cache: "no-store",
        });
        const checkJson = await checkRes.json();
        const mustReset = checkJson?.mustResetPassword === true;

        if (mustReset) {
          router.replace("/reset-password?force=1");
          router.refresh();
        } else {
          router.replace(callbackUrl);
          router.refresh();
        }
      } catch {
        router.replace(callbackUrl);
        router.refresh();
      }
    };

    try {
      const fetchOptions = {
        onSuccess: () => {
          // Fire-and-forget; hard navigation happens inside.
          void navigateAfterLogin();
        },
        onError: (ctx: { response: Response }) => {
          // Better Auth surfaces non-2xx responses here. Try to read the
          // JSON body for a localized message; fall back to a generic error.
          ctx.response
            .json()
            .then((body: { message?: string } | null) => {
              setError(
                (body && body.message) ||
                  "Email/username atau password salah"
              );
            })
            .catch(() => {
              setError("Email/username atau password salah");
            })
            .finally(() => setLoading(false));
        },
      };

      if (isEmail(identifier)) {
        await signIn.email(
          { email: identifier, password },
          fetchOptions
        );
      } else {
        await signIn.username(
          { username: identifier, password },
          fetchOptions
        );
      }
      // On success, onSuccess navigates away (this component unmounts).
      // On error, onError sets the error message and re-enables the button.
      // If neither fires (unexpected), keep loading state so the user isn't
      // stuck — but log it so we can detect the edge case in dev.
    } catch (err) {
      console.error("Admin login error:", err);
      setError("Terjadi kesalahan. Silakan coba lagi.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-16">
      <Card className="w-full max-w-md shadow-lg border-muted/40">
        <CardHeader className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-center">
            Admin Login
          </h1>
          <CardDescription className="text-center text-muted-foreground">
            Masuk sebagai admin dengan email atau username.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <div
              role="alert"
              className="bg-destructive/10 text-destructive text-sm p-3 rounded-md"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <p className="text-xs text-muted-foreground">* Wajib diisi</p>
            <div className="space-y-2">
              <Label htmlFor="identifier" required>Email atau Username</Label>
              <Input
                id="identifier"
                type="text"
                placeholder="admin@store.com / admin"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password" required>Password</Label>
              <PasswordInput
                id="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
              />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />}
              {loading ? "Memproses..." : "Masuk"}
            </Button>
          </form>

          <div className="text-center">
            <Link
              href="/forgot-password"
              className="text-sm text-primary hover:underline underline-offset-4"
            >
              Lupa password?
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
