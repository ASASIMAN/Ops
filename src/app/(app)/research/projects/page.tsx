import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, NeedsMigration } from "@/components/ui/card";
import { RD_MIGRATION, fetchEntries, getRdUser, groupByArticle, hasRdSchema } from "@/lib/research/data";
import { EntriesList } from "./entries-list";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "R&D Project Tracking" };

export default async function ProjectsPage() {
  // The entries load at the same time as the sign-in check, not after it.
  const [user, schemaOk, loaded] = await Promise.all([getRdUser(), hasRdSchema(), fetchEntries()]);
  if (!user) {
    return (
      <EmptyState title="Not part of your role">
        Research and Development is open to admin and ops.
      </EmptyState>
    );
  }

  const { entries, error } = schemaOk ? loaded : { entries: [], error: null };

  return (
    <>
      <div className="as-page-head rd-head">
        <div>
          <h1 className="as-page-title">R&amp;D Project Tracking</h1>
          <p className="as-page-desc max-md:hidden">
            One entry per article, most recently updated first. Submitting the form again for an article adds an update to its entry. Open one to see every update.
          </p>
        </div>
        <Link href="/research/tracker-form" className="as-btn rd-tap">
          <span className="md:hidden">New</span>
          <span className="max-md:hidden">New entry</span>
        </Link>
      </div>

      {!schemaOk ? (
        <section className="as-card">
          <NeedsMigration file={RD_MIGRATION} />
        </section>
      ) : error ? (
        <div className="as-notice as-notice-bad" role="alert">
          Couldn&apos;t load the entries ({error}).
        </div>
      ) : !entries.length ? (
        <section className="as-card">
          <EmptyState title="No entries yet">
            Submit the <Link href="/research/tracker-form" className="as-link">Project Tracker Form</Link> and it will show here.
          </EmptyState>
        </section>
      ) : (
        <EntriesList groups={groupByArticle(entries)} />
      )}
    </>
  );
}

