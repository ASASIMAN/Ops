"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getRdUser, hasVendorSchema } from "@/lib/research/data";
import {
  CATEGORY_OPTIONS,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  PLATFORM_OPTIONS,
  RD_BUCKET,
  SIGN_OFFS,
  attachmentContentType,
  type Attachment,
} from "@/lib/research/options";
import { createAdminClient } from "@/lib/supabase/admin";

/*
 * Every action re-checks the user and validates its input: they are POST
 * endpoints anyone could call, whatever the form in the browser allows.
 */

const NOT_ALLOWED = "Your account can't use Research and Development.";
const NOT_SET_UP = "Not set up yet - run supabase/migrations/0055_rd_tracking.sql in the Supabase SQL editor.";
const VENDORS_NOT_SET_UP = "Vendors aren't set up yet - run supabase/migrations/0057_rd_vendors.sql in the Supabase SQL editor.";

/** Postgres "relation does not exist" / PostgREST "not in the schema cache": the migration hasn't been run. */
function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? ""));
}

// ------------------------------------------------- articles and vendors

export type SavedItem = { id: number; name: string };
export type AddSavedResult = { ok: true; item: SavedItem } | { ok: false; error: string };

/**
 * Saves a name to one of the form's saved lists (or finds the one already
 * saved under that name, ignoring case) so it's in the dropdown for every
 * later form.
 */
async function addSaved(table: "rd_articles" | "rd_vendors", noun: string, notSetUp: string, rawName: string): Promise<AddSavedResult> {
  const user = await getRdUser();
  if (!user) return { ok: false, error: NOT_ALLOWED };
  const name = String(rawName ?? "").replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: `Enter the ${noun} name.` };
  if (name.length > 120) return { ok: false, error: `Keep the ${noun} name under 120 characters.` };

  const supabase = createAdminClient();
  const { data, error } = await supabase.from(table).insert({ name, created_by: user.email }).select("id, name").single();
  if (!error && data) {
    revalidatePath("/research/tracker-form");
    return { ok: true, item: data };
  }
  if (isMissingTable(error)) return { ok: false, error: notSetUp };
  if (error?.code === "23505") {
    // Already saved (names are unique ignoring case) - select that one instead.
    const { data: existing } = await supabase.from(table).select("id, name");
    const match = (existing ?? []).find((a) => a.name.trim().toLowerCase() === name.toLowerCase());
    if (match) return { ok: true, item: match };
  }
  return { ok: false, error: `Couldn't save the ${noun}. Try again.` };
}

export async function addArticleAction(rawName: string): Promise<AddSavedResult> {
  return addSaved("rd_articles", "article", NOT_SET_UP, rawName);
}

export async function addVendorAction(rawName: string): Promise<AddSavedResult> {
  return addSaved("rd_vendors", "vendor/supplier", VENDORS_NOT_SET_UP, rawName);
}

// ------------------------------------------------------------- attachments

export type PrepareUploadsResult =
  | { ok: true; uploads: { path: string; token: string; contentType: string }[] }
  | { ok: false; error: string };

/**
 * One-time signed upload URLs for this submission's files, all in one fresh
 * folder. The browser uploads straight to Supabase Storage with them, so
 * large photos never pass through this server (Server Actions cap a request
 * at 1 MB).
 */
export async function prepareUploadsAction(files: { name: string; type: string; size: number }[]): Promise<PrepareUploadsResult> {
  const user = await getRdUser();
  if (!user) return { ok: false, error: NOT_ALLOWED };
  if (!Array.isArray(files) || files.length === 0) return { ok: true, uploads: [] };
  if (files.length > MAX_ATTACHMENTS) return { ok: false, error: `Attach up to ${MAX_ATTACHMENTS} files.` };

  const folder = `entries/${randomUUID()}`;
  const planned: { path: string; contentType: string }[] = [];
  for (const [i, f] of files.entries()) {
    const name = String(f?.name ?? "");
    const contentType = attachmentContentType(name, String(f?.type ?? ""));
    if (!contentType) return { ok: false, error: `${name || "A file"} isn't a photo, PDF, Word or Excel file.` };
    if (!(Number(f?.size) > 0) || Number(f.size) > MAX_ATTACHMENT_BYTES) return { ok: false, error: `${name} is over 20 MB.` };
    planned.push({ path: `${folder}/${i + 1}-${safeFileName(name)}`, contentType });
  }

  const bucket = createAdminClient().storage.from(RD_BUCKET);
  const uploads: { path: string; token: string; contentType: string }[] = [];
  for (const p of planned) {
    const { data, error } = await bucket.createSignedUploadUrl(p.path);
    if (error || !data) {
      return {
        ok: false,
        error: /not found/i.test(error?.message ?? "") ? NOT_SET_UP : "Couldn't prepare the upload. Try again.",
      };
    }
    uploads.push({ path: data.path, token: data.token, contentType: p.contentType });
  }
  return { ok: true, uploads };
}

