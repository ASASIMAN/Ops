import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { shopifyConfigured, shopifyGraphQL } from "./client";
import { firstFullMonthWithin, monthlyTotals, toRows, type OrderNode, type OrderRow } from "./orders";

export const SHOPIFY_MIGRATION = "supabase/migrations/0050_shopify_orders.sql";
export const SHOPIFY_SOURCE = "shopify";
/** How far back to read when Shopify allows full history: the start of the marketing figures. */
export const HISTORY_FROM = "2024-12-01";
/** Opening the marketing pages re-syncs when the last sync is older than this. */
export const SHOPIFY_STALE_MS = 15 * 60 * 1000;

export { shopifyConfigured };

const ORDERS_QUERY = `query Orders($cursor: String, $query: String) {
  orders(first: 25, after: $cursor, query: $query, sortKey: UPDATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name createdAt updatedAt cancelledAt test sourceName displayFinancialStatus currencyCode taxesIncluded
      currentSubtotalPriceSet { shopMoney { amount } }
      currentTotalTaxSet { shopMoney { amount } }
      currentTotalDiscountsSet { shopMoney { amount } }
      totalShippingPriceSet { shopMoney { amount } }
      currentTotalPriceSet { shopMoney { amount } }
      lineItems(first: 25) {
        nodes { id title variantTitle sku quantity currentQuantity originalTotalSet { shopMoney { amount } } }
      }
    }
  }
}`;

const SHOP_QUERY = `query Shop {
  shop { currencyCode ianaTimezone }
  currentAppInstallation { accessScopes { handle } }
}`;

interface SyncState {
  covered_from: string | null;
  updated_through: string | null;
  full_history: boolean;
}

export interface ShopifySyncResult {
  orders: number;
  /** More orders are waiting (the run stopped to stay inside its time limit). */
  more: boolean;
  coveredFrom: string;
  currency: string;
  fullHistory: boolean;
}

/**
 * Reads orders updated since the last sync (the whole history on the first
 * run, as far as Shopify allows), saves them, and recalculates the monthly
 * online sales. Stops after `maxMs` and carries on next time - progress is
 * saved after every page. Logged in sync_runs (sync_type 'shopify').
 */
