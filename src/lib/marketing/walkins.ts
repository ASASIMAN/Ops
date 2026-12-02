import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Monthly "where did customers find us" counts (walkin_*_count metrics in
 * facts_daily), from two sources: the hand-tallied Visitors sheet
 * (source 'visitor_attribution_sheet', Dec 2024 - Oct 2026) and the
 * in-store "How did you find us?" form, synced live (source
 * 'store_survey_form'). For any month the form has responses, its counts
 * are used; otherwise the Visitors sheet's. The two are never added
 * together, so no month is counted twice.
 */
export const WALKIN_SOURCES = { sheet: "visitor_attribution_sheet", form: "store_survey_form" } as const;

export interface WalkinRow {
  date: string;
  metric: string;
  value: number;
  source: "sheet" | "form";
}

export async function fetchWalkinRows(admin: SupabaseClient): Promise<WalkinRow[]> {
  const rows: { date: string; metric: string; value: number; source: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("facts_daily")
      .select("id, date, metric, value, source")
      .in("source", [WALKIN_SOURCES.sheet, WALKIN_SOURCES.form])
      .order("id")
      .range(from, from + 999)
      // Next.js reuses identical GET requests within one render; the
      // attribution page re-syncs the form mid-render, so read fresh.
      .abortSignal(new AbortController().signal);
    if (error || !data) break;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const formMonths = new Set(rows.filter((r) => r.source === WALKIN_SOURCES.form).map((r) => r.date));
  return rows
    .filter((r) => (r.source === WALKIN_SOURCES.form ? true : !formMonths.has(r.date)))
    .map((r) => ({ date: r.date, metric: r.metric, value: Number(r.value), source: r.source === WALKIN_SOURCES.form ? "form" : "sheet" }));
}
