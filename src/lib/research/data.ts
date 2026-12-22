import { cache } from "react";
import { canAccessModule } from "@/components/shell/nav-config";
import { getShellContext } from "@/lib/shell/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { RD_BUCKET, type Attachment, type Priority } from "./options";

/**
 * Server-side data access for Research and Development. Like the rest of the
 * app, the tables have RLS with no policies, so everything goes through the
 * service-role client - only after `getRdUser` has checked the role.
 */

export const RD_MODULE = "research_development";
export const RD_MIGRATION = "supabase/migrations/0055_rd_tracking.sql";
export const RD_VENDOR_MIGRATION = "supabase/migrations/0057_rd_vendors.sql";

export interface RdUser {
  email: string;
  role: string;
}

/** The signed-in user, if their role can use Research and Development. */
export async function getRdUser(): Promise<RdUser | null> {
  const { email, role } = await getShellContext();
  if (!email || !canAccessModule(role, RD_MODULE)) return null;
  return { email, role };
}

/*
 * "Has this migration been run?" checks. A migration is never un-run, so once
 * a check passes it is remembered for the life of the server instance and
 * later page loads skip the extra queries entirely. A failing check is asked
 * again next time, so a page notices as soon as the migration has been run.
 */
let rdSchemaReady = false;
let vendorSchemaReady = false;

/** False until migration 0055 has been run. */
export const hasRdSchema = cache(async (): Promise<boolean> => {
  if (rdSchemaReady) return true;
  const supabase = createAdminClient();
  const [entries, articles] = await Promise.all([
    supabase.from("rd_tracking_entries").select("id").limit(1),
    supabase.from("rd_articles").select("id").limit(1),
  ]);
  rdSchemaReady = !entries.error && !articles.error;
  return rdSchemaReady;
});

/**
 * False until migration 0057 (Vendor/Supplier) has been run. Checked once per
 * request: every entry query below picks its columns from it, so the pages
 * keep working before the migration, just without vendors.
 */
export const hasVendorSchema = cache(async (): Promise<boolean> => {
  if (vendorSchemaReady) return true;
  const supabase = createAdminClient();
  const [vendors, column] = await Promise.all([
    supabase.from("rd_vendors").select("id").limit(1),
    supabase.from("rd_tracking_entries").select("vendor_id").limit(1),
  ]);
  vendorSchemaReady = !vendors.error && !column.error;
  return vendorSchemaReady;
});

export interface RdArticle {
  id: number;
  name: string;
}

export async function fetchArticles(): Promise<RdArticle[]> {
  const { data } = await createAdminClient().from("rd_articles").select("id, name").order("name");
  return (data ?? []) as RdArticle[];
}

export type RdVendor = RdArticle;

export async function fetchVendors(): Promise<RdVendor[]> {
  const { data } = await createAdminClient().from("rd_vendors").select("id, name").order("name");
  return (data ?? []) as RdVendor[];
}

export interface RdEntry {
  id: number;
  articleId: number;
  articleName: string;
  vendorId: number | null;
  vendorName: string | null;
  entryDate: string;
  categories: string[];
  categoryOther: string | null;
  discussionPlatforms: string[];
  discussionPlatformOther: string | null;
  asasiNotes: string | null;
  vendorNotes: string | null;
  priority: Priority;
  dueDate: string | null;
  attachments: Attachment[];
  signOffs: string[];
  submittedBy: string | null;
  createdAt: string;
}

const ENTRY_COLUMNS =
  "id, article_id, entry_date, categories, category_other, discussion_platforms, discussion_platform_other, asasi_notes, vendor_notes, priority, due_date, attachments, sign_offs, submitted_by, created_at, rd_articles ( name )";

async function entryColumns(): Promise<string> {
  return (await hasVendorSchema()) ? `${ENTRY_COLUMNS}, vendor_id, rd_vendors ( name )` : ENTRY_COLUMNS;
}

