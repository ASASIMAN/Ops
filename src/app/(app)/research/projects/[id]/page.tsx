import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmptyState, NeedsMigration } from "@/components/ui/card";
import { RD_MIGRATION, fetchEntry, getRdUser, hasRdSchema, signAttachments } from "@/lib/research/data";
import { EntryView } from "./entry-view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "R&D entry" };

export default async function EntryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getRdUser();
  if (!user) {
    return (
      <EmptyState title="Not part of your role">
        Research and Development is open to admin and ops.
      </EmptyState>
    );
  }
  if (!(await hasRdSchema())) {
    return (
      <section className="as-card">
        <NeedsMigration file={RD_MIGRATION} />
      </section>
    );
  }

  const { id } = await params;
  const entryId = Number(id);
  if (!Number.isInteger(entryId) || entryId <= 0) notFound();
  const entry = await fetchEntry(entryId);
  if (!entry) notFound();

  const files = await signAttachments(entry.attachments);
  return <EntryView entry={entry} files={files} />;
}
