import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState, NeedsMigration } from "@/components/ui/card";
import {
  RD_MIGRATION,
  fetchArticles,
  fetchEntry,
  fetchVendors,
  getRdUser,
  hasRdSchema,
  hasVendorSchema,
  signAttachments,
} from "@/lib/research/data";
import { formatDayTime } from "../../../format";
import { TrackerForm } from "../../../tracker-form/tracker-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Edit R&D update" };

/** The tracker form, filled in with one update's values, saving changes back to it. */
export default async function EditEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const entryId = Number(id);
  const validId = Number.isInteger(entryId) && entryId > 0;
  // The sign-in check and everything the form needs, all at once.
  const [user, schemaOk, vendorsOk, entry, articles, vendorList] = await Promise.all([
    getRdUser(),
    hasRdSchema(),
    hasVendorSchema(),
    validId ? fetchEntry(entryId) : null,
    fetchArticles(),
    fetchVendors(),
  ]);
  if (!user) {
    return (
      <EmptyState title="Not part of your role">
        Research and Development is open to admin and ops.
      </EmptyState>
    );
  }
  if (!schemaOk) {
    return (
      <section className="as-card">
        <NeedsMigration file={RD_MIGRATION} />
      </section>
    );
  }
  if (!entry) notFound();
  const vendors = vendorsOk ? vendorList : null;
  const files = await signAttachments(entry.attachments);

  return (
    <>
      <div className="as-page-head">
        <div>
          <Link href={`/research/projects/${entry.id}#update-${entry.id}`} className="as-link">
            ← Back to entry
          </Link>
          <h1 className="as-page-title mt-3">Edit update</h1>
          <p className="as-page-desc">
            {entry.articleName} · submitted {formatDayTime(entry.createdAt)}
            {entry.submittedBy ? ` by ${entry.submittedBy}` : ""}. Change anything below and save; files you remove are
            deleted when you save.
          </p>
        </div>
      </div>

      <section className="as-card rd-form-card">
        <TrackerForm
          initialArticles={articles}
          initialVendors={vendors}
          edit={{
            id: entry.id,
            entry: {
              articleId: entry.articleId,
              vendorId: entry.vendorId,
              entryDate: entry.entryDate,
              categories: entry.categories,
              categoryOther: entry.categoryOther,
              discussionPlatforms: entry.discussionPlatforms,
              discussionPlatformOther: entry.discussionPlatformOther,
              asasiNotes: entry.asasiNotes,
              vendorNotes: entry.vendorNotes,
              priority: entry.priority,
              dueDate: entry.dueDate,
              signOffs: entry.signOffs,
            },
            files: files.map((f) => ({ path: f.path, name: f.name, type: f.type, size: f.size, viewUrl: f.viewUrl })),
          }}
        />
      </section>
    </>
  );
}