type EntryRow = {
  id: number;
  article_id: number;
  entry_date: string;
  categories: string[] | null;
  category_other: string | null;
  discussion_platforms: string[] | null;
  discussion_platform_other: string | null;
  asasi_notes: string | null;
  vendor_notes: string | null;
  priority: string;
  due_date: string | null;
  attachments: Attachment[] | null;
  sign_offs: string[] | null;
  submitted_by: string | null;
  created_at: string;
  rd_articles: { name: string } | null;
  vendor_id?: number | null;
  rd_vendors?: { name: string } | null;
};

function toEntry(r: EntryRow): RdEntry {
  return {
    id: r.id,
    articleId: r.article_id,
    articleName: r.rd_articles?.name ?? "Unknown article",
    vendorId: r.vendor_id ?? null,
    vendorName: r.rd_vendors?.name ?? null,
    entryDate: r.entry_date,
    categories: r.categories ?? [],
    categoryOther: r.category_other,
    discussionPlatforms: r.discussion_platforms ?? [],
    discussionPlatformOther: r.discussion_platform_other,
    asasiNotes: r.asasi_notes,
    vendorNotes: r.vendor_notes,
    priority: r.priority === "urgent" ? "urgent" : "normal",
    dueDate: r.due_date,
    attachments: Array.isArray(r.attachments) ? r.attachments : [],
    signOffs: r.sign_offs ?? [],
    submittedBy: r.submitted_by,
    createdAt: r.created_at,
  };
}

/** Every entry, newest submission first. */
export async function fetchEntries(): Promise<{ entries: RdEntry[]; error: string | null }> {
  const { data, error } = await createAdminClient()
    .from("rd_tracking_entries")
    .select(await entryColumns())
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) return { entries: [], error: error.message };
  return { entries: (data as unknown as EntryRow[]).map(toEntry), error: null };
}

export async function fetchEntry(id: number): Promise<RdEntry | null> {
  const { data } = await createAdminClient().from("rd_tracking_entries").select(await entryColumns()).eq("id", id).maybeSingle();
  return data ? toEntry(data as unknown as EntryRow) : null;
}

/** Every submission for one article, newest first. */
export async function fetchArticleEntries(articleId: number): Promise<RdEntry[]> {
  const { data } = await createAdminClient()
    .from("rd_tracking_entries")
    .select(await entryColumns())
    .eq("article_id", articleId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  return ((data ?? []) as unknown as EntryRow[]).map(toEntry);
}

/** One article on the list: its latest submission and how many there are. */
export interface RdArticleGroup {
  articleId: number;
  latest: RdEntry;
  count: number;
}

/** Groups entries (newest first) by article, keeping the article order of their latest submission. */
export function groupByArticle(entries: RdEntry[]): RdArticleGroup[] {
  const groups = new Map<number, RdArticleGroup>();
  for (const e of entries) {
    const g = groups.get(e.articleId);
    if (g) g.count += 1;
    else groups.set(e.articleId, { articleId: e.articleId, latest: e, count: 1 });
  }
  return [...groups.values()];
}

export type SignedAttachment = Attachment & { viewUrl: string | null; downloadUrl: string | null };

/**
 * Short-lived links to several entries' files, in ONE Storage request however
 * many files there are: `viewUrl` opens in the browser, `downloadUrl` saves
 * under the original name (the download name is a plain query parameter on
 * the same signed link, not part of the signature).
 */
export async function signAttachmentGroups(groups: Attachment[][]): Promise<SignedAttachment[][]> {
  const paths = [...new Set(groups.flat().map((a) => a.path))];
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await createAdminClient().storage.from(RD_BUCKET).createSignedUrls(paths, 60 * 60);
    for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  }
  return groups.map((files) =>
    files.map((a) => {
      const viewUrl = urls.get(a.path) ?? null;
      let downloadUrl: string | null = null;
      if (viewUrl) {
        const u = new URL(viewUrl);
        u.searchParams.set("download", a.name);
        downloadUrl = u.toString();
      }
      return { ...a, viewUrl, downloadUrl };
    }),
  );
}

/** Short-lived links to one entry's files (see signAttachmentGroups). */
export async function signAttachments(attachments: Attachment[]): Promise<SignedAttachment[]> {
  return (await signAttachmentGroups([attachments]))[0];
}
