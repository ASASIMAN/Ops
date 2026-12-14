import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, NeedsMigration } from "@/components/ui/card";
import { RD_MIGRATION, RD_VENDOR_MIGRATION, fetchArticles, fetchVendors, getRdUser, hasRdSchema, hasVendorSchema } from "@/lib/research/data";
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

  const [schemaOk, vendorsOk] = await Promise.all([hasRdSchema(), hasVendorSchema()]);
  const [articles, vendors] = schemaOk
    ? await Promise.all([fetchArticles(), vendorsOk ? fetchVendors() : Promise.resolve(null)])
    : [[], null];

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
        <>
          {!vendorsOk && (
            <p className="as-notice rd-form-card mb-4">
              The Vendor/Supplier field turns on once <code className="font-mono text-xs">{RD_VENDOR_MIGRATION}</code> has
              been run in Supabase. Everything else on the form works now.
            </p>
          )}
          <section className="as-card rd-form-card">
            <TrackerForm initialArticles={articles} initialVendors={vendors} />
          </section>
        </>
      ) : (
        <section className="as-card">
          <NeedsMigration file={RD_MIGRATION} />
        </section>
      )}
    </>
  );
}
