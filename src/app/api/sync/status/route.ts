import { NextRequest, NextResponse } from "next/server";
import { cronUnauthorized } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { surveyConfigured } from "@/lib/marketing/survey-sync";
import { shopifyConfigured } from "@/lib/shopify/sync";
import { CONCIERGE_LABEL, countsAsOnline, isConcierge } from "@/lib/shopify/orders";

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
  // Earlier migrations: a table or column each one adds (or, for 0033, the
  // ads unique rule the Meta import relies on - an empty upsert checks it
  // without writing anything).
  const adsRule = await db.from("ads").upsert([], { onConflict: "ad_name,ad_set_name" }).abortSignal(fresh());
  const [o20, o21, o22, o23, o27, o29, o31, o32, o38, o39, o41, o42, o43] = await Promise.all([
    has("ad_monthly_history"),
    has("visitor_geography"),
    has("products", "variant_type"),
    has("sync_runs", "sync_type"),
    has("lead_time_name_mappings"),
    has("forecast_events"),
    has("attribute_aliases"),
    has("style_merges"),
    has("bali_tourist_arrivals"),
    has("members"),
    has("loyalty_cards"),
    has("members", "last_seen_at"),
    has("member_lookups"),
  ]);
  const earlier = {
    "0020 ad monthly history": o20,
    "0021 visitor geography": o21,
    "0022 variants": o22,
    "0023 forecast inventory": o23,
    "0027 lead times": o27,
    "0029 PO planning": o29,
    "0031 attribute aliases": o31,
    "0032 style merges": o32,
    // 42P10: no unique rule matches ON CONFLICT (ad_name, ad_set_name) - the migration isn't in.
    "0033 ads unique per ad set": !adsRule.error ? true : adsRule.error.code === "42P10" ? false : `couldn't check: ${adsRule.error.message}`,
    "0038 Bali tourist arrivals": o38,
    "0039 membership": o39,
    "0041 Odoo loyalty": o41,
    "0042 member portal": o42,
    "0043 member email lookup": o43,
  };

  // 0052 (November from the master sheet) and 0053 (duplicate ads history removed).
  const [{ count: geoRows }, { count: topAds }, { data: adHistory }] = await Promise.all([
    db.from("visitor_geography").select("*", { head: true, count: "exact" }).abortSignal(fresh()),
    db.from("ad_monthly_highlights").select("*", { head: true, count: "exact" }).abortSignal(fresh()),
    db.from("ad_monthly_history").select("month_label, scheduled_month, ad_label, spend_idr, purchases, impressions, reach").abortSignal(fresh()),
  ]);
  const historyKeys = (adHistory ?? []).map((r) => JSON.stringify(r));
  const duplicateHistoryRows = historyKeys.length - new Set(historyKeys).size;
  const novHistoryRows = (adHistory ?? []).filter((r) => r.scheduled_month === "2026-11-01").length;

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
  for (const type of ["sales", "stock", "loyalty", "store_survey", "shopify", "kol_sheet"]) {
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
    .in("metric", ["online_sales_idr", "orders_online", "online_concierge_sales_idr", "orders_online_concierge"])
    .order("date", { ascending: false })
    .limit(16)
    .abortSignal(fresh());
  const months: Record<string, Record<string, number>> = {};
  for (const r of shopifyMonths ?? []) (months[r.date] ??= {})[r.metric] = Number(r.value);

  // Where each month's Shopify orders came from (sales channel), counted or not, to check against Shopify's own report.
  const byChannel: Record<string, Record<string, { orders: number; netSales: number; counted: boolean }>> = {};
  if (m50 && shopifyState?.covered_from) {
    const { data: orders } = await db
      .from("shopify_orders")
      .select("local_date, source_name, test, cancelled_at, net_sales")
      .gte("local_date", shopifyState.covered_from)
      .limit(5000)
      .abortSignal(fresh());
    for (const o of orders ?? []) {
      const month = `${String(o.local_date).slice(0, 7)}-01`;
      const counted = countsAsOnline(o);
      const channel = isConcierge(o) ? `${CONCIERGE_LABEL} (typed in Shopify)` : (o.source_name ?? "unknown");
      const key = `${channel}${o.test ? " (test)" : ""}${o.cancelled_at ? " (cancelled)" : ""}`;
      const e = ((byChannel[month] ??= {})[key] ??= { orders: 0, netSales: 0, counted });
      e.orders += 1;
      e.netSales = Math.round((e.netSales + Number(o.net_sales)) * 100) / 100;
    }
  }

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
      ...earlier,
      "0046 budget planner": m46,
      "0047 store merges": m47,
      "0048 POS products": m48,
      "0049 how-did-you-find-us form": m49,
      "0050 Shopify orders": m50,
      "0051 November Meta spend": novMeta ? Number(novMeta.value) : false,
      "0052 November master sheet": geoRows === 62 && topAds === 12 && novHistoryRows === 2 ? true : { nationalityRows: geoRows, topAds, novemberAdsHistoryRows: novHistoryRows },
      "0053 duplicate ads history removed": duplicateHistoryRows === 0 ? true : { duplicateRows: duplicateHistoryRows },
      "0054 KOL sheet sync": (await has("kols", "sheet_no"))
        ? Boolean((await db.from("app_settings").select("key").eq("key", "kol_duplicates_removed_0054").abortSignal(fresh()).maybeSingle()).data)
        : false,
    },
    lastSyncs,
    shopify: shopifyState
      ? { ...shopifyState, ordersStored: await countOf(rows("shopify_orders").abortSignal(fresh())), recentMonths: months, byChannel }
      : "not synced yet",
    form: m49 ? { responsesStored: await countOf(rows("store_survey_responses").abortSignal(fresh())), latestResponse: latestResponse?.submitted_local ?? null } : "table missing",
    metaAds: {
      latestImport: lastImport ?? null,
      // Per-ad rows saved for the latest reporting periods (an import's log row can lag behind its data).
      periods: Object.values(
        ((await db.from("ad_performance_snapshots").select("reporting_start, reporting_end, amount_spent_idr").order("reporting_end", { ascending: false }).limit(200).abortSignal(fresh())).data ?? []).reduce(
          (acc, r) => {
            const k = `${r.reporting_start}..${r.reporting_end}`;
            acc[k] ??= { period: k, ads: 0, spendIdr: 0 };
            acc[k].ads += 1;
            acc[k].spendIdr += Number(r.amount_spent_idr);
            return acc;
          },
          {} as Record<string, { period: string; ads: number; spendIdr: number }>,
        ),
      ).slice(0, 4),
    },
    appSetup: {
      budgetApprovers: m46 ? await countOf(rows("profiles").eq("can_approve_budget", true).abortSignal(fresh())) : null,
      activePartnerVenues: await countOf(rows("partner_venues").eq("active", true).abortSignal(fresh())),
      partnerVenuesWithLogo: await countOf(rows("partner_venues").not("logo", "is", null).abortSignal(fresh())),
    },
    kols: {
      total: await countOf(rows("kols").abortSignal(fresh())),
      fromSheet: (await has("kols", "sheet_no")) ? await countOf(rows("kols").not("sheet_no", "is", null).abortSignal(fresh())) : null,
    },
  });
}
