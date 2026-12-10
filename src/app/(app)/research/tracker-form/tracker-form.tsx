"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  ATTACHMENT_ACCEPT,
  CATEGORY_OPTIONS,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  PLATFORM_OPTIONS,
  RD_BUCKET,
  SIGN_OFFS,
  attachmentContentType,
  baliDate,
  formatBytes,
  isImageType,
  type Priority,
} from "@/lib/research/options";
import { createClient } from "@/lib/supabase/client";
import { DeleteArticleButton } from "../delete-button";
import { addArticleAction, prepareUploadsAction, submitEntryAction, type EntryField } from "../actions";
import { CloseIcon, FileIcon, FlagIcon, PaperclipIcon } from "../rd-icons";

interface Article {
  id: number;
  name: string;
}

interface PickedFile {
  id: string;
  file: File;
  contentType: string;
  /** Object URL for an image thumbnail; null for documents. */
  previewUrl: string | null;
}

type Errors = Partial<Record<EntryField, string>>;

const ERROR_ORDER: EntryField[] = ["article", "date", "category", "dueDate", "attachments"];

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/**
 * The R&D Tracking Form. Validates inline before anything is sent; on submit
 * it uploads the attachments straight to Supabase Storage (one-time signed
 * URLs from the server), then saves the entry, then shows a confirmation and
 * starts a fresh form.
 */
