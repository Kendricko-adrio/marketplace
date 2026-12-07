"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import BranchForm from "@/components/admin/BranchForm";
import type { BranchFormData } from "@/components/admin/BranchForm";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import {
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";
import { useAuth } from "@/providers/auth-provider";
import { hasConfiguredBranchRegion, type BranchShippingRegion } from "@marketplace/db/src/branch-shipping-region";

interface ApiBranch extends BranchShippingRegion {
  id: string;
  name: string;
  code: string;
  city: string;
  address: string;
  latitude: string | null;
  longitude: string | null;
  operatingHours: BranchFormData["operatingHours"];
  googleMapsUrl: string | null;
  status: string;
  // Local shipping-origin complement (ticket 02): nullable in the API row,
  // normalized to "" for the form (empty = belum dikonfigurasi).
  shippingPhone: string | null;
  shippingAddress: string | null;
  shippingPostalCode: string | null;
  shippingAreaId: string | null;
  shippingProvinceId: string | null;
  shippingCityId: string | null;
  shippingDistrictId: string | null;
}

export default function EditBranchPage() {
  const params = useParams();
  const router = useRouter();
  const branchId = params.id as string;
  const { hasPermission, permissionsLoading } = useAuth();

  const [initialData, setInitialData] = useState<BranchFormData | null>(null);
  const [loading, setLoading] = useState(true);
  const [regionConfigured, setRegionConfigured] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchBranch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/branches/${branchId}`);
      const data = await res.json();

      if (!data.success) {
        const msg = data.error || "Cabang tidak ditemukan";
        setError(msg);
        toast.error(msg);
        return;
      }

      const branch: ApiBranch = data.data;
      setRegionConfigured(hasConfiguredBranchRegion(branch));

      setInitialData({
        name: branch.name,
        code: branch.code,
        city: branch.city,
        address: branch.address,
        latitude: branch.latitude ?? "",
        longitude: branch.longitude ?? "",
        operatingHours: branch.operatingHours ?? {},
        googleMapsUrl: branch.googleMapsUrl ?? "",
        status: branch.status as "aktif" | "nonaktif",
        shippingPhone: branch.shippingPhone ?? "",
        shippingAddress: branch.shippingAddress ?? "",
        shippingPostalCode: branch.shippingPostalCode ?? "",
        shippingAreaId: branch.shippingAreaId ?? "",
        shippingProvinceId: branch.shippingProvinceId ?? "",
        shippingCityId: branch.shippingCityId ?? "",
        shippingDistrictId: branch.shippingDistrictId ?? "",
      });
    } catch {
      const msg = "Gagal memuat data cabang";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    if (permissionsLoading) return;
    if (!hasPermission("branches", "edit")) {
      router.push("/admin/branches?error=forbidden");
      return;
    }

    void fetchBranch();
  }, [fetchBranch, hasPermission, permissionsLoading, router]);

  async function handleSubmit(data: BranchFormData) {
    const res = await fetch(`/api/admin/branches/${branchId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    const result = await res.json();

    if (!result.success) {
      throw new Error(result.error || "Gagal mengupdate cabang");
    }

    router.push("/admin/branches");
  }

  if (permissionsLoading || !hasPermission("branches", "edit")) {
    return null;
  }

  if (loading) {
    return <AdminLoadingState label="Memuat data cabang..." />;
  }

  if (error) {
    return (
      <div className="max-w-4xl space-y-6">
        <AdminPageHeader
          title="Edit Cabang"
          backHref="/admin/branches"
          backLabel="Kembali ke daftar cabang"
        />
        <AdminErrorBanner message={error} onRetry={fetchBranch} />
      </div>
    );
  }

  if (!initialData) return null;

  return (
    <div className="max-w-4xl space-y-6">
      <AdminPageHeader
        title="Edit Cabang"
        description={
          <>
            Ubah data cabang <strong>{initialData.name}</strong> (
            {initialData.code}).
          </>
        }
        backHref="/admin/branches"
        backLabel="Kembali ke daftar cabang"
      />
      <BranchForm mode="edit" initialData={initialData} regionConfigured={regionConfigured} onSubmit={handleSubmit} />
    </div>
  );
}
