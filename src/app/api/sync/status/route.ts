import { NextRequest, NextResponse } from "next/server";
import { cronUnauthorized } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { surveyConfigured } from "@/lib/marketing/survey-sync";
import { shopifyConfigured } from "@/lib/shopify/sync";

export const dynamic = "force-dynamic";

/**
 * Read-only set-up check for the live site, protected by CRON_SECRET like
 * the sync routes: which integrations have their settings, which database
 * migrations are in, how the last syncs went, and the set-up steps done in
 * the app (Meta import, budget approver, partner logos). Counts and dates
 * only - no names, emails or other personal details. Changes nothing.
 */
export async function GET(request: NextRequest) {
  const denied = cronUnauthorized(request);
  if (denied) return denied;
  const db = createAdminClient();
  const fresh = () => new AbortController().signal;

  /** Does the table (and column) exist? */
  const has = async (table: string, column = "*") => {
    const { error } = await db.from(table).select(column, { head: true, count: "exact" }).limit(1).abortSignal(fresh());
    return !error;
  };
  const countOf = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
    const { count, error } = await q;
    return error ? null : count;
  };
  const rows = (table: string) => db.from(table).select("*", { head: true, count: "exact" });

  const [m46, m47, m48, m49, m50] = await Promise.all([
    has("marketing_pushes"),
    has("stores", "merged_into_store_id"),
    has("products", "available_in_pos"),
    has("store_survey_responses"),
    has("shopify_orders"),
  ]);
  const { data: novMeta } = await db
    .from("facts_daily")
    .select("value")
    .eq("date", "2026-11-01")
    .eq("source", "financials_sheet")
    .eq("metric", "meta_ad_spend_idr")
    .abortSignal(fresh())
    .maybeSingle();

  const { data: runs } = await db
    .from("sync_runs")
    .select("sync_type, status, started_at, finished_at, error_message")
    .order("started_at", { ascending: false })
    .limit(200)
    .abortSignal(fresh());
  const lastSyncs: Record<string, unknown> = {};
  for (const type of ["sales", "stock", "loyalty", "store_survey", "shopify"]) {
    const mine = (runs ?? []).filter((r) => r.sync_type === type);
    const ok = mine.find((r) => r.status === "success");
    const last = mine[0];
    lastSyncs[type] = last
      ? {
          last: { status: last.status, at: last.finished_at ?? last.started_at, error: last.status === "error" ? last.error_message : undefined },
          lastSuccess: ok ? (ok.finished_at ?? ok.started_at) : null,
        }
      : "never run";
  }

  const { data: shopifyState } = m50
    ? await db.from("shopify_sync_state").select("covered_from, updated_through, full_history, currency, time_zone, scopes").abortSignal(fresh()).maybeSingle()
    : { data: null };
  const { data: shopifyMonths } = await db
    .from("facts_daily")
    .select("date, metric, value")
    .eq("source", "shopify")
    .in("metric", ["online_sales_idr", "orders_online"])
    .order("date", { ascending: false })
    .limit(8)
    .abortSignal(fresh());
  const months: Record<string, Record<string, number>> = {};
  for (const r of shopifyMonths ?? []) (months[r.date] ??= {})[r.metric] = Number(r.value);

  const { data: lastImport } = await db
    .from("ad_imports")
    .select("filename, reporting_start, reporting_end, row_count, imported_at")
    .order("imported_at", { ascending: false })
    .limit(1)
    .abortSignal(fresh())
    .maybeSingle();
  const { data: latestResponse } = m49
    ? await db.from("store_survey_responses").select("submitted_local").order("submitted_local", { ascending: false }).limit(1).abortSignal(fresh()).maybeSingle()
    : { data: null };

  return NextResponse.json({
    ok: true,
    checkedAt: new Date().toISOString(),
    configured: {
      odoo: Boolean(process.env.ODOO_URL && process.env.ODOO_API_KEY),
      googleAnalytics: Boolean(process.env.GOOGLE_GA4_REFRESH_TOKEN && process.env.GOOGLE_GA4_PROPERTY_ID),
      searchConsole: Boolean(process.env.GOOGLE_GSC_REFRESH_TOKEN && process.env.GOOGLE_GSC_SITE_URL),
      howDidYouFindUsForm: surveyConfigured(),
      shopify: shopifyConfigured(),
    },
    database: {
      "0046 budget planner": m46,
      "0047 store merges": m47,
      "0048 POS products": m48,
      "0049 how-did-you-find-us form": m49,
      "0050 Shopify orders": m50,
      "0051 November Meta spend": novMeta ? Number(novMeta.value) : false,
    },
    lastSyncs,
    shopify: shopifyState
      ? { ...shopifyState, ordersStored: await countOf(rows("shopify_orders").abortSignal(fresh())), recentMonths: months }
      : "not synced yet",
    form: m49 ? { responsesStored: await countOf(rows("store_survey_responses").abortSignal(fresh())), latestResponse: latestResponse?.submitted_local ?? null } : "table missing",
    metaAds: { latestImport: lastImport ?? null },
    appSetup: {
      budgetApprovers: m46 ? await countOf(rows("profiles").eq("can_approve_budget", true).abortSignal(fresh())) : null,
      activePartnerVenues: await countOf(rows("partner_venues").eq("active", true).abortSignal(fresh())),
      partnerVenuesWithLogo: await countOf(rows("partner_venues").not("logo", "is", null).abortSignal(fresh())),
    },
  });
}
