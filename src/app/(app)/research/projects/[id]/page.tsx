import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmptyState, NeedsMigration } from "@/components/ui/card";
import { RD_MIGRATION, fetchArticleEntries, fetchEntry, getRdUser, hasRdSchema, signAttachmentGroups } from "@/lib/research/data";
import { EntryView } from "./entry-view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "R&D entry" };

export default async function EntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const entryId = Number(id);
  const validId = Number.isInteger(entryId) && entryId > 0;
  // Sign-in check, migration check and the entry itself, all at once.
  const [user, schemaOk, entry] = await Promise.all([getRdUser(), hasRdSchema(), validId ? fetchEntry(entryId) : null]);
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

  // Every submission for this entry's article, newest first; all their files signed in one request.
  const all = await fetchArticleEntries(entry.articleId);
  const submissions = all.length ? all : [entry];
  const signed = await signAttachmentGroups(submissions.map((s) => s.attachments));
  return (
    <EntryView
      articleName={entry.articleName}
      submissions={submissions.map((s, i) => ({ entry: s, files: signed[i] }))}
      saved={(await searchParams).saved === "1"}
    />
  );
}
