import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmptyState, NeedsMigration } from "@/components/ui/card";
import { RD_MIGRATION, fetchArticleEntries, fetchEntry, getRdUser, hasRdSchema, signAttachments } from "@/lib/research/data";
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

  // Every submission for this entry's article, newest first, each with its own files.
  const all = await fetchArticleEntries(entry.articleId);
  const submissions = all.length ? all : [entry];
  const signed = await Promise.all(submissions.map((s) => signAttachments(s.attachments)));
  return (
    <EntryView
      articleName={entry.articleName}
      submissions={submissions.map((s, i) => ({ entry: s, files: signed[i] }))}
      saved={(await searchParams).saved === "1"}
    />
  );
}
