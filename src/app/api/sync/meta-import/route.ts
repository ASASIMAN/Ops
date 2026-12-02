import { NextRequest, NextResponse } from "next/server";
import { cronUnauthorized } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseMetaAdsCsv } from "@/lib/adapters/meta";
import { ingestMetaAdsRows } from "@/lib/adapters/ingest-meta-ads";

export const maxDuration = 60;

/**
 * Imports a Meta Ads Manager per-ad CSV export - the same as "Import Meta
 * Ads CSV" on Data Import, for a script rather than a browser. Protected by
 * CRON_SECRET like the sync routes. POST the CSV as the request body;
 * ?filename= names it in the import log. Re-importing the same period
 * updates rather than duplicates.
 */
export async function POST(request: NextRequest) {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  const text = await request.text();
  const { rows, unmappedColumns, missingExpectedColumns, skippedRowCount } = parseMetaAdsCsv(text);
  if (!rows.length) {
    return NextResponse.json({ ok: false, error: "No usable rows in the CSV.", missingExpectedColumns }, { status: 400 });
  }

  const supabase = createAdminClient();
  try {
    const { reportingStart, reportingEnd } = await ingestMetaAdsRows(supabase, rows);
    const { error: logError } = await supabase.from("ad_imports").insert({
      filename: request.nextUrl.searchParams.get("filename") || "meta-ads.csv",
      reporting_start: reportingStart,
      reporting_end: reportingEnd,
      row_count: rows.length,
      skipped_row_count: skippedRowCount,
      unmapped_columns: unmappedColumns,
      missing_expected_columns: missingExpectedColumns,
    });
    return NextResponse.json({
      ok: true,
      rows: rows.length,
      reportingStart,
      reportingEnd,
      spendIdr: rows.reduce((s, r) => s + r.amountSpentIdr, 0),
      missingExpectedColumns,
      logError: logError?.message ?? null,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
