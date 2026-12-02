import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Shopify's monthly online sales (facts_daily, source 'shopify'), and
 * swapping them in for the hand-entered figures (online_sales_idr,
 * orders_online, aov_online_idr from the Financials / E-com sheets). Only
 * months Shopify fully covers are in the table, so earlier months keep the
 * hand-entered numbers; the two are never added together.
 */
export const SHOPIFY_METRICS = [
  "online_sales_idr",
  "orders_online",
  "aov_online_idr",
  // The Online concierge part (orders typed into Shopify by hand), already inside online sales.
  "online_concierge_sales_idr",
  "orders_online_concierge",
] as const;
/** Set to 1 on a month whose online figures came from Shopify. */
export const FROM_SHOPIFY = "online_from_shopify";
/** Set to 1 on a month whose WA sales are Shopify's manual orders. */
export const WA_FROM_SHOPIFY = "wa_from_shopify";

export async function fetchShopifyMonths(admin: SupabaseClient): Promise<Map<string, Record<string, number>>> {
  const { data, error } = await admin
    .from("facts_daily")
    .select("date, metric, value")
    .eq("source", "shopify")
    .in("metric", [...SHOPIFY_METRICS])
    .order("date")
    // Read fresh: a page may sync Shopify earlier in the same render.
    .abortSignal(new AbortController().signal);
  const out = new Map<string, Record<string, number>>();
  if (error) return out;
  for (const r of data ?? []) {
    const m = out.get(r.date) ?? {};
    m[r.metric] = Number(r.value);
    out.set(r.date, m);
  }
  return out;
}

function currentMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/**
 * Puts Shopify's figures on each month entry (creating months that only
 * Shopify has). `includeCurrentMonth: false` leaves the month in progress
 * out unless it already has hand-entered figures - for views that open on
 * the latest month and shouldn't open on a part-month.
 */
export function mergeShopify<T extends { metrics: Record<string, number> }>(
  byMonth: Map<string, T>,
  shopify: Map<string, Record<string, number>>,
  create: (month: string) => T,
  { includeCurrentMonth = true }: { includeCurrentMonth?: boolean } = {},
): void {
  const thisMonth = currentMonth();
  for (const [month, figures] of shopify) {
    let entry = byMonth.get(month);
    if (!entry) {
      if (month === thisMonth && !includeCurrentMonth) continue;
      entry = create(month);
      byMonth.set(month, entry);
    }
    for (const metric of SHOPIFY_METRICS) delete entry.metrics[metric];
    Object.assign(entry.metrics, figures, { [FROM_SHOPIFY]: 1 });
    // WA sales are now the orders typed into Shopify by hand (Online
    // concierge, not cancelled) - for every month Shopify covers.
    if (figures.orders_online_concierge !== undefined) {
      entry.metrics.wa_sales_orders = figures.orders_online_concierge;
      entry.metrics[WA_FROM_SHOPIFY] = 1;
    }
  }
}
