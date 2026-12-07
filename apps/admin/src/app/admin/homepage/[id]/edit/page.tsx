"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, useCallback } from "react";
import HomepageSectionForm from "@/components/admin/homepage/HomepageSectionForm";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import {
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";
import { useAuth } from "@/providers/auth-provider";

interface SectionData {
  id: string;
  type: string;
  title: string | null;
  subtitle: string | null;
  content: unknown;
  displayOrder: number;
  isActive: boolean;
  products?: { id: string; name: string; slug: string; displayOrder: number }[];
}

export default function EditHomepageSectionPage() {
  const params = useParams();
  const router = useRouter();
  const sectionId = params.id as string;
  const { hasPermission, permissionsLoading } = useAuth();

  const [section, setSection] = useState<SectionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSection = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/homepage/${sectionId}`);
      const data = await res.json();
      if (data.success) {
        setSection(data.data);
      } else {
        setError(data.error || "Gagal memuat section");
      }
    } catch (err) {
      console.error("Error fetching section:", err);
      setError("Gagal memuat section");
    } finally {
      setLoading(false);
    }
  }, [sectionId]);

  useEffect(() => {
    if (permissionsLoading) return;
    if (!hasPermission("homepage", "edit")) {
      router.push("/admin/homepage?error=forbidden");
      return;
    }

    void fetchSection();
  }, [fetchSection, hasPermission, permissionsLoading, router]);

  const handleSubmit = async (data: Record<string, unknown>) => {
    const res = await fetch(`/api/admin/homepage/${sectionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const result = await res.json();
    if (!result.success) {
      throw new Error(result.error || "Gagal memperbarui section");
    }
    router.push("/admin/homepage");
    router.refresh();
  };

  if (permissionsLoading || !hasPermission("homepage", "edit")) {
    return null;
  }

  if (loading) {
    return <AdminLoadingState label="Memuat data section..." />;
  }

  if (error) {
    return (
      <div className="max-w-5xl space-y-6">
        <AdminPageHeader
          title="Edit Section"
          backHref="/admin/homepage"
          backLabel="Kembali ke daftar homepage"
        />
        <AdminErrorBanner message={error} onRetry={fetchSection} />
      </div>
    );
  }

  if (!section) return null;

  return (
    <div className="max-w-5xl space-y-6">
      <AdminPageHeader
        title="Edit Section"
        description="Ubah judul, konten, dan status section homepage."
        backHref="/admin/homepage"
        backLabel="Kembali ke daftar homepage"
      />
      <HomepageSectionForm
        mode="edit"
        type={section.type}
        initialData={section}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
