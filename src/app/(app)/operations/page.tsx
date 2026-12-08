import Form from "next/form";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncNowAction } from "./actions";
import { BALI_TZ, formatRupiahCompact } from "@/lib/creative-brief/format";
import { BRAND_PALETTE, paletteCss, paletteVar } from "@/lib/viz/palette";
import { SalesOverTimeChart } from "./sales-over-time-chart";
import { SalesLinesTable, type SalesLineRow } from "./sales-lines-table";
import { FilterFields, type ProductFamily } from "./filter-fields";
import { SyncHistoryButton } from "./sync-history-button";
import { buildStoreGroups } from "@/lib/sales/store-groups";
import { SubmitButton } from "@/components/ui/submit-button";

export const dynamic = "force-dynamic";
// Applies to this route's Server Actions too (e.g. the "Sync now" button) -
// the Odoo sync makes several sequential API calls and needs real headroom
// beyond the platform's short default, same as /api/sync/odoo.
export const maxDuration = 60;

const ROW_LIMIT = 1000;
const TOP_VARIANTS_LIMIT = 20;
const TOP_PRODUCTS_LIMIT = 10;

// Stores hidden from the filter picker. NSA isn't a storefront anyone
// reviews sales for, and "Clothes Shop" is Odoo's demo register, not a real
// store. This only removes them as something you can filter *by* - their
// rows still count towards an unfiltered total, exactly as before.
//
// The picker deliberately does NOT filter on stores.active: migration 0006
// deactivated the older-style registers ("ASASI Ubud", "ASASI Canggu", ...)
// when they had no sales, but they've since been used, and an inactive store
// can't be picked even though its orders are in the numbers. Hiding by name
// keeps every real register selectable.
const HIDDEN_STORE_NAMES = new Set(["nsa", "clothes shop"]);

// The stores are in Bali (WITA, UTC+8). Date filters and daily buckets are
// both anchored there, so "3 Sep" means the trading day the staff worked,
// not a UTC window that starts at 08:00 local.
const BALI_UTC_OFFSET = "+08:00";
const DAY_MS = 24 * 60 * 60 * 1000;

// Store currency as IDR for now - revisit if a future Odoo instance/store
// uses something else (see README "Currency").
const currencyFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

const orderDateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: BALI_TZ,
  day: "numeric",
  month: "short",
  year: "2-digit",
});

// Daily buckets already come back as Bali-local calendar dates, so they get
// formatted as UTC to avoid shifting them a second time.
const dayLabelFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});

