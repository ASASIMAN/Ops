import { fetchSheetTabValues, sheetsConfigured } from "@/lib/google/sheets";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseKolTab, planKolSync, sheetFields, type AppKol } from "./kol-sheet";

/** The master sheet, "ASASI Marketing & Financial Report", and its KOL tab. */
export const MASTER_SHEET_ID = process.env.MASTER_SHEET_ID || "1NqH1k7trCAUQ_KPgiw7zfTerky3TSndtLjgOoDWsq44";
export const KOL_TAB = process.env.MASTER_SHEET_KOL_TAB || "KOL";
export const KOL_MIGRATION = "supabase/migrations/0054_kol_sheet_sync.sql";
/** Opening KOL CRM re-syncs when the last sync is older than this. */
export const KOL_STALE_MS = 10 * 60 * 1000;

export { sheetsConfigured as kolSheetConfigured };

export interface KolSyncResult {
  rows: number;
  updated: number;
  added: number;
  unlinked: number;
  skipped: number;
}

/**
 * Reads the KOL tab and brings the app's KOL records in line with it: the
 * sheet's fields overwrite the linked records', rows the app hasn't got are
 * added, and records whose row has gone from the tab are unlinked (kept, as
 * "not on the sheet"). Never writes to the sheet. Logged in sync_runs
 * (sync_type 'kol_sheet').
 */
export async function runKolSheetSync(): Promise<KolSyncResult> {
  const supabase = createAdminClient();
  const { data: run } = await supabase.from("sync_runs").insert({ status: "running", sync_type: "kol_sheet" }).select().single();
  try {
    const values = await fetchSheetTabValues(MASTER_SHEET_ID, KOL_TAB);
    const parsed = parseKolTab(values);
    // An empty read is likelier a renamed tab or a failed read than a cleared list - change nothing.
    if (!parsed.rows.length) {
      throw new Error(`No KOL rows found on the "${KOL_TAB}" tab${parsed.missingColumns.length ? ` (missing columns: ${parsed.missingColumns.join(", ")})` : ""}.`);
    }
    const { data: app, error } = await supabase.from("kols").select("id, name, social_handle, month_label, sheet_no");
    if (error) throw new Error(`Reading KOL records failed (run ${KOL_MIGRATION}?): ${error.message}`);
    const plan = planKolSync(parsed.rows, (app ?? []) as AppKol[]);
    const syncedAt = new Date().toISOString();

    // Free up row numbers first: unlinked records, and records about to take a different NO.
    const relink = plan.updates.filter((u) => (app ?? []).find((a) => a.id === u.id)?.sheet_no !== u.row.no).map((u) => u.id);
    const clear = [...plan.unlink, ...relink];
    if (clear.length) {
      const { error: clearError } = await supabase.from("kols").update({ sheet_no: null }).in("id", clear);
      if (clearError) throw new Error(`Unlinking KOL records failed: ${clearError.message}`);
    }
    for (const u of plan.updates) {
      const { error: updateError } = await supabase.from("kols").update({ ...sheetFields(u.row), sheet_synced_at: syncedAt }).eq("id", u.id);
      if (updateError) throw new Error(`Updating ${u.row.name ?? `NO. ${u.row.no}`} failed: ${updateError.message}`);
    }
    if (plan.inserts.length) {
      const { error: insertError } = await supabase
        .from("kols")
        .insert(plan.inserts.map((r) => ({ ...sheetFields(r), sheet_synced_at: syncedAt })));
      if (insertError) throw new Error(`Adding KOLs from the sheet failed: ${insertError.message}`);
    }

    await supabase
      .from("sync_runs")
      .update({ status: "success", finished_at: new Date().toISOString(), orders_synced: parsed.rows.length })
      .eq("id", run!.id);
    return { rows: parsed.rows.length, updated: plan.updates.length, added: plan.inserts.length, unlinked: plan.unlink.length, skipped: parsed.skipped };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (run) await supabase.from("sync_runs").update({ status: "error", finished_at: new Date().toISOString(), error_message: message }).eq("id", run.id);
    throw error;
  }
}

export interface KolSyncStatus {
  configured: boolean;
  lastSuccess: string | null;
  lastError: { at: string; message: string } | null;
}

export async function kolSyncStatus(): Promise<KolSyncStatus> {
  const { data } = await createAdminClient()
    .from("sync_runs")
    .select("status, started_at, finished_at, error_message")
    .eq("sync_type", "kol_sheet")
    .order("started_at", { ascending: false })
    .limit(10)
    // Read fresh: asked before and after a refresh in the same render.
    .abortSignal(new AbortController().signal);
  const runs = data ?? [];
  const success = runs.find((r) => r.status === "success");
  const last = runs[0];
  return {
    configured: sheetsConfigured(),
    lastSuccess: success ? (success.finished_at ?? success.started_at) : null,
    lastError: last && last.status === "error" ? { at: last.finished_at ?? last.started_at, message: last.error_message ?? "" } : null,
  };
}

/** Re-syncs when the last sync is older than KOL_STALE_MS; gives up after `timeoutMs` and never throws. */
export async function refreshKolsIfStale(timeoutMs = 8000): Promise<void> {
  if (!sheetsConfigured()) return;
  const status = await kolSyncStatus();
  const last = Math.max(
    status.lastSuccess ? new Date(status.lastSuccess).getTime() : 0,
    status.lastError ? new Date(status.lastError.at).getTime() : 0,
  );
  if (Date.now() - last < KOL_STALE_MS) return;
  await Promise.race([runKolSheetSync().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}