export async function runShopifySync({ maxMs = 40_000 }: { maxMs?: number } = {}): Promise<ShopifySyncResult> {
  const started = Date.now();
  const supabase = createAdminClient();
  const { data: run } = await supabase.from("sync_runs").insert({ status: "running", sync_type: "shopify" }).select().single();

  try {
    const { data: stateRow, error: stateError } = await supabase.from("shopify_sync_state").select("*").maybeSingle();
    if (stateError) {
      // Only a missing table means the migration hasn't been run; anything else is reported as it is.
      const missing = stateError.code === "42P01" || stateError.code === "PGRST205" || /does not exist|could not find the table/i.test(stateError.message);
      throw new Error(missing ? `Run ${SHOPIFY_MIGRATION} in Supabase first: ${stateError.message}` : `Couldn't read the Shopify sync progress from Supabase: ${stateError.message}`);
    }
    const state: SyncState = { covered_from: stateRow?.covered_from ?? null, updated_through: stateRow?.updated_through ?? null, full_history: Boolean(stateRow?.full_history) };

    const shop = await shopifyGraphQL<{
      shop: { currencyCode: string; ianaTimezone: string };
      currentAppInstallation: { accessScopes: { handle: string }[] } | null;
    }>(SHOP_QUERY);
    const timeZone = shop.shop.ianaTimezone || "Asia/Makassar";
    const scopes = (shop.currentAppInstallation?.accessScopes ?? []).map((s) => s.handle);
    const allOrders = scopes.includes("read_all_orders");

    // Which months the app can vouch for: all of them back to HISTORY_FROM with
    // read_all_orders, else from the first full month inside Shopify's 60 days.
    if (!state.covered_from) state.covered_from = allOrders ? HISTORY_FROM : firstFullMonthWithin(59, new Date());
    if (allOrders && !state.full_history && state.covered_from > HISTORY_FROM && state.updated_through) {
      // read_all_orders granted after a first, shorter sync: read the full history again.
      state.updated_through = null;
    }

    let cursor: string | null = null;
    let more = true;
    let saved = 0;
    const since = state.updated_through ?? `${HISTORY_FROM}T00:00:00Z`;
    while (more && Date.now() - started < maxMs) {
      const page: { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: OrderNode[] } } =
        await shopifyGraphQL(ORDERS_QUERY, { cursor, query: `updated_at:>='${since}'` }, 700);
      const rows = page.orders.nodes.map((n) => toRows(n, timeZone));
      if (rows.length) {
        const { error } = await supabase.from("shopify_orders").upsert(
          rows.map((r) => ({ ...r.order, synced_at: new Date().toISOString() })),
          { onConflict: "id" },
        );
        if (error) throw new Error(`Saving Shopify orders failed: ${error.message}`);
        const ids = rows.map((r) => r.order.id);
        await supabase.from("shopify_order_lines").delete().in("order_id", ids);
        const lines = rows.flatMap((r) => r.lines);
        if (lines.length) {
          const { error: lineError } = await supabase.from("shopify_order_lines").upsert(lines, { onConflict: "id" });
          if (lineError) throw new Error(`Saving Shopify order lines failed: ${lineError.message}`);
        }
        saved += rows.length;
        state.updated_through = rows.reduce((a, r) => (r.order.updated_at > a ? r.order.updated_at : a), state.updated_through ?? since);
      }
      more = page.orders.pageInfo.hasNextPage;
      cursor = page.orders.pageInfo.endCursor;
      await saveState(supabase, state, shop.shop.currencyCode, timeZone, scopes);
    }
    if (!more && allOrders && !state.full_history) {
      state.full_history = true;
      state.covered_from = HISTORY_FROM;
    }
    await saveState(supabase, state, shop.shop.currencyCode, timeZone, scopes);
    await writeMonthlyFacts(supabase, state.covered_from, shop.shop.currencyCode);

    await supabase
      .from("sync_runs")
      .update({ status: "success", finished_at: new Date().toISOString(), orders_synced: saved })
      .eq("id", run!.id);
    return { orders: saved, more, coveredFrom: state.covered_from, currency: shop.shop.currencyCode, fullHistory: state.full_history };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (run) await supabase.from("sync_runs").update({ status: "error", finished_at: new Date().toISOString(), error_message: message }).eq("id", run.id);
    throw error;
  }
}

async function saveState(supabase: SupabaseClient, state: SyncState, currency: string, timeZone: string, scopes: string[]) {
  const { error } = await supabase.from("shopify_sync_state").upsert(
    { id: true, ...state, currency, time_zone: timeZone, scopes, updated_at: new Date().toISOString() },
    { onConflict: "id" },
  );
  if (error) throw new Error(`Saving Shopify sync progress failed: ${error.message}`);
}