function toArray(value: string | string[] | undefined): string[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function defaultDateRange() {
  const to = new Date();
  const from = new Date(to.getTime() - 30 * DAY_MS);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

function utcMidnight(date: string): number {
  return new Date(`${date}T00:00:00Z`).getTime();
}

function addDays(date: string, days: number): string {
  return new Date(utcMidnight(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Rounds up to the next 1/2/5 x 10^n so axis ticks land on round numbers. */
function niceStep(value: number): number {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

/** Percent change of current vs previous, or null when there's nothing to
 * compare against (rollup unavailable). A previous value of exactly 0 has
 * no defined percent change, so that's reported as null too rather than
 * as a fake +Infinity% - the caller shows "new" for that case instead. */
function growthPct(current: number, previous: number | null): number | null {
  if (previous === null || previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

/** Every attribute Odoo has for a variant (products.variant_attributes),
 * as "Name: Value, Name: Value" - the raw sync, not just the colour/size/
 * type columns broken out from it. */
function formatAttributes(attrs: Record<string, string> | null): string {
  if (!attrs) return "-";
  const entries = Object.entries(attrs);
  return entries.length
    ? entries.map(([name, value]) => `${name}: ${value}`).join(", ")
    : "-";
}

type ChartPoint = { x: number; y: number } | null;

/** SVG path across a series of points, starting a new subpath after every
 * null (a day with no data) so gaps in the sync show as gaps in the line
 * rather than a false dip to zero. */
function linePath(points: ChartPoint[]): string {
  let d = "";
  let started = false;
  for (const p of points) {
    if (!p) {
      started = false;
      continue;
    }
    d += `${started ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)} `;
    started = true;
  }
  return d.trim();
}

/** Fill under a line (same gap handling as linePath), one closed shape per
 * unbroken run of at least two points - a single isolated point has no
 * area to fill. */
function areaPath(points: ChartPoint[], baseline: number): string {
  let d = "";
  let run: { x: number; y: number }[] = [];
  const flush = () => {
    if (run.length > 1) {
      d += `M${run[0].x.toFixed(1)},${baseline} `;
      for (const p of run) d += `L${p.x.toFixed(1)},${p.y.toFixed(1)} `;
      d += `L${run[run.length - 1].x.toFixed(1)},${baseline} Z `;
    }
    run = [];
  };
  for (const p of points) {
    if (!p) {
      flush();
      continue;
    }
    run.push(p);
  }
  flush();
  return d.trim();
}

interface SearchParams {
  from?: string;
  to?: string;
  store?: string | string[];
  color?: string | string[];
  size?: string | string[];
  type?: string | string[];
  product?: string;
}

interface DailyRow {
  day: string;
  revenue: number;
  units: number;
  order_count: number;
}
interface StoreRollupRow {
  store_id: number | null;
  store_name: string;
  units: number;
  revenue: number;
}
interface TopProductRow {
  template_id: number;
  product_name: string;
  units: number;
  revenue: number;
}
interface TopVariantRow {
  product_id: number;
  product_name: string;
  sku: string | null;
  color: string | null;
  size: string | null;
  variant_type: string | null;
  category_name: string | null;
  variant_attributes: Record<string, string> | null;
  units: number;
  revenue: number;
}
interface TotalsRow {
  revenue: number;
  units: number;
  order_count: number;
  line_count: number;
}

/**
 * Rollups live in Postgres functions (migration 0022) because the line table
 * below is capped at ROW_LIMIT - aggregating the capped rows in JS would
 * quietly describe only the first 1000 lines. If the migration hasn't been
 * run yet the page still works: every section that needs a rollup says so
 * instead of rendering a number it can't stand behind.
 */
async function rollup<T>(
  call: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<{ rows: T[]; error: string | null }> {
  const { data, error } = await call;
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as T[], error: null };
}

function SectionHeading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-[var(--ops-rule)] pb-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8">
      <h2 className="text-sm font-bold uppercase tracking-wide">{title}</h2>
      {subtitle && (
        <p className="max-w-xl text-xs text-zinc-500 sm:text-right">
          {subtitle}
        </p>
      )}
    </div>
  );
}

function GrowthBadge({ pct, spanDays }: { pct: number | null; spanDays: number }) {
  if (pct === null) return null;
  const flat = Math.abs(pct) < 0.05;
  return (
    <div
      className={`mt-1 text-xs ${
        flat
          ? "text-zinc-400"
          : pct > 0
            ? "text-[var(--ops-positive)]"
            : "text-[var(--ops-negative)]"
      }`}
    >
      {flat ? "–" : pct > 0 ? "▲" : "▼"} {Math.abs(pct).toFixed(1)}% vs
      previous {spanDays}d
    </div>
  );
}

type ProductFacetRow = {
  name: string | null;
  color: string | null;
  size: string | null;
};

/**
 * Every product's name/colour/size, for the filter dropdowns. Paged because
 * PostgREST caps a single response at 1000 rows - the old
 * `select("color")` per column silently stopped at 1000 *variants*, so a
 * colour or size that only appeared further down the table never showed up
 * as an option.
 */
async function fetchProductFacets(
  supabase: ReturnType<typeof createAdminClient>,
): Promise<ProductFacetRow[]> {
  const PAGE = 1000;
  const MAX_PAGES = 50;
  // One cheap count first, then every page at once - walking the pages one
  // after another made this a chain of round trips on every page load.
  const { count } = await supabase
    .from("products")
    .select("id", { count: "exact", head: true });
  const pageCount = Math.min(Math.ceil((count ?? 0) / PAGE), MAX_PAGES);
  const pages = await Promise.all(
    Array.from({ length: pageCount }, async (_, i) => {
      const { data } = await supabase
        .from("products")
        .select("name, color, size")
        .order("id")
        .range(i * PAGE, (i + 1) * PAGE - 1);
      return (data ?? []) as ProductFacetRow[];
    }),
  );
  return pages.flat();
}

function RollupUnavailable({ message }: { message: string }) {
  return (
    <p className="mt-2 border border-[var(--ops-notice-border)] bg-[var(--ops-notice-bg)] px-3 py-2 text-xs text-[var(--ops-notice-ink)]">
      Not shown - a sales rollup function isn&apos;t available. Make sure
      every migration in <code>supabase/migrations/</code> numbered 0022 and
      above has been run, in order, in the Supabase SQL editor. If you just
      ran one and this is still showing, PostgREST&apos;s schema cache is
      probably stale - run <code>{"NOTIFY pgrst, 'reload schema';"}</code> in
      the SQL editor (or Project Settings → API → Reload schema cache).
      ({message})
    </p>
  );
}

const CHART_W = 720;
const CHART_H = 240;
const PAD_L = 64;
const PAD_R = 10;
const PAD_T = 10;
const PAD_B = 26;

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-16">
        <h1 className="text-4xl font-bold uppercase mb-2 leading-[0.95] tracking-tight sm:text-6xl">
          Sales Dashboard
        </h1>
        <p className="mt-2 text-zinc-600">
          Not set up yet - SUPABASE_SERVICE_ROLE_KEY is missing. See the
          README for what to configure before this page will work.
        </p>
      </div>
    );
  }

  const params = await searchParams;
  const defaults = defaultDateRange();
  const from = params.from || defaults.from;
  const to = params.to || defaults.to;
  // A store checkbox stands for a whole physical store, which can be several
  // Odoo registers (see store-groups.ts), so its value is a comma-joined id
  // list; a plain single id (an older bookmarked URL) parses the same way.
  const storeIds = toArray(params.store)
    .flatMap((v) => v.split(","))
    .map(Number)
    .filter(Number.isFinite);
  const colors = toArray(params.color);
  const sizes = toArray(params.size);
  const types = toArray(params.type);
  const productName = (params.product ?? "").trim();

  // Half-open [from 00:00 WITA, day-after-to 00:00 WITA) so the last day is
  // included whole rather than stopping a second short of midnight.
  const fromIso = `${from}T00:00:00${BALI_UTC_OFFSET}`;
  const toIso = `${addDays(to, 1)}T00:00:00${BALI_UTC_OFFSET}`;

  // The comparison period: the same number of days, immediately before
  // `from`. Not "same dates last year" - that would need a full year of
  // synced Odoo history, which this app doesn't assume it has yet.
  const spanDays = Math.max(
    Math.round((utcMidnight(to) - utcMidnight(from)) / DAY_MS) + 1,
    1,
  );
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(spanDays - 1));
  const prevFromIso = `${prevFrom}T00:00:00${BALI_UTC_OFFSET}`;
  const prevToIso = `${addDays(prevTo, 1)}T00:00:00${BALI_UTC_OFFSET}`;

  const supabase = createAdminClient();

  const returnTo = new URLSearchParams();
  if (params.from) returnTo.set("from", params.from);
  if (params.to) returnTo.set("to", params.to);
  for (const v of toArray(params.store)) returnTo.append("store", v);
  for (const v of toArray(params.color)) returnTo.append("color", v);
  for (const v of toArray(params.size)) returnTo.append("size", v);
  for (const v of toArray(params.type)) returnTo.append("type", v);
  if (params.product) returnTo.set("product", params.product);
  const returnToUrl = `/operations${returnTo.toString() ? `?${returnTo}` : ""}`;

  // products.variant_type only exists once migration 0022 has been run.
  // Probe for it rather than letting every query on this page 400. It runs
  // alongside the rollups below, not ahead of them.
  const variantTypeProbe = (async () =>
    supabase.from("products").select("variant_type").limit(1))();

  const filterArgs = {
    p_store_ids: storeIds.length ? storeIds : null,
    p_colors: colors.length ? colors : null,
    p_sizes: sizes.length ? sizes : null,
    p_types: types.length ? types : null,
    p_product_name: productName || null,
  };
  const rollupArgs = { p_from: fromIso, p_to: toIso, ...filterArgs };
  const prevRollupArgs = { p_from: prevFromIso, p_to: prevToIso, ...filterArgs };

  const dataPromise = Promise.all([
    supabase.from("stores").select("id, name").order("name"),
    fetchProductFacets(supabase),
    supabase
      .from("sync_runs")
      .select("status, started_at, finished_at, orders_synced, error_message")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    rollup<TotalsRow>(supabase.rpc("ops_sales_totals", rollupArgs)),
    rollup<DailyRow>(supabase.rpc("ops_sales_daily", rollupArgs)),
    rollup<StoreRollupRow>(supabase.rpc("ops_sales_by_store", rollupArgs)),
    rollup<TopProductRow>(
      supabase.rpc("ops_top_products", {
        ...rollupArgs,
        p_limit: TOP_PRODUCTS_LIMIT,
      }),
    ),
    rollup<TopVariantRow>(
      supabase.rpc("ops_top_variants", {
        ...rollupArgs,
        p_limit: TOP_VARIANTS_LIMIT,
      }),
    ),
    // For the growth badges and the "previous period" line on the trend
    // chart - same filters, the immediately preceding date range.
    rollup<TotalsRow>(supabase.rpc("ops_sales_totals", prevRollupArgs)),
    rollup<DailyRow>(supabase.rpc("ops_sales_daily", prevRollupArgs)),
  ]);
  // Nothing awaits this until the probe below resolves; make sure an early
  // failure isn't reported as unhandled while that happens.
  dataPromise.catch(() => {});

  const hasVariantType = !(await variantTypeProbe).error;

  const productColumns = [
    "name",
    "sku",
    "color",
    "size",
    hasVariantType ? "variant_type" : null,
    hasVariantType ? "variant_attributes" : null,
    "category_id",
    "product_categories ( id, name )",
  ]
    .filter(Boolean)
    .join(", ");

  let query = supabase
    .from("order_lines")
    .select(
      `
      id, qty, unit_price, subtotal,
      orders!inner ( order_date, store_id, pos_reference, stores ( id, name ) ),
      products!inner ( ${productColumns} )
    `,
    )
    .gte("orders.order_date", fromIso)
    .lt("orders.order_date", toIso)
    .order("order_date", { referencedTable: "orders", ascending: false })
    .limit(ROW_LIMIT);

  if (storeIds.length) query = query.in("orders.store_id", storeIds);
  if (colors.length) query = query.in("products.color", colors);
  if (sizes.length) query = query.in("products.size", sizes);
  if (types.length && hasVariantType)
    query = query.in("products.variant_type", types);
  if (productName) query = query.eq("products.name", productName);

  // Fired now so it overlaps the rollups already in flight.
  const linesPromise = (async () => query)();

  const [
    { data: stores },
    productFacetRows,
    { data: lastSync },
    totalsResult,
    dailyResult,
    byStoreResult,
    topProductsResult,
    topVariantsResult,
    prevTotalsResult,
    prevDailyResult,
  ] = await dataPromise;

  const selectableStores = buildStoreGroups(
    (stores ?? []).filter(
      (s) => !HIDDEN_STORE_NAMES.has(s.name.trim().toLowerCase()),
    ),
  );
  // Every register (hidden ones too) -> its physical store, so the pie and
  // the table fold an older and newer register together under one label.
  const storeGroupByStoreId = new Map<number, { key: string; label: string }>();
  for (const g of buildStoreGroups(stores ?? [])) {
    for (const id of g.ids) storeGroupByStoreId.set(id, g);
  }
  // One entry per product family (Odoo product template - products.name is
  // the template name, shared by all of its colour/size variants), with the
  // colours and sizes that family actually comes in. Loyalty "Redeem ..."
  // lines aren't merchandise, same exclusion as the Top products tables.
  const familyMap = new Map<string, { colors: Set<string>; sizes: Set<string> }>();
  for (const r of productFacetRows) {
    if (!r.name || /^redeem/i.test(r.name)) continue;
    let entry = familyMap.get(r.name);
    if (!entry) {
      entry = { colors: new Set(), sizes: new Set() };
      familyMap.set(r.name, entry);
    }
    if (r.color) entry.colors.add(r.color);
    if (r.size) entry.sizes.add(r.size);
  }
  const productFamilies: ProductFamily[] = Array.from(familyMap, ([name, f]) => ({
    name,
    colors: Array.from(f.colors).sort(),
    sizes: Array.from(f.sizes).sort(),
  })).sort((a, b) => a.name.localeCompare(b.name));

  const { data: rows, error } = await linesPromise;

  type Row = {
    id: number;
    qty: number;
    unit_price: number;
    subtotal: number;
    orders: {
      order_date: string;
      pos_reference: string | null;
      stores: { id: number; name: string } | null;
    } | null;
    products: {
      name: string;
      sku: string | null;
      color: string | null;
      size: string | null;
      variant_type?: string | null;
      variant_attributes?: Record<string, string> | null;
      product_categories: { id: number; name: string } | null;
    } | null;
  };

  const lines = (rows ?? []) as unknown as Row[];
  const salesLineRows: SalesLineRow[] = lines.map((line) => ({
    id: line.id,
    dateMs: line.orders?.order_date ? new Date(line.orders.order_date).getTime() : 0,
    dateLabel: line.orders?.order_date
      ? orderDateFormatter.format(new Date(line.orders.order_date))
      : "-",
    orderRef: line.orders?.pos_reference ?? "-",
    store:
      (line.orders?.stores
        ? storeGroupByStoreId.get(line.orders.stores.id)?.label
        : undefined) ??
      line.orders?.stores?.name ??
      "-",
    sku: line.products?.sku ?? "-",
    product: line.products?.name ?? "-",
    category: line.products?.product_categories?.name ?? "-",
    variant: line.products?.color ?? "-",
    type: line.products?.variant_type ?? "-",
    size: line.products?.size ?? "-",
    attributes: formatAttributes(line.products?.variant_attributes ?? null),
    qty: Number(line.qty),
    subtotal: Number(line.subtotal),
    subtotalLabel: currencyFormatter.format(Number(line.subtotal)),
  }));

  const totals = totalsResult.rows[0];
  // Fall back to the capped rows only if the rollup isn't available, and
  // label the tiles accordingly rather than passing a partial sum off as the
  // real total.
  const totalsAreCapped = !totals;
  const totalRevenue = totals
    ? Number(totals.revenue)
    : lines.reduce((sum, l) => sum + Number(l.subtotal), 0);
  const totalQty = totals
    ? Number(totals.units)
    : lines.reduce((sum, l) => sum + Number(l.qty), 0);
  const totalOrders = totals ? Number(totals.order_count) : null;
  const totalLines = totals ? Number(totals.line_count) : lines.length;

  const prevTotals = prevTotalsResult.rows[0];
  // Only compare when both sides come from the real rollup - comparing a
  // proper previous total against a capped current-period estimate (or
  // vice versa) would be comparing two different things.
  const canShowGrowth = Boolean(totals && prevTotals);
  const revenueGrowth = canShowGrowth
    ? growthPct(totalRevenue, Number(prevTotals!.revenue))
    : null;
  const unitsGrowth = canShowGrowth
    ? growthPct(totalQty, Number(prevTotals!.units))
    : null;
  const ordersGrowth =
    canShowGrowth && totalOrders !== null
      ? growthPct(totalOrders, Number(prevTotals!.order_count))
      : null;

  // --- Sales over time: this period vs the previous one -----------------
  const daily = dailyResult.rows.map((d) => ({
    day: d.day,
    revenue: Number(d.revenue),
    units: Number(d.units),
    orders: Number(d.order_count),
  }));
  const prevDaily = prevDailyResult.rows.map((d) => ({
    day: d.day,
    revenue: Number(d.revenue),
    units: Number(d.units),
    orders: Number(d.order_count),
  }));
  // Only true once the rollup for the previous period actually succeeded -
  // if it hasn't, the current period's chart still works, it just draws
  // alone rather than pretending there's a comparison.
  const hasComparison = !prevDailyResult.error;

  const positiveDays = daily.filter((d) => d.revenue > 0);
  const negativeDayCount = daily.length - positiveDays.length;

  // Index-aligned by day offset from each period's start, not by calendar
  // date - that's what lets "day 5 of this period" line up with "day 5 of
  // the previous period" on the same x position even though the actual
  // dates differ (and may cross a month boundary differently on each side).
  // A day that netted zero/negative (refunds) or was never synced reads as
  // a gap (null), same as the old bar chart's "no bar" days.
  const currentByDate = new Map(daily.map((d) => [d.day, d]));
  const previousByDate = new Map(prevDaily.map((d) => [d.day, d]));
  const currentDaily = Array.from({ length: spanDays }, (_, i) => {
    const row = currentByDate.get(addDays(from, i));
    return row && row.revenue > 0 ? row : null;
  });
  const previousDaily = Array.from({ length: spanDays }, (_, i) => {
    const row = previousByDate.get(addDays(prevFrom, i));
    return hasComparison && row && row.revenue > 0 ? row : null;
  });

  const plotW = CHART_W - PAD_L - PAD_R;
  const plotH = CHART_H - PAD_T - PAD_B;
  const chartBaseline = PAD_T + plotH;
  const allRevenues = [...currentDaily, ...previousDaily]
    .filter((d): d is NonNullable<typeof d> => d !== null)
    .map((d) => d.revenue);
  const dayStep = niceStep(Math.max(...allRevenues, 1) / 4);
  const dayYMax = dayStep * 4;
  const daySlot = plotW / spanDays;
  const chartX = (i: number) => PAD_L + (i + 0.5) * daySlot;
  const chartY = (value: number) => PAD_T + plotH - (value / dayYMax) * plotH;
  const dayTicks = [0, dayStep, dayStep * 2, dayStep * 3, dayStep * 4];

  const currentPoints = currentDaily.map((d, i) =>
    d ? { x: chartX(i), y: chartY(d.revenue) } : null,
  );
  const previousPoints = previousDaily.map((d, i) =>
    d ? { x: chartX(i), y: chartY(d.revenue) } : null,
  );
  const currentLineD = linePath(currentPoints);
  const currentAreaD = areaPath(currentPoints, chartBaseline);
  const previousLineD = linePath(previousPoints);
  const previousAreaD = areaPath(previousPoints, chartBaseline);

  const chartDays = Array.from({ length: spanDays }, (_, i) => {
    const c = currentDaily[i];
    const p = previousDaily[i];
    return {
      x: chartX(i),
      currentY: c ? chartY(c.revenue) : null,
      previousY: p ? chartY(p.revenue) : null,
      currentLabel: dayLabelFormatter.format(
        new Date(`${addDays(from, i)}T00:00:00Z`),
      ),
      previousLabel: dayLabelFormatter.format(
        new Date(`${addDays(prevFrom, i)}T00:00:00Z`),
      ),
      currentValueLabel: c ? currencyFormatter.format(c.revenue) : "No sales",
      previousValueLabel: hasComparison
        ? p
          ? currencyFormatter.format(p.revenue)
          : "No sales"
        : null,
      currentUnits: c ? c.units : null,
      currentOrders: c ? c.orders : null,
      previousUnits: p ? p.units : null,
      previousOrders: p ? p.orders : null,
    };
  });

  const periodLabel = (day: string) =>
    dayLabelFormatter.format(new Date(`${day}T00:00:00Z`));
  const xLabelEvery = Math.max(1, Math.ceil(spanDays / 7));
  const xLabels = Array.from({ length: spanDays }, (_, i) => addDays(from, i))
    .map((day, i) => ({ day, i }))
    .filter(({ i }) => i % xLabelEvery === 0);

  // --- Store split pie -------------------------------------------------
  const storeRollupMap = new Map<
    string,
    { key: string; name: string; revenue: number; units: number }
  >();
  for (const s of byStoreResult.rows) {
    const group = s.store_id != null ? storeGroupByStoreId.get(s.store_id) : null;
    const key = group?.key ?? String(s.store_id ?? "unassigned");
    const entry = storeRollupMap.get(key) ?? {
      key,
      name: group?.label ?? s.store_name,
      revenue: 0,
      units: 0,
    };
    entry.revenue += Number(s.revenue);
    entry.units += Number(s.units);
    storeRollupMap.set(key, entry);
  }
  const storeRollup = [...storeRollupMap.values()].sort(
    (a, b) => b.revenue - a.revenue,
  );
  const pieStores = storeRollup.filter((s) => s.revenue > 0);
  const pieExcluded = storeRollup.length - pieStores.length;
  const pieTotal = pieStores.reduce((sum, s) => sum + s.revenue, 0);
  const pieSlices = pieStores.reduce<
    { key: string; name: string; revenue: number; pct: number; start: number; end: number }[]
  >((acc, s) => {
    const pct = pieTotal ? (s.revenue / pieTotal) * 100 : 0;
    const start = acc.length ? acc[acc.length - 1].end : 0;
    acc.push({ ...s, pct, start, end: start + pct });
    return acc;
  }, []);
  const PIE_SCOPE = "ops-store-pie";
  const BAR_SCOPE = "ops-bar";
  const TREND_SCOPE = "ops-trend";
  // Series colours are custom properties defined once on the page root, so
  // the dark-mode step can be swapped by a media query (an inline style
  // can't do that on its own).
  const vizCss =
    paletteCss(
      PIE_SCOPE,
      pieSlices.map((s) => s.key),
      "c-",
      BRAND_PALETTE,
    ) +
    paletteCss(BAR_SCOPE, ["bar"], "c-", BRAND_PALETTE) +
    paletteCss(TREND_SCOPE, ["current", "previous"], "c-", BRAND_PALETTE);
  const conicStops = pieSlices
    .map(
      (s) =>
        `${paletteVar(s.key)} ${s.start.toFixed(2)}% ${s.end.toFixed(2)}%`,
    )
    .join(", ");

  // --- Top products bars -----------------------------------------------
  const topProducts = topProductsResult.rows.map((p) => ({
    templateId: p.template_id,
    name: p.product_name,
    units: Number(p.units),
    revenue: Number(p.revenue),
  }));
  const topProductMaxUnits = Math.max(...topProducts.map((p) => p.units), 1);

  const topVariants = topVariantsResult.rows.map((v) => ({
    ...v,
    units: Number(v.units),
    revenue: Number(v.revenue),
  }));

  return (
    <div className={`mx-auto max-w-[1800px] px-6 py-10 lg:px-10 ${PIE_SCOPE} ${BAR_SCOPE} ${TREND_SCOPE}`}>
      <style dangerouslySetInnerHTML={{ __html: vizCss }} />
      <h1 className="text-4xl font-bold uppercase mb-2 leading-[0.95] tracking-tight sm:text-6xl">Sales Dashboard</h1>
      <p className="mt-1 text-sm text-zinc-600">
        Synced from Odoo POS. Dates and daily buckets are Bali time (WITA).{" "}
        {!process.env.ODOO_URL &&
          "Odoo isn't connected yet, so there's no data to show - see README."}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 p-3 text-sm">
        <span className="text-zinc-500">Last sync:</span>
        {lastSync ? (
          <span>
            {lastSync.status === "success" && (
              <>
                ✅ succeeded {new Date(lastSync.started_at).toLocaleString()} -{" "}
                {lastSync.orders_synced} orders
              </>
            )}
            {lastSync.status === "error" && (
              <span className="text-[var(--ops-negative)]">
                ❌ failed {new Date(lastSync.started_at).toLocaleString()}:{" "}
                {lastSync.error_message}
              </span>
            )}
            {lastSync.status === "running" && (
              <>⏳ still running (started {new Date(lastSync.started_at).toLocaleString()})</>
            )}
          </span>
        ) : (
          <span>never run</span>
        )}
        <form action={syncNowAction} className="ml-auto flex items-center gap-2">
          <input type="hidden" name="returnTo" value={returnToUrl} />
          <label className="flex items-center gap-1.5 text-xs text-zinc-500">
            Days back
            <input
              type="number"
              name="days"
              defaultValue={7}
              min={1}
              max={90}
              className="w-16 rounded border border-zinc-300 px-2 py-1 text-sm"
            />
          </label>
          <SubmitButton className="border border-[var(--ops-rule)] px-3 py-1 text-xs font-medium uppercase tracking-wider hover:bg-zinc-100">
            Sync now
          </SubmitButton>
        </form>
      </div>
      <p className="mt-1.5 text-[11px] text-zinc-500">
        The automatic daily sync only covers the last 2 days each run - if
        it ever misses a few days in a row (a deploy, Odoo downtime), those
        days stay a gap in the chart/table below until backfilled. If you
        spot a gap, raise &quot;Days back&quot; enough to cover it (back to
        the last date you know was synced) and click Sync now. To load
        everything since the very first sale recorded in Odoo, use
        &quot;Sync all history&quot; - it works through the history in
        two-week windows, so keep the page open until it says Done.
      </p>
      <div className="mt-2">
        <SyncHistoryButton />
      </div>

      <Form action=""
        className="mt-6 border border-zinc-200 border-t-2 border-t-[var(--ops-rule)] p-4"
      >
        <FilterFields
          families={productFamilies}
          initialProduct={productName}
          initialColors={colors}
          initialSizes={sizes}
          from={from}
          to={to}
        />

        <fieldset className="mt-4">
          <legend className="text-sm">Stores</legend>
          <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-2">
            {selectableStores.map((s) => (
              <label
                key={s.key}
                className="flex items-center gap-2 text-sm text-zinc-700"
              >
                <input
                  type="checkbox"
                  name="store"
                  value={s.ids.join(",")}
                  defaultChecked={s.ids.some((id) => storeIds.includes(id))}
                  className="h-4 w-4 rounded border-zinc-300"
                />
                {s.label}
              </label>
            ))}
            {!selectableStores.length && (
              <span className="text-sm text-zinc-500">No stores synced yet.</span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Nothing ticked = all stores.
          </p>
        </fieldset>

        <SubmitButton className="mt-4 bg-zinc-900 px-5 py-2 text-xs font-medium uppercase tracking-wider text-zinc-50 hover:opacity-90">
          Apply filters
        </SubmitButton>
      </Form>

      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="border border-zinc-200 border-t-2 border-t-[var(--ops-rule)] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Revenue</div>
          <div className="text-2xl font-medium tracking-tight">
            {currencyFormatter.format(totalRevenue)}
          </div>
          <GrowthBadge pct={revenueGrowth} spanDays={spanDays} />
        </div>
        <div className="border border-zinc-200 border-t-2 border-t-[var(--ops-rule)] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Units sold</div>
          <div className="text-2xl font-medium tracking-tight">{totalQty.toLocaleString()}</div>
          <GrowthBadge pct={unitsGrowth} spanDays={spanDays} />
        </div>
        <div className="border border-zinc-200 border-t-2 border-t-[var(--ops-rule)] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Orders</div>
          <div className="text-2xl font-medium tracking-tight">
            {totalOrders !== null ? totalOrders.toLocaleString() : "-"}
          </div>
          <GrowthBadge pct={ordersGrowth} spanDays={spanDays} />
        </div>
        <div className="border border-zinc-200 border-t-2 border-t-[var(--ops-rule)] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Line items</div>
          <div className="text-2xl font-medium tracking-tight">{totalLines.toLocaleString()}</div>
        </div>
      </div>
      {totalsAreCapped && (
        <p className="mt-2 text-xs text-[var(--ops-notice-ink)]">
          These cover only the first {ROW_LIMIT} lines in the range, not the
          whole range - run migration 0022 for true totals.
        </p>
      )}

      {error && (
        <p className="mt-6 text-sm text-[var(--ops-negative)]">Query error: {error.message}</p>
      )}

      {/* Chart on the left, store split + top products stacked beside it: at
          the wider page width a full-width chart scaled to ~500px tall. */}
      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      {/* --- Sales over time --- */}
      <div>
        <SectionHeading
          title="Sales over time"
          subtitle="Revenue per trading day (Bali time), against the same number of days immediately before this range."
        />
        {dailyResult.error ? (
          <RollupUnavailable message={dailyResult.error} />
        ) : !positiveDays.length ? (
          <p className="mt-2 text-sm text-zinc-500">
            No sales in this range yet.
          </p>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-6 text-xs">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: paletteVar("current") }}
                />
                <div>
                  <div className="font-medium text-zinc-700">
                    This period
                  </div>
                  <div className="text-zinc-400">
                    {periodLabel(from)} – {periodLabel(to)}
                  </div>
                </div>
              </div>
              {hasComparison && (
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: paletteVar("previous") }}
                  />
                  <div>
                    <div className="font-medium text-zinc-700">
                      Previous period
                    </div>
                    <div className="text-zinc-400">
                      {periodLabel(prevFrom)} – {periodLabel(prevTo)}
                    </div>
                  </div>
                </div>
              )}
            </div>
            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              className="mt-3 h-auto w-full"
              role="img"
              aria-label="Revenue per day, this period vs the previous one"
            >
              {dayTicks.map((t) => (
                <g key={t}>
                  <line
                    x1={PAD_L}
                    x2={CHART_W - PAD_R}
                    y1={chartY(t)}
                    y2={chartY(t)}
                    stroke="currentColor"
                    className="text-zinc-200"
                    strokeWidth={1}
                  />
                  <text
                    x={PAD_L - 6}
                    y={chartY(t) + 3}
                    textAnchor="end"
                    className="fill-zinc-400 text-[9px]"
                  >
                    {formatRupiahCompact(t)}
                  </text>
                </g>
              ))}
              {hasComparison && (
                <>
                  <path
                    d={previousAreaD}
                    style={{ fill: paletteVar("previous") }}
                    className="opacity-10"
                  />
                  <path
                    d={previousLineD}
                    fill="none"
                    style={{ stroke: paletteVar("previous") }}
                    strokeWidth={1.5}
                  />
                  {previousPoints.map(
                    (p, i) =>
                      p && (
                        <circle
                          key={i}
                          cx={p.x}
                          cy={p.y}
                          r={2}
                          style={{ fill: paletteVar("previous") }}
                        />
                      ),
                  )}
                </>
              )}
              <path
                d={currentAreaD}
                style={{ fill: paletteVar("current") }}
                className="opacity-10"
              />
              <path
                d={currentLineD}
                fill="none"
                style={{ stroke: paletteVar("current") }}
                strokeWidth={2}
              />
              {currentPoints.map(
                (p, i) =>
                  p && (
                    <circle
                      key={i}
                      cx={p.x}
                      cy={p.y}
                      r={2.5}
                      style={{ fill: paletteVar("current") }}
                    />
                  ),
              )}
              <SalesOverTimeChart
                days={chartDays}
                daySlot={daySlot}
                chartLeft={PAD_L}
                chartRight={CHART_W - PAD_R}
                chartTop={PAD_T}
                chartBottom={chartBaseline}
                currentColor={paletteVar("current")}
                previousColor={paletteVar("previous")}
              />
              {xLabels.map(({ day, i }) => (
                <text
                  key={day}
                  x={chartX(i)}
                  y={CHART_H - PAD_B + 15}
                  textAnchor="middle"
                  className="fill-zinc-400 text-[9px]"
                >
                  {dayLabelFormatter.format(new Date(`${day}T00:00:00Z`))}
                </text>
              ))}
            </svg>
            <p className="mt-1 text-[10px] text-zinc-400">
              A gap in a line means no synced sales that day (or the day
              netted zero or less in refunds) - it isn&apos;t necessarily a
              zero-sales day, just one the Odoo sync hasn&apos;t covered.
              {negativeDayCount > 0 &&
                ` ${negativeDayCount} day(s) in this period netted zero or less - see the table view.`}
              {!hasComparison &&
                ` Comparison to the previous period isn't available (${prevDailyResult.error}).`}
            </p>
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-zinc-500 hover:underline">
                Table view
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[420px] text-left text-xs">
                  <thead>
                    <tr className="text-zinc-500">
                      <th className="px-2 py-1">Day</th>
                      <th className="px-2 py-1 text-right">Revenue</th>
                      <th className="px-2 py-1 text-right">Units</th>
                      <th className="px-2 py-1 text-right">Orders</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.map((d) => (
                      <tr
                        key={d.day}
                        className="border-t border-zinc-100"
                      >
                        <td className="px-2 py-1">
                          {dayLabelFormatter.format(new Date(`${d.day}T00:00:00Z`))}
                        </td>
                        <td className="px-2 py-1 text-right">
                          {currencyFormatter.format(d.revenue)}
                        </td>
                        <td className="px-2 py-1 text-right">{d.units}</td>
                        <td className="px-2 py-1 text-right">{d.orders}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </div>

      <div className="space-y-10">
        {/* --- Sales split by store --- */}
        <div>
          <SectionHeading
            title="Sales by store"
            subtitle="Share of revenue over the filtered range."
          />
          {byStoreResult.error ? (
            <RollupUnavailable message={byStoreResult.error} />
          ) : !pieSlices.length ? (
            <p className="mt-2 text-sm text-zinc-500">No sales in this range yet.</p>
          ) : (
            <div>
              <div className="mt-3 flex flex-wrap items-center gap-6">
                <div
                  className="h-40 w-40 shrink-0 rounded-full"
                  style={{ background: `conic-gradient(${conicStops})` }}
                  role="img"
                  aria-label="Revenue share by store"
                />
                <ul className="space-y-1 text-sm">
                  {pieSlices.map((s) => (
                    <li key={s.key} className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: paletteVar(s.key) }}
                      />
                      <span className="text-zinc-600">
                        {s.name}
                      </span>
                      <span className="text-zinc-400">
                        {s.pct.toFixed(1)}% ({formatRupiahCompact(s.revenue)})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              {pieExcluded > 0 && (
                <p className="mt-2 text-[10px] text-zinc-400">
                  {pieExcluded} store(s) netted zero or less over this range
                  (refunds outweighing sales) and can&apos;t be drawn as a
                  slice.
                </p>
              )}
            </div>
          )}
        </div>

        {/* --- Top products --- */}
        <div>
          <SectionHeading
            title={`Top ${TOP_PRODUCTS_LIMIT} products sold`}
            subtitle="By units, with all colour/size/type variants of a product counted together."
          />
          {topProductsResult.error ? (
            <RollupUnavailable message={topProductsResult.error} />
          ) : !topProducts.length ? (
            <p className="mt-2 text-sm text-zinc-500">No sales in this range yet.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {topProducts.map((p) => (
                <div key={p.templateId} className="text-xs">
                  <div className="flex justify-between gap-3 text-zinc-500">
                    <span className="truncate" title={p.name}>
                      {p.name}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {p.units.toLocaleString()} units ·{" "}
                      {formatRupiahCompact(p.revenue)}
                    </span>
                  </div>
                  <div className="mt-0.5 h-3 bg-zinc-100">
                    <div
                      className="h-3"
                      style={{
                        width: `${(p.units / topProductMaxUnits) * 100}%`,
                        backgroundColor: paletteVar("bar"),
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      </div>

      {/* --- Top variants --- */}
      <div className="mt-10">
        <SectionHeading
          title={`Top ${TOP_VARIANTS_LIMIT} product variants sold`}
          subtitle="One row per Odoo variant (SKU), by units sold over the filtered range."
        />
        {topVariantsResult.error ? (
          <RollupUnavailable message={topVariantsResult.error} />
        ) : (
          <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200">
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-left">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2">Variants</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Size</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Attributes</th>
                  <th className="px-3 py-2 text-right">Units</th>
                  <th className="px-3 py-2 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {topVariants.map((v, i) => (
                  <tr
                    key={v.product_id}
                    className="border-t border-zinc-100"
                  >
                    <td className="px-3 py-2 text-zinc-400">{i + 1}</td>
                    <td className="px-3 py-2 font-mono text-xs">{v.sku ?? "-"}</td>
                    <td className="px-3 py-2">{v.product_name}</td>
                    <td className="px-3 py-2">{v.color ?? "-"}</td>
                    <td className="px-3 py-2">{v.variant_type ?? "-"}</td>
                    <td className="px-3 py-2">{v.size ?? "-"}</td>
                    <td className="px-3 py-2">{v.category_name ?? "-"}</td>
                    <td className="px-3 py-2 text-xs text-zinc-500">
                      {formatAttributes(v.variant_attributes)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {v.units.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {currencyFormatter.format(v.revenue)}
                    </td>
                  </tr>
                ))}
                {!topVariants.length && (
                  <tr>
                    <td colSpan={10} className="px-3 py-6 text-center text-zinc-500">
                      No sales in this range yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {!hasVariantType && (
          <p className="mt-2 text-xs text-[var(--ops-notice-ink)]">
            The Type and Attributes columns are empty until migration 0022
            has been run and the next Odoo sync has populated them.
          </p>
        )}
      </div>

      {/* --- Line-level detail --- */}
      <div className="mt-10">
        <SectionHeading
          title="Sales lines"
          subtitle={`Most recent first, up to ${ROW_LIMIT} rows.`}
        />
        <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200">
          <SalesLinesTable rows={salesLineRows} />
        </div>

        {lines.length === ROW_LIMIT && (
          <p className="mt-2 text-xs text-zinc-500">
            Showing the first {ROW_LIMIT} rows - narrow your date range for a
            complete list. The totals and sections above aggregate the whole
            range, so they aren&apos;t affected by this cap. Pagination is a
            phase 2 improvement.
          </p>
        )}
      </div>
    </div>
  );
}
