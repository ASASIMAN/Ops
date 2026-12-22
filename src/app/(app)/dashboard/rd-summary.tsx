import Link from "next/link";
import "../research/research.css";
import { EmptyState, NeedsMigration } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import { RD_MIGRATION, fetchEntries, groupByArticle, hasRdSchema } from "@/lib/research/data";
import { SIGN_OFFS } from "@/lib/research/options";
import { entryBrief, formatDay } from "../research/format";
import { PriorityBadge } from "../research/priority-badge";

/**
 * The dashboard for a role whose only section is Research and Development
 * (the "rd" role): where R&D stands, and the articles updated most recently.
 */
export async function RdSummary({ today }: { today: string }) {
  const [schemaOk, { entries, error }] = await Promise.all([hasRdSchema(), fetchEntries()]);
  if (!schemaOk) {
    return (
      <section className="as-card">
        <NeedsMigration file={RD_MIGRATION} />
      </section>
    );
  }
  if (error) {
    return (
      <div className="as-notice as-notice-bad" role="alert">
        Couldn&apos;t load R&amp;D ({error}).
      </div>
    );
  }

  const groups = groupByArticle(entries);
  const latest = groups.map((g) => g.latest);
  const inWeek = new Date(`${today}T00:00:00Z`);
  inWeek.setUTCDate(inWeek.getUTCDate() + 7);
  const weekEnd = inWeek.toISOString().slice(0, 10);

  const urgent = latest.filter((e) => e.priority === "urgent").length;
  const awaiting = latest.filter((e) => e.signOffs.length < SIGN_OFFS.length).length;
  const dueSoon = latest.filter((e) => e.dueDate && e.dueDate <= weekEnd).length;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Articles" value={String(groups.length)} note={`${entries.length} updates in total`} href="/research/projects" />
        <Stat label="Urgent" value={String(urgent)} note="Latest update marked urgent" href="/research/projects" />
        <Stat label="Awaiting sign-off" value={String(awaiting)} note={`Fewer than ${SIGN_OFFS.length} sign-offs on the latest update`} href="/research/projects" />
        <Stat label="Due within 7 days" value={String(dueSoon)} note="Including overdue" href="/research/projects" />
      </div>

      <section className="as-card mt-4">
        <header className="as-card-head">
          <h2 className="as-card-title">Recently updated</h2>
          <Link href="/research/tracker-form" className="as-link text-xs">
            New entry
          </Link>
        </header>
        {groups.length === 0 ? (
          <EmptyState title="No entries yet">
            Submit the <Link href="/research/tracker-form" className="as-link">Project Tracker Form</Link> and it will show here.
          </EmptyState>
        ) : (
          <ul className="rd-cards">
            {groups.slice(0, 6).map(({ latest: e, count }) => (
              <li key={e.articleId}>
                <Link href={`/research/projects/${e.id}`} className="rd-entry-card">
                  <div className="rd-entry-card-top">
                    <span className="rd-entry-card-title">{e.articleName}</span>
                    <PriorityBadge priority={e.priority} />
                  </div>
                  {entryBrief(e) && <p className="rd-brief-text rd-brief-one">{entryBrief(e)}</p>}
                  <p className="rd-entry-card-line">
                    {[
                      `Updated ${formatDay(e.entryDate)}`,
                      e.dueDate ? `Due ${formatDay(e.dueDate)}` : null,
                      `Signed ${e.signOffs.length}/${SIGN_OFFS.length}`,
                      count > 1 ? `${count} updates` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
