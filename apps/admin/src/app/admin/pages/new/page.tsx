import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PageForm } from "@/components/admin/PageForm";
import { pagePermissionOrRedirect } from "@/lib/rbac/page-guard";

export const dynamic = "force-dynamic";

export default async function NewPagePage() {
  // Policy gate: creating pages requires the `pages:edit` grant from the
  // Current Policy (server-authoritative on every navigation).
  await pagePermissionOrRedirect("pages", "edit", "/admin/pages/new");

  return (
    <div className="space-y-6 max-w-5xl">
      <AdminPageHeader
        title="Halaman Baru"
        description="Buat halaman statis baru dengan konten markdown."
        backHref="/admin/pages"
        backLabel="Kembali ke daftar halaman"
      />

      <Card>
        <CardHeader>
          <CardTitle>Buat Halaman Baru</CardTitle>
          <CardDescription>
            Gunakan editor visual untuk memformat konten — markdown dibuat
            otomatis di latar belakang.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PageForm mode="create" />
        </CardContent>
      </Card>
    </div>
  );
}
