import type { SupabaseClient } from "@supabase/supabase-js";
import type { DemandRow } from "./aggregate";

/**
 * Supabase access for the /forecast module. Every rollup (company,
 * per-store, per-category, per-SKU) reads through `fetchPeriodDemand`
 * below, which is the one query behind the shared `ops_period_demand`
 * function from migration 0023 - see that migration's comment for why
 * there's a single function instead of one per rollup.
 */

export interface PeriodDemandArgs {
  from: string; // ISO timestamp
  to: string; // ISO timestamp, exclusive
  bucket: "day" | "week" | "month";
  storeIds?: number[] | null;
  productIds?: number[] | null;
}

export async function fetchPeriodDemand(
  supabase: SupabaseClient,
  args: PeriodDemandArgs,
): Promise<{ rows: DemandRow[]; error: string | null }> {
  // One row per product x store x period, so a style with many variants
  // (or an all-products query) easily exceeds the API's 1000-row page -
  // read every page, in a fully specified order so pages can't overlap.
  const PAGE = 1000;
  const readPage = (from: number) =>
    supabase
      .rpc("ops_period_demand", {
        p_from: args.from,
        p_to: args.to,
        p_bucket: args.bucket,
        p_store_ids: args.storeIds?.length ? args.storeIds : null,
        p_product_ids: args.productIds?.length ? args.productIds : null,
      })
      .order("bucket_date")
      .order("product_id")
      .order("store_id")
      .range(from, from + PAGE - 1);

  // Most calls fit in the first page. When one doesn't, the rest are read a
  // few pages at a time instead of strictly one after another - the total
  // isn't known up front, so each batch just continues until a short page.
  const BATCH = 4;
  const rows: DemandRow[] = [];
  let nextPage = 0;
  for (;;) {
    const pages = await Promise.all(
      Array.from({ length: nextPage === 0 ? 1 : BATCH }, (_, i) => readPage((nextPage + i) * PAGE)),
    );
    nextPage += pages.length;
    let done = false;
    for (const { data, error } of pages) {
      if (error) return { rows: [], error: error.message };
      const page = (data ?? []) as DemandRow[];
      rows.push(...page);
      if (page.length < PAGE) done = true;
    }
    if (done) break;
  }
  return { rows, error: null };
}

export interface StockLevelRow {
  productId: number;
  locationId: number;
  kind: "office" | "store";
  storeId: number | null;
  qty: number;
  syncedAt: string;
}

/** Current on-hand stock, every product x tracked location. Empty (with `unavailable: true`) if migration 0023 hasn't been run yet. */
export async function fetchStockLevels(
  supabase: SupabaseClient,
  /** Only these products' rows; omit for every product. */
  productIds?: number[],
): Promise<{ rows: StockLevelRow[]; unavailable: boolean }> {
  // Paged: one row per product x location, well past the API's 1000-row page.
  const data: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    let query = supabase
      .from("stock_levels")
      .select(
        "product_id, qty_on_hand, synced_at, stock_locations ( id, kind, store_id )",
      );
    if (productIds) query = query.in("product_id", productIds);
    const { data: page, error } = await query
      .order("product_id")
      .order("location_id")
      .range(from, from + 999);
    if (error) return { rows: [], unavailable: true };
    data.push(...(page ?? []));
    if (!page || page.length < 1000) break;
  }

  type Row = {
    product_id: number;
    qty_on_hand: number;
    synced_at: string;
    stock_locations: { id: number; kind: "office" | "store"; store_id: number | null } | null;
  };

  const rows = (data as Row[])
    .filter((r) => r.stock_locations)
    .map((r) => ({
      productId: r.product_id,
      locationId: r.stock_locations!.id,
      kind: r.stock_locations!.kind,
      storeId: r.stock_locations!.store_id,
      qty: r.qty_on_hand,
      syncedAt: r.synced_at,
    }));

  return { rows, unavailable: false };
}

export interface ReorderSettings {
  leadTimeDays: number | null;
  targetServiceLevel: number;
}

/** Per-SKU reorder settings, falling back to the single global-default row (product_id = null) for any SKU without its own override. */
export async function fetchReorderSettings(
  supabase: SupabaseClient,
): Promise<{ bySku: Map<number, ReorderSettings>; global: ReorderSettings }> {
  const { data } = await supabase
    .from("vendor_reorder_settings")
    .select("product_id, lead_time_days, target_service_level");

  const rows = (data ?? []) as {
    product_id: number | null;
    lead_time_days: number | null;
    target_service_level: number;
  }[];

  const globalRow = rows.find((r) => r.product_id === null);
  const global: ReorderSettings = {
    leadTimeDays: globalRow?.lead_time_days ?? null,
    targetServiceLevel: globalRow?.target_service_level ?? 0.9,
  };

  const bySku = new Map<number, ReorderSettings>();
  for (const r of rows) {
    if (r.product_id === null) continue;
    bySku.set(r.product_id, {
      leadTimeDays: r.lead_time_days ?? global.leadTimeDays,
      targetServiceLevel: r.target_service_level ?? global.targetServiceLevel,
    });
  }

  return { bySku, global };
}

export function reorderSettingsFor(
  productId: number,
  settings: { bySku: Map<number, ReorderSettings>; global: ReorderSettings },
): ReorderSettings {
  return settings.bySku.get(productId) ?? settings.global;
}

export interface ProductLookupRow {
  id: number;
  name: string;
  sku: string | null;
  categoryId: number | null;
  categoryName: string | null;
  odooTemplateId: number;
  color: string | null;
  size: string | null;
}

export async function fetchProductLookup(
  supabase: SupabaseClient,
): Promise<Map<number, ProductLookupRow>> {
  const { data } = await supabase
    .from("products")
    .select("id, name, sku, category_id, odoo_template_id, color, size, product_categories ( name )");

  type Row = {
    id: number;
    name: string;
    sku: string | null;
    category_id: number | null;
    odoo_template_id: number;
    color: string | null;
    size: string | null;
    product_categories: { name: string } | null;
  };

  const map = new Map<number, ProductLookupRow>();
  for (const r of (data ?? []) as unknown as Row[]) {
    map.set(r.id, {
      id: r.id,
      name: r.name,
      sku: r.sku,
      categoryId: r.category_id,
      categoryName: r.product_categories?.name ?? null,
      odooTemplateId: r.odoo_template_id,
      color: r.color,
      size: r.size,
    });
  }
  return map;
}

/**
 * True once migration 0023 has been applied. Probed the same way
 * /operations checks for migration 0022 (`hasVariantType`) - the page
 * should degrade with a clear message, not 400 on every query, when run
 * against a database that hasn't been migrated yet.
 */
export async function hasForecastSchema(supabase: SupabaseClient): Promise<boolean> {
  const { error } = await supabase.from("stock_locations").select("id").limit(1);
  return !error;
}
