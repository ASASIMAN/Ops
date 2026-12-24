import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, NeedsMigration } from "@/components/ui/card";
import { RD_MIGRATION, RD_VENDOR_MIGRATION, fetchArticles, fetchVendors, getRdUser, hasRdSchema, hasVendorSchema } from "@/lib/research/data";
import { TrackerForm } from "./tracker-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Project Tracker Form" };

export default async function TrackerFormPage() {
  // Everything the form needs, fetched together with the sign-in check.
  const [user, schemaOk, vendorsOk, articles, vendorList] = await Promise.all([
    getRdUser(),
    hasRdSchema(),
    hasVendorSchema(),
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

  const vendors = vendorsOk ? vendorList : null;

  return (
    <>
      <div className="as-page-head">
        <div>
          <h1 className="as-page-title">Project Tracker Form</h1>
          <p className="as-page-desc max-md:hidden">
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
