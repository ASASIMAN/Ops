import Link from "next/link";
import type { RdEntry } from "@/lib/research/data";
import { SIGN_OFFS, formatBytes, isImageType, type Attachment } from "@/lib/research/options";
import { entryBrief, formatDay, formatDayTime, withOther } from "../../format";
import { PriorityBadge } from "../../priority-badge";
import { DeleteArticleButton, DeleteEntryButton } from "../../delete-button";
import { ClockIcon, FileIcon, PencilIcon } from "../../rd-icons";

export type SignedAttachment = Attachment & { viewUrl: string | null; downloadUrl: string | null };

export interface Submission {
  entry: RdEntry;
  files: SignedAttachment[];
}

/**
 * An article's entry: every submission of the form for that article, newest
 * first, one compact card each. The latest is open; earlier ones are
 * collapsed to a one-line summary and expand on tap.
 */
export function EntryView({
  articleName,
  submissions,
  saved = false,
}: {
  articleName: string;
  submissions: Submission[];
  /** Just came back from editing an update. */
  saved?: boolean;
}) {
  const latest = submissions[0].entry;
  const total = submissions.length;
  return (
    <>
      <div className="rd-entry-head">
        <Link href="/research/projects" className="as-link">
          ← All entries
        </Link>
        <div className="rd-entry-head-row">
          <h1 className="as-page-title">{articleName}</h1>
          <PriorityBadge priority={latest.priority} />
        </div>
        <p className="rd-entry-head-meta">
          {total} {total === 1 ? "update" : "updates"} · last {formatDayTime(latest.createdAt)}
          {latest.submittedBy ? ` by ${latest.submittedBy}` : ""}
          {" · "}
          <DeleteArticleButton articleId={latest.articleId} name={articleName} updates={total} redirectTo="/research/projects" />
        </p>
      </div>

      {saved && (
        <p className="as-notice as-notice-good mb-4" role="status">
          Changes saved.
        </p>
      )}

      <ol className="rd-updates">
        {submissions.map(({ entry, files }, i) => (
          <li key={entry.id} id={`update-${entry.id}`}>
            <details className="as-card rd-update" open={i === 0}>
              <summary className="rd-update-head">
                <span className="rd-update-title">
                  Update {total - i}
                  {i === 0 && <span className="as-badge">Latest</span>}
                </span>
                <span className="rd-update-meta">
                  {formatDayTime(entry.createdAt)}
                  {entry.submittedBy ? ` · ${entry.submittedBy}` : ""}
                </span>
                {i > 0 && <span className="rd-update-brief">{entryBrief(entry, 140) ?? "No notes"}</span>}
              </summary>
              <SubmissionBody entry={entry} files={files} />
              <div className="rd-update-foot">
                <Link href={`/research/projects/${entry.id}/edit`} className="as-btn as-btn-quiet as-btn-sm rd-edit-btn">
                  <PencilIcon className="h-3.5 w-3.5" />
                  Edit update
                </Link>
                <DeleteEntryButton entryId={entry.id} onlyUpdate={total === 1} />
              </div>
            </details>
          </li>
        ))}
      </ol>
    </>
  );
}

/** One submission: a line of facts, both notes side by side, sign-offs and files. */
function SubmissionBody({ entry, files }: Submission) {
  const images = files.filter((f) => isImageType(f.type) && f.viewUrl);
  const documents = files.filter((f) => !images.includes(f));
  const categories = withOther(entry.categories, entry.categoryOther);
  const platforms = withOther(entry.discussionPlatforms, entry.discussionPlatformOther);

  return (
    <div className="rd-update-body">
      <dl className="rd-facts">
        {entry.vendorName && <Fact label="Vendor/Supplier">{entry.vendorName}</Fact>}
        <Fact label="Date">{formatDay(entry.entryDate)}</Fact>
        <Fact label="Due">{formatDay(entry.dueDate)}</Fact>
        <Fact label="Priority">
          <PriorityBadge priority={entry.priority} />
        </Fact>
        <Fact label="Category">{categories.length ? categories.join(", ") : "-"}</Fact>
        <Fact label="Discussed on">{platforms.length ? platforms.join(", ") : "-"}</Fact>
      </dl>

      {/* Phone only (see mobile.css): the same facts as a row of pills. */}
      <ul className="rd-fact-pills" aria-label="Details">
        {entry.vendorName && <FactPill label="Vendor">{entry.vendorName}</FactPill>}
        <FactPill label="Date">{formatDay(entry.entryDate)}</FactPill>
        {entry.dueDate && (
          <FactPill label="Due">
            <ClockIcon className="rd-fact-pill-icon" />
            {formatDay(entry.dueDate)}
          </FactPill>
        )}
        <li className="rd-fact-pill">
          <PriorityBadge priority={entry.priority} />
        </li>
        {categories.map((c) => (
          <li key={`c-${c}`} className="rd-fact-pill">
            {c}
          </li>
        ))}
        {platforms.map((p) => (
          <FactPill key={`p-${p}`} label="Discussed">
            {p}
          </FactPill>
        ))}
      </ul>

      <div className="rd-notes-pair">
        <Note label="ASASI notes" text={entry.asasiNotes} />
        <Note label="Vendor / Supplier notes" text={entry.vendorNotes} />
      </div>

      <div className="rd-update-row">
        <span className="rd-label">
          Sign off {entry.signOffs.length}/{SIGN_OFFS.length}
        </span>
        <ul className="rd-signoff-chips">
          {SIGN_OFFS.map((s) => {
            const done = entry.signOffs.includes(s.key);
            return (
              <li key={s.key} data-done={done}>
                <span aria-hidden>{done ? "✓" : "○"}</span> {s.label}
                <span className="sr-only">{done ? ": signed off" : ": not signed off"}</span>
              </li>
            );
          })}
        </ul>
      </div>

      {files.length > 0 && (
        <div className="rd-update-row">
          <span className="rd-label">Files {files.length}</span>
          <ul className="rd-file-chips">
            {images.map((f) => (
              <li key={f.path}>
                <a href={f.viewUrl!} target="_blank" rel="noreferrer" className="rd-mini-thumb" title={f.name}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed Storage URL */}
                  <img src={f.viewUrl!} alt={f.name} loading="lazy" />
                </a>
              </li>
            ))}
            {documents.map((f) => (
              <li key={f.path}>
                {f.downloadUrl ? (
                  <a href={f.downloadUrl} className="rd-doc-chip" title={`Download ${f.name}`}>
                    <FileIcon className="h-4 w-4 flex-none" />
                    <span className="rd-doc-chip-name">{f.name}</span>
                    <span className="text-muted">{formatBytes(f.size)}</span>
                  </a>
                ) : (
                  <span className="rd-doc-chip text-muted">{f.name} (missing)</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function FactPill({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <li className="rd-fact-pill">
      {/* Shown to screen readers only: on screen a pill is just its value. */}
      <span className="sr-only">{label}: </span>
      {children}
    </li>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Note({ label, text }: { label: string; text: string | null }) {
  return (
    <div className="rd-note">
      <span className="rd-label">{label}</span>
      {text ? <p className="rd-notes">{text}</p> : <p className="rd-notes text-muted">-</p>}
    </div>
  );
}