/** Storage keys allow a narrow character set; the original name is kept separately for display and download. */
function safeFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize("NFKD").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) : "";
  return `${base || "file"}${ext ? `.${ext}` : ""}`;
}

// ------------------------------------------------------------------ submit

export interface EntryInput {
  articleId: number | null;
  /** Optional. */
  vendorId: number | null;
  entryDate: string;
  categories: string[];
  categoryOther: string;
  discussionPlatforms: string[];
  discussionPlatformOther: string;
  asasiNotes: string;
  vendorNotes: string;
  priority: string;
  dueDate: string;
  signOffs: string[];
  /** Paths returned by prepareUploadsAction, already uploaded, with their original names. */
  attachments: { path: string; name: string }[];
}

export type EntryField = "article" | "vendor" | "date" | "category" | "dueDate" | "attachments";
export type SubmitEntryResult =
  | { ok: true; id: number }
  | { ok: false; error: string; fieldErrors?: Partial<Record<EntryField, string>> };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ATTACHMENT_PATH = /^entries\/[0-9a-f-]{36}\/\d+-[A-Za-z0-9._-]+$/;

function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function cleanText(value: unknown, max: number): string | null {
  const text = String(value ?? "").trim().slice(0, max);
  return text || null;
}

type Supabase = ReturnType<typeof createAdminClient>;
type Checked =
  | { ok: true; values: Record<string, unknown>; uploads: Attachment[] }
  | { ok: false; result: Extract<SubmitEntryResult, { ok: false }> };

/**
 * Validates a submitted form (new entry or an edit): every field, the chosen
 * article and vendor still existing, and the newly uploaded files. Returns
 * the row values to write and the new attachments.
 */
async function checkEntry(input: EntryInput, supabase: Supabase): Promise<Checked> {
  const fieldErrors: Partial<Record<EntryField, string>> = {};
  const articleId = Number(input?.articleId);
  if (!Number.isInteger(articleId) || articleId <= 0) fieldErrors.article = "Choose an article.";
  const vendorId = input?.vendorId == null || (input.vendorId as unknown) === "" ? null : Number(input.vendorId);
  if (vendorId !== null && !(Number.isInteger(vendorId) && vendorId > 0)) fieldErrors.vendor = "Choose a vendor/supplier from the list.";
  const entryDate = String(input?.entryDate ?? "");
  if (!isRealDate(entryDate)) fieldErrors.date = "Choose a date.";
  const dueDate = String(input?.dueDate ?? "");
  if (dueDate && !isRealDate(dueDate)) fieldErrors.dueDate = "Enter a valid due date.";

  const categories = CATEGORY_OPTIONS.filter((c) => input?.categories?.includes(c));
  const categoryOther = cleanText(input?.categoryOther, 200);
  if (!categories.length && !categoryOther) fieldErrors.category = "Pick at least one category.";
  const discussionPlatforms = PLATFORM_OPTIONS.filter((p) => input?.discussionPlatforms?.includes(p));
  const discussionPlatformOther = cleanText(input?.discussionPlatformOther, 200);
  const signOffs = SIGN_OFFS.map((s) => s.key).filter((k) => input?.signOffs?.includes(k));
  const priority = input?.priority === "urgent" ? "urgent" : "normal";

  // New attachments: only files this app handed out upload URLs for (one
  // folder per submission), and only if they really are in storage - type
  // and size are read back from storage, not taken from the browser.
  const requested = Array.isArray(input?.attachments) ? input.attachments.slice(0, MAX_ATTACHMENTS) : [];
  const uploads: Attachment[] = [];
  if (requested.length) {
    const folders = new Set(requested.map((a) => String(a?.path ?? "").split("/").slice(0, 2).join("/")));
    if (folders.size !== 1 || !requested.every((a) => ATTACHMENT_PATH.test(String(a?.path ?? "")))) {
      fieldErrors.attachments = "The attachments couldn't be matched to this upload. Remove them and add them again.";
    } else {
      const folder = [...folders][0];
      const { data: stored, error } = await supabase.storage.from(RD_BUCKET).list(folder, { limit: 100 });
      if (error) return { ok: false, result: { ok: false, error: "Couldn't check the uploaded files. Try again." } };
      const byName = new Map((stored ?? []).map((o) => [o.name, o]));
      for (const a of requested) {
        const object = byName.get(a.path.slice(folder.length + 1));
        if (!object) {
          fieldErrors.attachments = "Some files didn't finish uploading. Remove them and add them again.";
          break;
        }
        const meta = (object.metadata ?? {}) as { mimetype?: string; size?: number };
        uploads.push({
          path: a.path,
          name: cleanText(a.name, 200) ?? object.name,
          type: meta.mimetype ?? attachmentContentType(object.name, "") ?? "application/octet-stream",
          size: Number(meta.size) || 0,
        });
      }
    }
  }

  const invalid = (errors: Partial<Record<EntryField, string>>): Checked => ({
    ok: false,
    result: { ok: false, error: "Check the highlighted fields.", fieldErrors: errors },
  });
  if (Object.keys(fieldErrors).length) return invalid(fieldErrors);

  const { data: article, error: articleError } = await supabase.from("rd_articles").select("id").eq("id", articleId).maybeSingle();
  if (isMissingTable(articleError)) return { ok: false, result: { ok: false, error: NOT_SET_UP } };
  if (!article) return invalid({ article: "That article no longer exists. Choose another." });
  if (vendorId !== null) {
    const { data: vendor, error: vendorError } = await supabase.from("rd_vendors").select("id").eq("id", vendorId).maybeSingle();
    if (isMissingTable(vendorError)) return { ok: false, result: { ok: false, error: VENDORS_NOT_SET_UP } };
    if (!vendor) return invalid({ vendor: "That vendor/supplier no longer exists. Choose another." });
  }

  return {
    ok: true,
    uploads,
    values: {
      article_id: articleId,
      entry_date: entryDate,
      categories,
      category_other: categoryOther,
      discussion_platforms: discussionPlatforms,
      discussion_platform_other: discussionPlatformOther,
      asasi_notes: cleanText(input?.asasiNotes, 5000),
      vendor_notes: cleanText(input?.vendorNotes, 5000),
      priority,
      due_date: dueDate || null,
      sign_offs: signOffs,
      // Only sent when chosen, so the form still saves before migration 0057.
      ...(vendorId !== null ? { vendor_id: vendorId } : {}),
    },
  };
}

