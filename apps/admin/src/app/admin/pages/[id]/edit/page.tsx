import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { db } from "@/db";
import { staticPages } from "@/db";
import { eq } from "drizzle-orm";
import { PageForm } from "@/components/admin/PageForm";
import { pagePermissionOrRedirect } from "@/lib/rbac/page-guard";

export const dynamic = "force-dynamic";

export default async function EditPagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // Policy gate: editing pages requires the `pages:edit` grant from the
  // Current Policy (server-authoritative on every navigation).
  await pagePermissionOrRedirect("pages", "edit", `/admin/pages/${id}/edit`);

  const rows = await db
    .select({
      id: staticPages.id,
      slug: staticPages.slug,
      title: staticPages.title,
      content: staticPages.content,
      isPublished: staticPages.isPublished,
      displayOrder: staticPages.displayOrder,
    })
    .from(staticPages)
    .where(eq(staticPages.id, id))
    .limit(1);

  if (!rows.length) notFound();

  const page = rows[0];

  return (
    <div className="space-y-6 max-w-5xl">
      <AdminPageHeader
        title="Edit Halaman"
        description={
          <>
            Ubah halaman <strong>{page.title}</strong> (
            <code className="font-mono text-xs">/pages/{page.slug}</code>).
          </>
        }
        backHref="/admin/pages"
        backLabel="Kembali ke daftar halaman"
      />

      <Card>
        <CardHeader>
          <CardTitle>Detail Halaman</CardTitle>
          <CardDescription>
            Konten diedit melalui editor visual (WYSIWYG) dan disimpan sebagai
            markdown di latar belakang.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PageForm
            mode="edit"
            pageId={page.id}
            initialData={{
              slug: page.slug,
              title: page.title,
              content: page.content,
              isPublished: page.isPublished,
              displayOrder: page.displayOrder,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
