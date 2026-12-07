"use client";
import { useSearchParams } from "next/navigation";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import HomepageSectionForm from "@/components/admin/homepage/HomepageSectionForm";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminLoadingState } from "@/components/admin/patterns/AdminStateFeedback";
import { Suspense } from "react";
import { useAuth } from "@/providers/auth-provider";

export default function NewHomepageSectionPage() {
  return (
    <Suspense fallback={<AdminLoadingState label="Memuat form section..." />}>
      <NewSectionContent />
    </Suspense>
  );
}

function NewSectionContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { hasPermission, permissionsLoading } = useAuth();
  const type = searchParams.get("type") || "";

  useEffect(() => {
    if (permissionsLoading) return;
    if (!hasPermission("homepage", "edit")) {
      router.push("/admin/homepage?error=forbidden");
    }
  }, [hasPermission, permissionsLoading, router]);

  if (!type) {
    router.push("/admin/homepage");
    return null;
  }

  const handleSubmit = async (data: Record<string, unknown>) => {
    const res = await fetch("/api/admin/homepage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const result = await res.json();
    if (!result.success) {
      throw new Error(result.error || "Gagal membuat section");
    }
    router.push("/admin/homepage");
    router.refresh();
  };

  if (permissionsLoading || !hasPermission("homepage", "edit")) {
    return null;
  }

  return (
    <div className="max-w-5xl space-y-6">
      <AdminPageHeader
        title="Tambah Section Baru"
        description="Atur konten dan visibilitas section homepage ADFSport."
        backHref="/admin/homepage"
        backLabel="Kembali ke daftar homepage"
      />
      <HomepageSectionForm mode="create" type={type} onSubmit={handleSubmit} />
    </div>
  );
}
