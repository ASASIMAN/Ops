import Link from "next/link";
import { EmptyState } from "@/components/ui/card";
import type { RdEntry } from "@/lib/research/data";
import { SIGN_OFFS, formatBytes, isImageType, type Attachment } from "@/lib/research/options";
import { formatDay, formatDayTime, withOther } from "../../format";
import { PriorityBadge } from "../../priority-badge";
import { FileIcon } from "../../rd-icons";

export type SignedAttachment = Attachment & { viewUrl: string | null; downloadUrl: string | null };

export interface Submission {
  entry: RdEntry;
  files: SignedAttachment[];
}

/**
 * An article's entry: every submission of the form for that article, newest
 * first. Each shows its own details, notes, sign-offs and attachments
 * (short-lived signed links).
 */
export function EntryView({
  articleName,
  submissions,
}: {
  articleName: string;
  submissions: Submission[];
}) {
  const latest = submissions[0].entry;
  const total = submissions.length;
  return (
    <>
      <div className="as-page-head">
        <div>
          <Link href="/research/projects" className="as-link">
            ← All entries
          </Link>
          <h1 className="as-page-title mt-3">{articleName}</h1>
          <p className="as-page-desc">
            {total} {total === 1 ? "update" : "updates"} · last updated {formatDayTime(latest.createdAt)}
            {latest.submittedBy ? ` by ${latest.submittedBy}` : ""}
          </p>
        </div>
        <PriorityBadge priority={latest.priority} />
      </div>

      <ol className="rd-timeline">
        {submissions.map(({ entry, files }, i) => (
          <li key={entry.id} id={`update-${entry.id}`} className="rd-timeline-item">
            <div className="rd-timeline-head">
              <h2 className="rd-timeline-title">
                Update {total - i}
                {i === 0 && <span className="as-badge">Latest</span>}
              </h2>
              <p className="rd-timeline-meta">
                Submitted {formatDayTime(entry.createdAt)}
                {entry.submittedBy ? ` by ${entry.submittedBy}` : ""} · #{entry.id}
              </p>
            </div>
            <SubmissionView entry={entry} files={files} />
          </li>
        ))}
      </ol>
    </>
  );
}

/** One submission in full. */
function SubmissionView({ entry, files }: Submission) {
  const images = files.filter((f) => isImageType(f.type) && f.viewUrl);
  const documents = files.filter((f) => !images.includes(f));
  const categories = withOther(entry.categories, entry.categoryOther);
  const platforms = withOther(entry.discussionPlatforms, entry.discussionPlatformOther);

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="grid content-start gap-4">
          <section className="as-card">
            <header className="as-card-head">
              <h2 className="as-card-title">Details</h2>
            </header>
            <dl className="rd-details">
              <div>
                <dt>Date</dt>
                <dd>{formatDay(entry.entryDate)}</dd>
              </div>
              <div>
                <dt>Priority</dt>
                <dd>
                  <PriorityBadge priority={entry.priority} />
                </dd>
              </div>
              <div>
                <dt>Due date</dt>
                <dd>{formatDay(entry.dueDate)}</dd>
              </div>
              <div>
                <dt>Category</dt>
                <dd>{categories.length ? <Tags values={categories} /> : "-"}</dd>
              </div>
              <div>
                <dt>Discussion platform</dt>
                <dd>{platforms.length ? <Tags values={platforms} /> : "-"}</dd>
              </div>
            </dl>
          </section>

          <section className="as-card">
            <header className="as-card-head">
              <h2 className="as-card-title">ASASI notes</h2>
            </header>
            <Notes text={entry.asasiNotes} />
          </section>
          <section className="as-card">
            <header className="as-card-head">
              <h2 className="as-card-title">Vendor / Supplier notes</h2>
            </header>
            <Notes text={entry.vendorNotes} />
          </section>
        </div>

        <div className="grid content-start gap-4">
          <section className="as-card">
            <header className="as-card-head">
              <h2 className="as-card-title">Sign off</h2>
              <p className="as-card-note">
                {entry.signOffs.length} of {SIGN_OFFS.length}
              </p>
            </header>
            <ul className="rd-signoffs">
              {SIGN_OFFS.map((s) => {
                const done = entry.signOffs.includes(s.key);
                return (
                  <li key={s.key} data-done={done}>
                    <span className="rd-signoff-mark" aria-hidden>
                      {done ? "✓" : ""}
                    </span>
                    {s.label}
                    <span className="sr-only">{done ? ": signed off" : ": not signed off"}</span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="as-card">
            <header className="as-card-head">
              <h2 className="as-card-title">Attachments</h2>
              <p className="as-card-note">
                {files.length ? `${files.length} ${files.length === 1 ? "file" : "files"} · links last an hour` : "None"}
              </p>
            </header>
            {files.length === 0 ? (
              <EmptyState title="No attachments" />
            ) : (
              <div className="as-card-pad grid gap-4">
                {images.length > 0 && (
                  <ul className="rd-gallery">
                    {images.map((f) => (
                      <li key={f.path}>
                        <a href={f.viewUrl!} target="_blank" rel="noreferrer" className="rd-gallery-item">
                          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed Storage URL */}
                          <img src={f.viewUrl!} alt={f.name} loading="lazy" />
                          <span className="rd-file-name">{f.name}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {documents.length > 0 && (
                  <ul className="rd-files">
                    {documents.map((f) => (
                      <li key={f.path} className="rd-file">
                        <span className="rd-thumb rd-thumb-doc">
                          <FileIcon className="h-6 w-6" />
                        </span>
                        <div className="rd-file-meta">
                          <span className="rd-file-name">{f.name}</span>
                          <span className="rd-file-size">{formatBytes(f.size)}</span>
                        </div>
                        {f.downloadUrl ? (
                          <a href={f.downloadUrl} className="as-btn as-btn-quiet rd-tap">
                            Download
                          </a>
                        ) : (
                          <span className="text-xs text-muted">Missing</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Tags({ values }: { values: string[] }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {values.map((v) => (
        <span key={v} className="as-badge">
          {v}
        </span>
      ))}
    </span>
  );
}

function Notes({ text }: { text: string | null }) {
  return text ? <p className="as-card-pad rd-notes">{text}</p> : <EmptyState title="No notes" />;
}
