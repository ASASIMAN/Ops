"use server";

import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseMetaAdsCsv } from "@/lib/adapters/meta";
import { ingestMetaAdsRows } from "@/lib/adapters/ingest-meta-ads";
import { runGoogleSync } from "@/lib/google/sync";
import { getPlannerUser } from "@/lib/budget/data";
import { runShopifySync } from "@/lib/shopify/sync";

export async function importMetaAdsAction(formData: FormData) {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    redirect("/marketing/import?error=" + encodeURIComponent("Choose a CSV file first."));
  }

  const text = await file.text();
  const { rows, unmappedColumns, missingExpectedColumns, skippedRowCount } =
    parseMetaAdsCsv(text);

  if (!rows.length) {
    redirect(
      "/marketing/import?error=" +
        encodeURIComponent(
          "No usable rows found. Missing columns: " +
            (missingExpectedColumns.join(", ") || "none - check the file isn't empty."),
        ),
    );
  }

  const supabase = createAdminClient();

  let reportingStart: string;
  let reportingEnd: string;
  try {
    ({ reportingStart, reportingEnd } = await ingestMetaAdsRows(supabase, rows));
  } catch (e) {
    redirect(
      "/marketing/import?error=" +
        encodeURIComponent(e instanceof Error ? e.message : String(e)),
    );
  }

  await supabase.from("ad_imports").insert({
    filename: file.name,
    reporting_start: reportingStart,
    reporting_end: reportingEnd,
    row_count: rows.length,
    skipped_row_count: skippedRowCount,
    unmapped_columns: unmappedColumns,
    missing_expected_columns: missingExpectedColumns,
  });

  redirect("/marketing/paid-media");
}

/**
 * Manual trigger for the GA4 + Search Console sync, same "no HTTP
 * round-trip, errors surfaced via what's already in facts_daily" pattern
 * as Odoo's syncNowAction. Backfills further back than the daily cron
 * does (30 days) since this is also how the very first sync happens.
 */
export async function syncGoogleNowAction() {
  let errors: string[] = [];
  try {
    const result = await runGoogleSync(30);
    errors = result.errors;
  } catch (e) {
    errors = [e instanceof Error ? e.message : String(e)];
  }

  if (errors.length) {
    redirect("/marketing/import?googleError=" + encodeURIComponent(errors.join(" | ")));
  }
  redirect("/marketing/import");
}

/** "Sync Shopify now" (admin, marketing): reads new and changed online orders, up to ~45 seconds per press. */
export async function syncShopifyNowAction() {
  const user = await getPlannerUser();
  if (!user) redirect("/login");
  if (user.role !== "admin" && user.role !== "marketing") {
    redirect("/marketing/import?shopifyError=" + encodeURIComponent("Only admin and marketing can sync Shopify."));
  }
  let result;
  try {
    result = await runShopifySync({ maxMs: 45_000 });
  } catch (e) {
    redirect("/marketing/import?shopifyError=" + encodeURIComponent(e instanceof Error ? e.message : String(e)));
  }
  redirect(`/marketing/import?shopifyOrders=${result.orders}&shopifyMore=${result.more ? 1 : 0}`);
}