export function TrackerForm({ initialArticles }: { initialArticles: Article[] }) {
  const [articles, setArticles] = useState(initialArticles);
  const [articleId, setArticleId] = useState("");
  const [date, setDate] = useState(() => baliDate());
  const [categories, setCategories] = useState<string[]>([]);
  const [categoryOtherOn, setCategoryOtherOn] = useState(false);
  const [categoryOther, setCategoryOther] = useState("");
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [platformOtherOn, setPlatformOtherOn] = useState(false);
  const [platformOther, setPlatformOther] = useState("");
  const [asasiNotes, setAsasiNotes] = useState("");
  const [vendorNotes, setVendorNotes] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [dueDate, setDueDate] = useState("");
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [signOffs, setSignOffs] = useState<string[]>([]);

  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: number; article: string } | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const busy = isPending || phase !== null;

  // "+ Add article"
  const [adding, setAdding] = useState(false);
  const [newArticle, setNewArticle] = useState("");
  const [articleSaving, setArticleSaving] = useState(false);
  const [articleError, setArticleError] = useState<string | null>(null);

  const fieldRefs = useRef<Partial<Record<EntryField, HTMLElement | null>>>({});
  const topRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const newArticleRef = useRef<HTMLInputElement>(null);

  // Thumbnails are object URLs; free them when the form goes away.
  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);
  useEffect(() => () => filesRef.current.forEach((f) => f.previewUrl && URL.revokeObjectURL(f.previewUrl)), []);

  useEffect(() => {
    if (adding) newArticleRef.current?.focus();
  }, [adding]);

  const clearError = (field: EntryField) => setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));

  function validate(): Errors {
    const e: Errors = {};
    if (!articleId) e.article = "Choose an article.";
    if (!date) e.date = "Choose a date.";
    if (!categories.length && !(categoryOtherOn && categoryOther.trim())) {
      e.category = categoryOtherOn ? "Describe the other category, or tick one above." : "Pick at least one category.";
    }
    return e;
  }

  function showErrors(e: Errors) {
    setErrors(e);
    const first = ERROR_ORDER.find((f) => e[f]);
    const el = first ? fieldRefs.current[first] : null;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus({ preventScroll: true });
    }
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const rejected: string[] = [];
    const next: PickedFile[] = [];
    for (const file of Array.from(list)) {
      const contentType = attachmentContentType(file.name, file.type);
      if (!contentType) rejected.push(`${file.name} isn't a photo, PDF, Word or Excel file`);
      else if (file.size > MAX_ATTACHMENT_BYTES) rejected.push(`${file.name} is over 20 MB`);
      else if (files.length + next.length >= MAX_ATTACHMENTS) rejected.push(`${file.name} wasn't added (up to ${MAX_ATTACHMENTS} files)`);
      else
        next.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
          file,
          contentType,
          previewUrl: isImageType(contentType) ? URL.createObjectURL(file) : null,
        });
    }
    if (next.length) setFiles((f) => [...f, ...next]);
    setErrors((e) => ({ ...e, attachments: rejected.length ? `${rejected.join("; ")}.` : undefined }));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeFile(id: string) {
    setFiles((list) => {
      const gone = list.find((f) => f.id === id);
      if (gone?.previewUrl) URL.revokeObjectURL(gone.previewUrl);
      return list.filter((f) => f.id !== id);
    });
    clearError("attachments");
  }

  async function saveArticle() {
    if (!newArticle.trim()) {
      setArticleError("Enter the article name.");
      newArticleRef.current?.focus();
      return;
    }
    setArticleSaving(true);
    setArticleError(null);
    const result = await addArticleAction(newArticle);
    setArticleSaving(false);
    if (!result.ok) {
      setArticleError(result.error);
      return;
    }
    setArticles((list) =>
      list.some((a) => a.id === result.article.id)
        ? list
        : [...list, result.article].sort((a, b) => a.name.localeCompare(b.name)),
    );
    setArticleId(String(result.article.id));
    clearError("article");
    setNewArticle("");
    setAdding(false);
  }

  function resetForm() {
    files.forEach((f) => f.previewUrl && URL.revokeObjectURL(f.previewUrl));
    setArticleId("");
    setDate(baliDate());
    setCategories([]);
    setCategoryOtherOn(false);
    setCategoryOther("");
    setPlatforms([]);
    setPlatformOtherOn(false);
    setPlatformOther("");
    setAsasiNotes("");
    setVendorNotes("");
    setPriority("normal");
    setDueDate("");
    setFiles([]);
    setSignOffs([]);
    setErrors({});
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFormError(null);
    setSaved(null);
    const e = validate();
    if (Object.keys(e).length) {
      showErrors(e);
      return;
    }

    startTransition(async () => {
      try {
        const uploaded: { path: string; name: string }[] = [];
        if (files.length) {
          setPhase("Preparing upload…");
          const prep = await prepareUploadsAction(files.map((f) => ({ name: f.file.name, type: f.contentType, size: f.file.size })));
          if (!prep.ok) {
            setFormError(prep.error);
            return;
          }
          const storage = createClient().storage.from(RD_BUCKET);
          for (const [i, u] of prep.uploads.entries()) {
            setPhase(`Uploading ${i + 1} of ${prep.uploads.length}…`);
            const { error } = await storage.uploadToSignedUrl(u.path, u.token, files[i].file, { contentType: u.contentType });
            if (error) {
              setFormError(`${files[i].file.name} didn't upload (${error.message}). Nothing was saved - try again.`);
              return;
            }
            uploaded.push({ path: u.path, name: files[i].file.name });
          }
        }

        setPhase("Saving…");
        const result = await submitEntryAction({
          articleId: Number(articleId),
          entryDate: date,
          categories,
          categoryOther: categoryOtherOn ? categoryOther : "",
          discussionPlatforms: platforms,
          discussionPlatformOther: platformOtherOn ? platformOther : "",
          asasiNotes,
          vendorNotes,
          priority,
          dueDate,
          signOffs,
          attachments: uploaded,
        });
        if (!result.ok) {
          setFormError(result.error);
          if (result.fieldErrors) showErrors(result.fieldErrors);
          return;
        }

        const articleName = articles.find((a) => String(a.id) === articleId)?.name ?? "the article";
        resetForm();
        setSaved({ id: result.id, article: articleName });
        topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        topRef.current?.focus({ preventScroll: true });
      } catch {
        setFormError("Something went wrong while saving. Check your connection and try again.");
      } finally {
        setPhase(null);
      }
    });
  }

  const errorId = (field: EntryField) => (errors[field] ? `rd-error-${field}` : undefined);

  return (
    <form onSubmit={onSubmit} noValidate className="rd-form" aria-busy={busy || undefined}>
      <div ref={topRef} tabIndex={-1} className="rd-form-top">
        {saved && (
          <div className="as-notice as-notice-good" role="status">
            <strong className="font-medium">Entry saved</strong> for {saved.article}. The form is ready for the next one.{" "}
            <Link href={`/research/projects/${saved.id}`} className="as-link">
              View entry
            </Link>
          </div>
        )}
        {formError && (
          <div className="as-notice as-notice-bad" role="alert">
            {formError}
          </div>
        )}
      </div>

      {/* Article */}
      <div className="rd-field">
        <label htmlFor="rd-article" className="rd-label">
          Article <span className="rd-required" aria-hidden>*</span>
        </label>
        <div className="rd-inline">
          <select
            id="rd-article"
            ref={(el) => {
              fieldRefs.current.article = el;
            }}
            className="as-input rd-input"
            value={articleId}
            required
            aria-invalid={!!errors.article || undefined}
            aria-describedby={errorId("article")}
            onChange={(e) => {
              setArticleId(e.target.value);
              clearError("article");
            }}
          >
            <option value="">{articles.length ? "Choose an article" : "No articles yet - add one"}</option>
            {articles.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {!adding && (
            <button type="button" className="as-btn as-btn-quiet rd-tap" onClick={() => setAdding(true)}>
              + Add article
            </button>
          )}
        </div>
        {!adding && articleId && (
          <div className="rd-article-tools">
            <DeleteArticleButton
              key={articleId}
              articleId={Number(articleId)}
              name={articles.find((a) => String(a.id) === articleId)?.name ?? "this article"}
              onDeleted={() => {
                setArticles((list) => list.filter((a) => String(a.id) !== articleId));
                setArticleId("");
              }}
            />
          </div>
        )}
        {adding && (
          <div className="rd-add-article">
            <label htmlFor="rd-new-article" className="rd-sublabel">
              New article name
            </label>
            <div className="rd-inline">
              <input
                id="rd-new-article"
                ref={newArticleRef}
                className="as-input rd-input"
                value={newArticle}
                maxLength={120}
                autoComplete="off"
                aria-invalid={!!articleError || undefined}
                aria-describedby={articleError ? "rd-error-new-article" : undefined}
                onChange={(e) => {
                  setNewArticle(e.target.value);
                  setArticleError(null);
                }}
                onKeyDown={(e) => {
                  // Enter saves the article, not the whole form.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void saveArticle();
                  }
                  if (e.key === "Escape") setAdding(false);
                }}
              />
              <button type="button" className="as-btn rd-tap" onClick={() => void saveArticle()} disabled={articleSaving}>
                {articleSaving ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                className="as-btn as-btn-quiet rd-tap"
                onClick={() => {
                  setAdding(false);
                  setNewArticle("");
                  setArticleError(null);
                }}
              >
                Cancel
              </button>
            </div>
            {articleError && (
              <p id="rd-error-new-article" className="rd-error">
                {articleError}
              </p>
            )}
          </div>
        )}
        {errors.article && (
          <p id="rd-error-article" className="rd-error">
            {errors.article}
          </p>
        )}
      </div>

      {/* Dates */}
      <div className="rd-two">
        <div className="rd-field">
          <label htmlFor="rd-date" className="rd-label">
            Date <span className="rd-required" aria-hidden>*</span>
          </label>
          <input
            id="rd-date"
            type="date"
            ref={(el) => {
              fieldRefs.current.date = el;
            }}
            className="as-input rd-input"
            value={date}
            required
            aria-invalid={!!errors.date || undefined}
            aria-describedby={errorId("date")}
            onChange={(e) => {
              setDate(e.target.value);
              clearError("date");
            }}
          />
          {errors.date && (
            <p id="rd-error-date" className="rd-error">
              {errors.date}
            </p>
          )}
        </div>
        <div className="rd-field">
          <label htmlFor="rd-due" className="rd-label">
            Due date
          </label>
          <input
            id="rd-due"
            type="date"
            ref={(el) => {
              fieldRefs.current.dueDate = el;
            }}
            className="as-input rd-input"
            value={dueDate}
            aria-invalid={!!errors.dueDate || undefined}
            aria-describedby={errorId("dueDate")}
            onChange={(e) => {
              setDueDate(e.target.value);
              clearError("dueDate");
            }}
          />
          {errors.dueDate && (
            <p id="rd-error-dueDate" className="rd-error">
              {errors.dueDate}
            </p>
          )}
        </div>
      </div>

      {/* Category */}
      <fieldset
        className="rd-field"
        ref={(el) => {
          fieldRefs.current.category = el;
        }}
        tabIndex={-1}
        aria-invalid={!!errors.category || undefined}
        aria-describedby={errorId("category")}
      >
        <legend className="rd-label">
          Category <span className="rd-required" aria-hidden>*</span> <span className="rd-hint">Pick one or more</span>
        </legend>
        <div className="rd-choices">
          {CATEGORY_OPTIONS.map((c) => (
            <label key={c} className="rd-choice">
              <input
                type="checkbox"
                checked={categories.includes(c)}
                onChange={() => {
                  setCategories((l) => toggle(l, c));
                  clearError("category");
                }}
              />
              <span>{c}</span>
            </label>
          ))}
          <label className="rd-choice">
            <input
              type="checkbox"
              checked={categoryOtherOn}
              onChange={(e) => {
                setCategoryOtherOn(e.target.checked);
                clearError("category");
              }}
            />
            <span>+ Other</span>
          </label>
        </div>
        {categoryOtherOn && (
          <input
            className="as-input rd-input rd-other"
            aria-label="Other category"
            placeholder="Describe the other category"
            maxLength={200}
            value={categoryOther}
            autoFocus
            onChange={(e) => {
              setCategoryOther(e.target.value);
              clearError("category");
            }}
          />
        )}
        {errors.category && (
          <p id="rd-error-category" className="rd-error">
            {errors.category}
          </p>
        )}
      </fieldset>

      {/* Discussion platform */}
      <fieldset className="rd-field">
        <legend className="rd-label">
          Discussion platform <span className="rd-hint">Pick any</span>
        </legend>
        <div className="rd-choices">
          {PLATFORM_OPTIONS.map((p) => (
            <label key={p} className="rd-choice">
              <input type="checkbox" checked={platforms.includes(p)} onChange={() => setPlatforms((l) => toggle(l, p))} />
              <span>{p}</span>
            </label>
          ))}
          <label className="rd-choice">
            <input type="checkbox" checked={platformOtherOn} onChange={(e) => setPlatformOtherOn(e.target.checked)} />
            <span>+ Other</span>
          </label>
        </div>
        {platformOtherOn && (
          <input
            className="as-input rd-input rd-other"
            aria-label="Other discussion platform"
            placeholder="Describe the other platform"
            maxLength={200}
            value={platformOther}
            autoFocus
            onChange={(e) => setPlatformOther(e.target.value)}
          />
        )}
      </fieldset>

      {/* Notes */}
      <div className="rd-field">
        <label htmlFor="rd-asasi-notes" className="rd-label">
          ASASI notes
        </label>
        <textarea
          id="rd-asasi-notes"
          className="as-input rd-input"
          rows={4}
          maxLength={5000}
          value={asasiNotes}
          onChange={(e) => setAsasiNotes(e.target.value)}
        />
      </div>
      <div className="rd-field">
        <label htmlFor="rd-vendor-notes" className="rd-label">
          Vendor / Supplier notes
        </label>
        <textarea
          id="rd-vendor-notes"
          className="as-input rd-input"
          rows={4}
          maxLength={5000}
          value={vendorNotes}
          onChange={(e) => setVendorNotes(e.target.value)}
        />
      </div>

      {/* Priority */}
      <div className="rd-field" role="group" aria-labelledby="rd-priority-label">
        <span id="rd-priority-label" className="rd-label">
          Priority
        </span>
        <div className="rd-priority">
          {(["normal", "urgent"] as const).map((p) => (
            <button
              key={p}
              type="button"
              className="rd-priority-btn"
              data-priority={p}
              aria-pressed={priority === p}
              onClick={() => setPriority(p)}
            >
              <FlagIcon />
              {p === "normal" ? "Normal" : "Urgent"}
            </button>
          ))}
        </div>
      </div>

      {/* Attachments */}
      <div
        className="rd-field"
        ref={(el) => {
          fieldRefs.current.attachments = el;
        }}
        tabIndex={-1}
      >
        <span className="rd-label" id="rd-attach-label">
          Attachments <span className="rd-hint">Photos, PDF, Word or Excel · up to {MAX_ATTACHMENTS} files, 20 MB each</span>
        </span>
        <input
          ref={fileInputRef}
          id="rd-files"
          type="file"
          multiple
          accept={ATTACHMENT_ACCEPT}
          className="sr-only"
          aria-labelledby="rd-attach-label"
          aria-describedby={errorId("attachments")}
          onChange={(e) => addFiles(e.target.files)}
        />
        {files.length > 0 && (
          <ul className="rd-files">
            {files.map((f) => (
              <li key={f.id} className="rd-file">
                <Thumb file={f} />
                <div className="rd-file-meta">
                  <span className="rd-file-name">{f.file.name}</span>
                  <span className="rd-file-size">{formatBytes(f.file.size)}</span>
                </div>
                <button type="button" className="rd-file-remove" onClick={() => removeFile(f.id)} aria-label={`Remove ${f.file.name}`} disabled={busy}>
                  <CloseIcon />
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.length < MAX_ATTACHMENTS && (
          <label htmlFor="rd-files" className="as-btn as-btn-quiet rd-tap rd-add-files">
            <PaperclipIcon className="h-4 w-4" />
            {files.length ? "Add more files" : "Add photos or documents"}
          </label>
        )}
        {errors.attachments && (
          <p id="rd-error-attachments" className="rd-error">
            {errors.attachments}
          </p>
        )}
      </div>

      {/* Sign off */}
      <fieldset className="rd-field">
        <legend className="rd-label">Sign off</legend>
        <div className="rd-choices">
          {SIGN_OFFS.map((s) => (
            <label key={s.key} className="rd-choice">
              <input type="checkbox" checked={signOffs.includes(s.key)} onChange={() => setSignOffs((l) => toggle(l, s.key))} />
              <span>{s.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="rd-submit-bar">
        <span className="rd-submit-status" aria-live="polite">
          {phase ?? (Object.values(errors).some(Boolean) ? "Check the highlighted fields." : "")}
        </span>
        <button type="submit" className="as-btn rd-submit" disabled={busy} data-pending={busy || undefined}>
          {busy ? "Submitting…" : "Submit"}
        </button>
      </div>
    </form>
  );
}

/** Image thumbnail from the picked file; a document icon for anything else (or an image the browser can't show, like HEIC outside Safari). */
function Thumb({ file }: { file: PickedFile }) {
  const [broken, setBroken] = useState(false);
  if (file.previewUrl && !broken) {
    // eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing for next/image to optimise
    return <img src={file.previewUrl} alt="" className="rd-thumb" onError={() => setBroken(true)} />;
  }
  return (
    <span className="rd-thumb rd-thumb-doc">
      <FileIcon className="h-6 w-6" />
    </span>
  );
}
