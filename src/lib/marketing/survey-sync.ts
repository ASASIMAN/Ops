import { fetchFirstSheetValues, sheetsConfigured } from "@/lib/google/sheets";
import { createAdminClient } from "@/lib/supabase/admin";
import { monthlyCounts, parseSurvey } from "./survey";
import { WALKIN_SOURCES } from "./walkins";

/** The "How did you find us? form (Responses)" spreadsheet. */
export const SURVEY_SHEET_ID = process.env.STORE_SURVEY_SHEET_ID || "1mIwAa2g8OgJXNu3EHUA1U_RqK69ukciUfyYbni0DBDc";
export const SURVEY_MIGRATION = "supabase/migrations/0049_store_survey.sql";
/** Opening the attribution page re-syncs when the last sync is older than this. */
export const SURVEY_STALE_MS = 10 * 60 * 1000;

export { sheetsConfigured as surveyConfigured };

export interface SurveySyncResult {
  responses: number;
  skipped: number;
  months: number;
}

/**
 * Reads every response from the form's sheet and replaces what the app
 * holds: the responses themselves and the monthly walk-in counts. Logged in
 * sync_runs (sync_type 'store_survey').
 */
export async function runSurveySync(): Promise<SurveySyncResult> {
  const supabase = createAdminClient();
  const { data: run } = await supabase.from("sync_runs").insert({ status: "running", sync_type: "store_survey" }).select().single();

  try {
    const { values } = await fetchFirstSheetValues(SURVEY_SHEET_ID);
    const { responses, skipped } = parseSurvey(values);
    const syncedAt = new Date().toISOString();

    for (let i = 0; i < responses.length; i += 500) {
      const { error } = await supabase.from("store_survey_responses").upsert(
        responses.slice(i, i + 500).map((r) => ({
          sheet_row: r.sheetRow,
          submitted_local: r.submittedLocal,
          visit_date: r.visitDate,
          store: r.store,
          country: r.country,
          based: r.based,
          first_purchase: r.firstPurchase,
          discovery: r.discovery,
          channel: r.channel,
          reason_in: r.reasonIn,
          purchased: r.purchased,
          main_reason: r.mainReason,
          membership: r.membership,
          wants_updates: r.wantsUpdates,
          staff_notes: r.staffNotes,
          synced_at: syncedAt,
        })),
        { onConflict: "sheet_row" },
      );
      if (error) throw new Error(`Saving form responses failed (run ${SURVEY_MIGRATION}?): ${error.message}`);
    }
    // Rows deleted from the sheet (or emptied) go here too. Skipped when the
    // sheet came back empty, which is likelier a failed read than no answers.
    if (responses.length) await supabase.from("store_survey_responses").delete().lt("synced_at", syncedAt);

    // Monthly counts: write this sync's, then drop any form counts it no longer has.
    const counts = monthlyCounts(responses);
    const facts = [...counts].flatMap(([date, metrics]) =>
      Object.entries(metrics).map(([metric, value]) => ({
        date,
        source: WALKIN_SOURCES.form,
        entity_type: "company",
        entity_id: "asasi",
        metric,
        value,
      })),
    );
    if (facts.length) {
      const { error } = await supabase.from("facts_daily").upsert(facts, { onConflict: "date,source,entity_type,entity_id,metric" });
      if (error) throw new Error(`Saving monthly counts failed: ${error.message}`);
      const keep = new Set(facts.map((f) => `${f.date}|${f.metric}`));
      const { data: existing } = await supabase.from("facts_daily").select("id, date, metric").eq("source", WALKIN_SOURCES.form);
      const stale = (existing ?? []).filter((r) => !keep.has(`${r.date}|${r.metric}`)).map((r) => r.id);
      if (stale.length) await supabase.from("facts_daily").delete().in("id", stale);
    }

    await supabase
      .from("sync_runs")
      .update({ status: "success", finished_at: new Date().toISOString(), orders_synced: responses.length })
      .eq("id", run!.id);
    return { responses: responses.length, skipped, months: counts.size };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (run) await supabase.from("sync_runs").update({ status: "error", finished_at: new Date().toISOString(), error_message: message }).eq("id", run.id);
    throw error;
  }
}

export interface SurveySyncStatus {
  configured: boolean;
  lastSuccess: string | null;
  lastError: { at: string; message: string } | null;
}

export async function surveySyncStatus(): Promise<SurveySyncStatus> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("sync_runs")
    .select("status, started_at, finished_at, error_message")
    .eq("sync_type", "store_survey")
    .order("started_at", { ascending: false })
    .limit(10)
    // Read fresh: it's asked before and after a refresh in the same render (Next.js would reuse the first answer).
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

/**
 * Re-syncs when the last successful sync is older than SURVEY_STALE_MS, so
 * whoever opens the page sees responses entered minutes ago. Gives up after
 * `timeoutMs` (the page then shows what it already had) and never throws.
 */
export async function refreshSurveyIfStale(timeoutMs = 8000): Promise<void> {
  if (!sheetsConfigured()) return;
  const status = await surveySyncStatus();
  const last = status.lastSuccess ? new Date(status.lastSuccess).getTime() : 0;
  const lastTry = status.lastError ? new Date(status.lastError.at).getTime() : 0;
  if (Date.now() - Math.max(last, lastTry) < SURVEY_STALE_MS) return;
  await Promise.race([runSurveySync().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}
