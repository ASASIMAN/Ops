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

/** False until migration 0055 has been run. */
export async function hasRdSchema(): Promise<boolean> {
  const supabase = createAdminClient();
  const [entries, articles] = await Promise.all([
    supabase.from("rd_tracking_entries").select("id").limit(1),
    supabase.from("rd_articles").select("id").limit(1),
  ]);
  return !entries.error && !articles.error;
}

export interface RdArticle {
  id: number;
  name: string;
}

export async function fetchArticles(): Promise<RdArticle[]> {
  const { data } = await createAdminClient().from("rd_articles").select("id, name").order("name");
  return (data ?? []) as RdArticle[];
}

export interface RdEntry {
  id: number;
  articleId: number;
  articleName: string;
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
};

function toEntry(r: EntryRow): RdEntry {
  return {
    id: r.id,
    articleId: r.article_id,
    articleName: r.rd_articles?.name ?? "Unknown article",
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
    .select(ENTRY_COLUMNS)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) return { entries: [], error: error.message };
  return { entries: (data as unknown as EntryRow[]).map(toEntry), error: null };
}

export async function fetchEntry(id: number): Promise<RdEntry | null> {
  const { data } = await createAdminClient().from("rd_tracking_entries").select(ENTRY_COLUMNS).eq("id", id).maybeSingle();
  return data ? toEntry(data as unknown as EntryRow) : null;
}

/** Every submission for one article, newest first. */
export async function fetchArticleEntries(articleId: number): Promise<RdEntry[]> {
  const { data } = await createAdminClient()
    .from("rd_tracking_entries")
    .select(ENTRY_COLUMNS)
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

/** Short-lived links to an entry's files: `view` opens in the browser, `download` saves under the original name. */
export async function signAttachments(
  attachments: Attachment[],
): Promise<(Attachment & { viewUrl: string | null; downloadUrl: string | null })[]> {
  const bucket = createAdminClient().storage.from(RD_BUCKET);
  const HOUR = 60 * 60;
  return Promise.all(
    attachments.map(async (a) => {
      const [view, download] = await Promise.all([
        bucket.createSignedUrl(a.path, HOUR),
        bucket.createSignedUrl(a.path, HOUR, { download: a.name }),
      ]);
      return { ...a, viewUrl: view.data?.signedUrl ?? null, downloadUrl: download.data?.signedUrl ?? null };
    }),
  );
}