export async function submitEntryAction(input: EntryInput): Promise<SubmitEntryResult> {
  const user = await getRdUser();
  if (!user) return { ok: false, error: NOT_ALLOWED };

  const supabase = createAdminClient();
  const checked = await checkEntry(input, supabase);
  if (!checked.ok) return checked.result;

  const { data, error } = await supabase
    .from("rd_tracking_entries")
    .insert({ ...checked.values, attachments: checked.uploads, submitted_by: user.email })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: isMissingTable(error) ? NOT_SET_UP : "Couldn't save the entry. Try again." };

  revalidatePath("/research/projects");
  return { ok: true, id: data.id };
}

/**
 * Saves changes to an existing entry. `keepAttachments` are the paths of its
 * current files that stay; any current file not listed is removed from
 * storage once the change is saved. New files come in `attachments`, as on
 * a new entry.
 */
export async function updateEntryAction(rawId: number, input: EntryInput & { keepAttachments: string[] }): Promise<SubmitEntryResult> {
  const user = await getRdUser();
  if (!user) return { ok: false, error: NOT_ALLOWED };
  const id = positiveId(rawId);
  if (!id) return { ok: false, error: "That entry doesn't exist." };

  const supabase = createAdminClient();
  const { data: current, error: readError } = await supabase.from("rd_tracking_entries").select("id, attachments").eq("id", id).maybeSingle();
  if (isMissingTable(readError)) return { ok: false, error: NOT_SET_UP };
  if (!current) return { ok: false, error: "That entry was deleted. Nothing was saved." };

  const checked = await checkEntry(input, supabase);
  if (!checked.ok) return checked.result;

  // Only files already on this entry can be kept - never a path from elsewhere.
  const currentFiles = (Array.isArray(current.attachments) ? current.attachments : []) as Attachment[];
  const keep = new Set(Array.isArray(input?.keepAttachments) ? input.keepAttachments.map(String) : []);
  const kept = currentFiles.filter((a) => keep.has(a.path));
  const removed = currentFiles.filter((a) => !keep.has(a.path)).map((a) => a.path);
  const attachments = [...kept, ...checked.uploads];
  if (attachments.length > MAX_ATTACHMENTS) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: { attachments: `Attach up to ${MAX_ATTACHMENTS} files.` } };
  }

  const values = { ...checked.values, attachments } as Record<string, unknown>;
  // A vendor that was cleared on the form is cleared on the entry too (when the column exists).
  if (!("vendor_id" in values) && (await hasVendorSchema())) values.vendor_id = null;

  const { error } = await supabase.from("rd_tracking_entries").update(values).eq("id", id);
  if (error) return { ok: false, error: isMissingTable(error) ? NOT_SET_UP : "Couldn't save the changes. Try again." };
  await removeFiles(removed);

  revalidateRd();
  revalidatePath(`/research/projects/${id}`);
  return { ok: true, id };
}

