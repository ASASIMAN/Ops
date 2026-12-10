import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, NeedsMigration } from "@/components/ui/card";
import { RD_MIGRATION, fetchArticles, getRdUser, hasRdSchema } from "@/lib/research/data";
import { TrackerForm } from "./tracker-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Project Tracker Form" };

export default async function TrackerFormPage() {
  const user = await getRdUser();
  if (!user) {
    return (
      <EmptyState title="Not part of your role">
        Research and Development is open to admin and ops.
      </EmptyState>
    );
  }

  const schemaOk = await hasRdSchema();
  const articles = schemaOk ? await fetchArticles() : [];

  return (
    <>
      <div className="as-page-head">
        <div>
          <h1 className="as-page-title">Project Tracker Form</h1>
          <p className="as-page-desc">
            Log an R&amp;D change for an article: what changed, where it was discussed, notes from both sides and who has
            signed off. Fields marked * are required.
          </p>
        </div>
        <Link href="/research/projects" className="as-link">
          See all entries
        </Link>
      </div>

      {schemaOk ? (
        <section className="as-card rd-form-card">
          <TrackerForm initialArticles={articles} />
        </section>
      ) : (
        <section className="as-card">
          <NeedsMigration file={RD_MIGRATION} />
        </section>
      )}
    </>
  );
}