/** Rewrites the monthly online sales (source 'shopify') from every stored order, from coveredFrom to this month. */
async function writeMonthlyFacts(supabase: SupabaseClient, coveredFrom: string, currency: string) {
  const orders: Pick<OrderRow, "local_date" | "net_sales" | "source_name" | "test" | "cancelled_at">[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("shopify_orders")
      .select("id, local_date, net_sales, source_name, test, cancelled_at")
      .gte("local_date", coveredFrom)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(`Reading Shopify orders failed: ${error.message}`);
    orders.push(...(data ?? []).map((o) => ({ ...o, net_sales: Number(o.net_sales) })));
    if (!data || data.length < 1000) break;
  }
  const totals = monthlyTotals(orders, coveredFrom);
  // Every covered month gets a figure - a month with no online orders is 0, not "no data".
  const now = new Date();
  const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  for (let m = coveredFrom; m <= thisMonth; m = nextMonth(m)) {
    if (!totals.has(m)) totals.set(m, { online_sales: 0, orders_online: 0, aov_online: null, concierge_sales: 0, orders_concierge: 0 });
  }
  // The app's online sales figures are rupiah; a store in another currency isn't mixed in.
  const suffix = currency === "IDR" ? "_idr" : `_${currency.toLowerCase()}`;
  const facts = [...totals].flatMap(([date, t]) =>
    [
      ["online_sales" + suffix, t.online_sales],
      ["orders_online", t.orders_online],
      ["aov_online" + suffix, t.aov_online],
      // Online concierge (orders typed into Shopify by hand) - already inside the two above.
      ["online_concierge_sales" + suffix, t.concierge_sales],
      ["orders_online_concierge", t.orders_concierge],
    ]
      .filter(([, v]) => v !== null)
      .map(([metric, value]) => ({ date, source: SHOPIFY_SOURCE, entity_type: "company", entity_id: "asasi", metric, value })),
  );
  const { data: existing } = await supabase.from("facts_daily").select("id, date, metric").eq("source", SHOPIFY_SOURCE);
  if (facts.length) {
    const { error } = await supabase.from("facts_daily").upsert(facts, { onConflict: "date,source,entity_type,entity_id,metric" });
    if (error) throw new Error(`Saving monthly online sales failed: ${error.message}`);
  }
  const keep = new Set(facts.map((f) => `${f.date}|${f.metric}`));
  const stale = (existing ?? []).filter((r) => !keep.has(`${r.date}|${r.metric}`)).map((r) => r.id);
  if (stale.length) await supabase.from("facts_daily").delete().in("id", stale);
}

function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}

export interface ShopifyStatus {
  configured: boolean;
  lastSuccess: string | null;
  lastError: { at: string; message: string } | null;
  coveredFrom: string | null;
  fullHistory: boolean;
  currency: string | null;
  backfilling: boolean;
  /** The permissions Shopify reported for the app at the last sync. */
  scopes: string[];
}

export async function shopifyStatus(supabase: SupabaseClient = createAdminClient()): Promise<ShopifyStatus> {
  const [{ data: runs }, { data: state }] = await Promise.all([
    supabase
      .from("sync_runs")
      .select("status, started_at, finished_at, error_message")
      .eq("sync_type", "shopify")
      .order("started_at", { ascending: false })
      .limit(10)
      .abortSignal(new AbortController().signal),
    supabase.from("shopify_sync_state").select("*").abortSignal(new AbortController().signal).maybeSingle(),
  ]);
  const success = (runs ?? []).find((r) => r.status === "success");
  const last = (runs ?? [])[0];
  return {
    configured: shopifyConfigured(),
    lastSuccess: success ? (success.finished_at ?? success.started_at) : null,
    lastError: last && last.status === "error" ? { at: last.finished_at ?? last.started_at, message: last.error_message ?? "" } : null,
    coveredFrom: state?.covered_from ?? null,
    fullHistory: Boolean(state?.full_history),
    currency: state?.currency ?? null,
    backfilling: Boolean(state && !state.full_history && state.scopes?.includes("read_all_orders")),
    scopes: state?.scopes ?? [],
  };
}

/** Re-syncs when the last sync is older than SHOPIFY_STALE_MS; gives up after `timeoutMs` and never throws. */
export async function refreshShopifyIfStale(timeoutMs = 6000): Promise<void> {
  if (!shopifyConfigured()) return;
  const status = await shopifyStatus();
  const last = Math.max(status.lastSuccess ? new Date(status.lastSuccess).getTime() : 0, status.lastError ? new Date(status.lastError.at).getTime() : 0);
  if (Date.now() - last < SHOPIFY_STALE_MS) return;
  await Promise.race([runShopifySync({ maxMs: timeoutMs }).catch(() => undefined), new Promise((r) => setTimeout(r, timeoutMs + 2000))]);
}
