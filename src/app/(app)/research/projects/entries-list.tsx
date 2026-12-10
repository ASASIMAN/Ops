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
    <section className="as-card">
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
              <p className="rd-entry-card-cats">{withOther(e.categories, e.categoryOther).join(" · ")}</p>
              <Brief entry={e} />
              <dl className="rd-entry-card-meta">
                <div>
                  <dt>Updated</dt>
                  <dd>{formatDay(e.entryDate)}</dd>
                </div>
                <div>
                  <dt>Due</dt>
                  <dd>{formatDay(e.dueDate)}</dd>
                </div>
                <div>
                  <dt>Sign off</dt>
                  <dd>{signOffSummary(e)}</dd>
                </div>
                <div>
                  <dt>Updates</dt>
                  <dd>{count}</dd>
                </div>
              </dl>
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

/** Two-line preview of the latest notes, plus where it was discussed. */
function Brief({ entry }: { entry: RdEntry }) {
  const brief = entryBrief(entry);
  const platforms = withOther(entry.discussionPlatforms, entry.discussionPlatformOther);
  if (!brief && !platforms.length) return null;
  return (
    <div className="rd-brief">
      {brief ? (
        <p className="rd-brief-text" title={brief}>
          {brief}
        </p>
      ) : (
        <p className="rd-brief-text rd-brief-empty">No notes yet</p>
      )}
      {platforms.length > 0 && <p className="rd-brief-via">Via {platforms.join(", ")}</p>}
    </div>
  );
}

function signOffSummary(e: RdEntry): string {
  return `${e.signOffs.length} of ${SIGN_OFFS.length}`;
}
