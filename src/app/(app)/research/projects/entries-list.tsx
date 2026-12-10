import Link from "next/link";
import type { RdEntry } from "@/lib/research/data";
import { SIGN_OFFS } from "@/lib/research/options";
import { formatDay, formatDayTime, withOther } from "../format";
import { PriorityBadge } from "../priority-badge";
import { PaperclipIcon } from "../rd-icons";
import { EntryRow } from "./entry-row";

/** Every entry: a card per entry on a phone, a table from tablet width up. Each opens the entry page. */
export function EntriesList({ entries }: { entries: RdEntry[] }) {
  return (
    <section className="as-card">
      <header className="as-card-head">
        <h2 className="as-card-title">Entries</h2>
        <p className="as-card-note">
          {entries.length} {entries.length === 1 ? "entry" : "entries"}
        </p>
      </header>

      {/* Phone: one card per entry. */}
      <ul className="rd-cards md:hidden">
        {entries.map((e) => (
          <li key={e.id}>
            <Link href={`/research/projects/${e.id}`} className="rd-entry-card">
              <div className="rd-entry-card-top">
                <span className="rd-entry-card-title">{e.articleName}</span>
                <PriorityBadge priority={e.priority} />
              </div>
              <p className="rd-entry-card-cats">{withOther(e.categories, e.categoryOther).join(" · ")}</p>
              <dl className="rd-entry-card-meta">
                <div>
                  <dt>Date</dt>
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
                  <dt>Files</dt>
                  <dd>{e.attachments.length || "-"}</dd>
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
              <th>Submitted</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <EntryRow key={e.id} href={`/research/projects/${e.id}`}>
                <td>
                  <Link href={`/research/projects/${e.id}`} className="font-medium">
                    {e.articleName}
                  </Link>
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

function signOffSummary(e: RdEntry): string {
  return `${e.signOffs.length} of ${SIGN_OFFS.length}`;
}
