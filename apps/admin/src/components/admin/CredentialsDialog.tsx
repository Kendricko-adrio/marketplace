"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ReadOnlyInput } from "@/components/ui/read-only-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface CredentialsData {
  name: string;
  username: string;
  email: string;
  password: string;
  loginUrl?: string;
}

interface CredentialsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: CredentialsData | null;
  title?: string;
  description?: string;
  onClose?: () => void;
}

/**
 * "Show once" credentials popup. Warns the HQ that the password is only
 * visible this one time and is never retrievable again.
 */
export function CredentialsDialog({
  open,
  onOpenChange,
  data,
  title = "Kredensial Pengguna",
  description = "Salin dan simpan kredensial berikut di tempat aman. Ini adalah satu-satunya kali Anda dapat melihat kata sandi.",
  onClose,
}: CredentialsDialogProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);

  if (!data) return null;

  const copy = async (field: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      toast.error("Gagal menyalin ke clipboard");
    }
  };

  const copyAll = async () => {
    const summary = [
      `Nama: ${data.name}`,
      `Username: ${data.username}`,
      `Email: ${data.email}`,
      `Kata Sandi: ${data.password}`,
      ...(data.loginUrl ? [`URL Login: ${data.loginUrl}`] : []),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedField("all");
      toast.success("Semua kredensial tersalin");
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      toast.error("Gagal menyalin ke clipboard");
    }
  };

  const handleClose = () => {
    onOpenChange(false);
    if (onClose) onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) handleClose();
        else onOpenChange(v);
      }}
    >
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="flex gap-2 rounded-md border border-[color:var(--status-progress-border)] bg-[color:var(--status-progress-background)] p-3 text-[color:var(--status-progress-foreground)]">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <p className="text-sm">
            <strong>Peringatan:</strong> Kata sandi hanya ditampilkan sekali
            ini. Setelah Anda menutup jendela ini, kata sandi tidak dapat
            dilihat lagi. Salin sekarang dan berikan kepada pengguna melalui
            kanal yang aman.
          </p>
        </div>

        <div className="space-y-3 py-2">
          <FieldRow
            id="cred-name"
            label="Nama"
            value={data.name}
            onCopy={() => copy("name", data.name)}
            copied={copiedField === "name"}
          />
          <FieldRow
            id="cred-username"
            label="Username"
            value={data.username}
            onCopy={() => copy("username", data.username)}
            copied={copiedField === "username"}
          />
          <FieldRow
            id="cred-email"
            label="Email"
            value={data.email}
            onCopy={() => copy("email", data.email)}
            copied={copiedField === "email"}
          />
          <FieldRow
            id="cred-password"
            label="Kata Sandi"
            value={data.password}
            onCopy={() => copy("password", data.password)}
            copied={copiedField === "password"}
            mono
          />
          {data.loginUrl && (
            <FieldRow
              id="cred-login-url"
              label="URL Login"
              value={data.loginUrl}
              onCopy={() => copy("loginUrl", data.loginUrl ?? "")}
              copied={copiedField === "loginUrl"}
            />
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="outline" onClick={copyAll}>
            {copiedField === "all" ? (
              <Check className="mr-2 h-4 w-4 text-[color:var(--status-success-foreground)]" />
            ) : (
              <Copy className="mr-2 h-4 w-4" />
            )}
            Salin semua
          </Button>
          <Button onClick={handleClose}>
            Saya sudah menyalin, tutup
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FieldRow({
  id,
  label,
  value,
  onCopy,
  copied,
  mono,
}: {
  id: string;
  label: string;
  value: string;
  onCopy: () => void;
  copied: boolean;
  mono?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <ReadOnlyInput
            id={id}
            value={value}
            className={mono ? "font-mono" : ""}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={onCopy}
          className="shrink-0"
          aria-label={copied ? "Tersalin" : `Salin ${label}`}
        >
          {copied ? (
            <Check className="h-4 w-4 text-[color:var(--status-success-foreground)]" />
          ) : (
            <Copy className="h-4 w-4" />
          )}
        </Button>
      </div>
    </div>
  );
}