// ------------------------------------------------------------------ delete

export type DeleteResult = { ok: true; next: number | null } | { ok: false; error: string };

function positiveId(raw: unknown): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Removes stored files; a file that is already gone is not an error. */
async function removeFiles(paths: string[]): Promise<void> {
  if (!paths.length) return;
  await createAdminClient().storage.from(RD_BUCKET).remove(paths);
}

function attachmentPaths(rows: { attachments: unknown }[]): string[] {
  return rows.flatMap((r) =>
    Array.isArray(r.attachments) ? (r.attachments as Attachment[]).map((a) => a?.path).filter((p): p is string => typeof p === "string") : [],
  );
}

function revalidateRd() {
  revalidatePath("/research/projects");
  revalidatePath("/research/tracker-form");
}

/**
 * Deletes one submission (update) and its files. `next` is the article's
 * latest remaining submission, or null when none is left (the article itself
 * stays, so it is still in the form's dropdown).
 */
export async function deleteEntryAction(rawId: number): Promise<DeleteResult> {
  if (!(await getRdUser())) return { ok: false, error: NOT_ALLOWED };
  const id = positiveId(rawId);
  if (!id) return { ok: false, error: "That entry doesn't exist." };

  const supabase = createAdminClient();
  const { data: entry, error: readError } = await supabase.from("rd_tracking_entries").select("id, article_id, attachments").eq("id", id).maybeSingle();
  if (isMissingTable(readError)) return { ok: false, error: NOT_SET_UP };
  if (!entry) return { ok: false, error: "That entry was already deleted." };

  const { error } = await supabase.from("rd_tracking_entries").delete().eq("id", id);
  if (error) return { ok: false, error: "Couldn't delete the entry. Try again." };
  await removeFiles(attachmentPaths([entry]));

  const { data: next } = await supabase
    .from("rd_tracking_entries")
    .select("id")
    .eq("article_id", entry.article_id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  revalidateRd();
  return { ok: true, next: next?.id ?? null };
}

/** Deletes an article with every submission for it and all their files. */
export async function deleteArticleAction(rawId: number): Promise<DeleteResult> {
  if (!(await getRdUser())) return { ok: false, error: NOT_ALLOWED };
  const id = positiveId(rawId);
  if (!id) return { ok: false, error: "That article doesn't exist." };

  const supabase = createAdminClient();
  const { data: entries, error: readError } = await supabase.from("rd_tracking_entries").select("attachments").eq("article_id", id);
  if (isMissingTable(readError)) return { ok: false, error: NOT_SET_UP };
  if (readError) return { ok: false, error: "Couldn't delete the article. Try again." };

  // Entries first: the article reference is "on delete restrict".
  const { error: entriesError } = await supabase.from("rd_tracking_entries").delete().eq("article_id", id);
  if (entriesError) return { ok: false, error: "Couldn't delete the article's entries. Try again." };
  const { error } = await supabase.from("rd_articles").delete().eq("id", id);
  if (error) return { ok: false, error: "Couldn't delete the article. Try again." };
  await removeFiles(attachmentPaths(entries ?? []));

  revalidateRd();
  return { ok: true, next: null };
}

/** Deletes a saved vendor/supplier. Its entries stay; they just no longer name a vendor. */
export async function deleteVendorAction(rawId: number): Promise<DeleteResult> {
  if (!(await getRdUser())) return { ok: false, error: NOT_ALLOWED };
  const id = positiveId(rawId);
  if (!id) return { ok: false, error: "That vendor/supplier doesn't exist." };

  const { error } = await createAdminClient().from("rd_vendors").delete().eq("id", id);
  if (isMissingTable(error)) return { ok: false, error: VENDORS_NOT_SET_UP };
  if (error) return { ok: false, error: "Couldn't delete the vendor/supplier. Try again." };

  revalidateRd();
  return { ok: true, next: null };
}
