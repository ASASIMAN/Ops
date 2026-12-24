import Link from "next/link";
import type { RdArticleGroup, RdEntry } from "@/lib/research/data";
import { SIGN_OFFS } from "@/lib/research/options";
import { entryBrief, formatDay, formatDayTime, withOther } from "../format";
import { PriorityBadge } from "../priority-badge";
import { PaperclipIcon } from "../rd-icons";
import { EntryRow } from "./entry-row";

/**
 * One row per article, showing its latest submission: a card per article on
 * a phone, a table from tablet width up. Each opens the article's entry page,
 * which lists every submission.
 */
export function EntriesList({ groups }: { groups: RdArticleGroup[] }) {
  return (
    <section className="as-card rd-entries">
      <header className="as-card-head">
        <h2 className="as-card-title">Entries</h2>
        <p className="as-card-note">
          {groups.length} {groups.length === 1 ? "article" : "articles"}
        </p>
      </header>

      {/* Phone: one card per article. */}
      <ul className="rd-cards md:hidden">
        {groups.map(({ latest: e, count }) => (
          <li key={e.articleId}>
            <Link href={`/research/projects/${e.id}`} className="rd-entry-card">
              <div className="rd-entry-card-top">
                <span className="rd-entry-card-title">{e.articleName}</span>
                <PriorityBadge priority={e.priority} />
              </div>
              <Brief entry={e} />
              <p className="rd-entry-card-line">
                {[
                  withOther(e.categories, e.categoryOther).join(", "),
                  e.dueDate ? `Due ${formatDay(e.dueDate)}` : null,
                  count > 1 ? `${count} updates` : null,
                  e.attachments.length ? `${e.attachments.length} ${e.attachments.length === 1 ? "file" : "files"}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="rd-entry-foot">
                <span>{e.vendorName ?? "No vendor"}</span>
                <SignOffProgress entry={e} />
              </div>
            </Link>
          </li>
        ))}
      </ul>

      {/* Tablet and up: the table. */}
      <div className="as-table-wrap hidden md:block">
        <table className="as-table">
          <thead>
            <tr>
              <th>Article</th>
              <th>Vendor/Supplier</th>
              <th>Date</th>
              <th>Category</th>
              <th>Priority</th>
              <th>Due</th>
              <th>Sign off</th>
              <th className="as-num">Files</th>
              <th>Last update</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(({ latest: e, count }) => (
              <EntryRow key={e.articleId} href={`/research/projects/${e.id}`}>
                <td className="rd-article-cell">
                  <Link href={`/research/projects/${e.id}`} className="font-medium">
                    {e.articleName}
                  </Link>
                  {count > 1 && <span className="rd-updates-count">{count} updates</span>}
                  <Brief entry={e} />
                </td>
                <td>{e.vendorName ?? "-"}</td>
                <td className="whitespace-nowrap">{formatDay(e.entryDate)}</td>
                <td>{withOther(e.categories, e.categoryOther).join(", ")}</td>
                <td>
                  <PriorityBadge priority={e.priority} />
                </td>
                <td className="whitespace-nowrap">{formatDay(e.dueDate)}</td>
                <td className="whitespace-nowrap">{signOffSummary(e)}</td>
                <td className="as-num">
                  {e.attachments.length ? (
                    <span className="inline-flex items-center gap-1">
                      <PaperclipIcon className="h-3.5 w-3.5" />
                      {e.attachments.length}
                    </span>
                  ) : (
                    "-"
                  )}
                </td>
                <td className="whitespace-nowrap text-muted">
                  {formatDayTime(e.createdAt)}
                  {e.submittedBy && <span className="block text-xs">{e.submittedBy}</span>}
                </td>
              </EntryRow>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Short preview of the latest notes: one line in the table, two on a phone card. */
function Brief({ entry }: { entry: RdEntry }) {
  const brief = entryBrief(entry);
  if (!brief) return null;
  return (
    <div className="rd-brief">
      <p className="rd-brief-text" title={brief}>
        {brief}
      </p>
    </div>
  );
}

/** Phone cards: one dot per sign-off, filled once given. */
function SignOffProgress({ entry }: { entry: RdEntry }) {
  return (
    <span className="rd-progress">
      {SIGN_OFFS.map((s) => (
        <i key={s.key} aria-hidden data-done={entry.signOffs.includes(s.key)} />
      ))}
      <span>
        {entry.signOffs.length}/{SIGN_OFFS.length} signed
      </span>
    </span>
  );
}

function signOffSummary(e: RdEntry): string {
  return `${e.signOffs.length} of ${SIGN_OFFS.length}`;
}
