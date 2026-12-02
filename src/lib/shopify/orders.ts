/**
 * Turning Shopify orders into the app's online sales figures. Pure
 * functions (the API calls are in sync.ts).
 *
 * Online sales = Shopify's net sales: line items after discounts and
 * returns, without shipping or tax. Every channel except Shopify POS;
 * test and cancelled orders don't count. Months by order date in the
 * shop's time zone. Returns are taken off the order's own month (the app
 * reads each order's current value), where Shopify's own reports book them
 * in the month of the return - so a month can differ slightly from
 * Shopify's report while returns are still coming in.
 */

interface Money {
  shopMoney: { amount: string; currencyCode?: string };
}

export interface OrderNode {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  test: boolean;
  sourceName: string | null;
  displayFinancialStatus: string | null;
  currencyCode: string;
  taxesIncluded: boolean;
  currentSubtotalPriceSet: Money;
  currentTotalTaxSet: Money;
  currentTotalDiscountsSet: Money;
  totalShippingPriceSet: Money;
  currentTotalPriceSet: Money;
  lineItems: {
    nodes: {
      id: string;
      title: string;
      variantTitle: string | null;
      sku: string | null;
      quantity: number;
      currentQuantity: number;
      originalTotalSet: Money;
    }[];
  };
}

export interface OrderRow {
  id: number;
  name: string;
  created_at: string;
  updated_at: string;
  local_date: string;
  cancelled_at: string | null;
  test: boolean;
  source_name: string | null;
  financial_status: string | null;
  currency: string;
  taxes_included: boolean;
  subtotal: number;
  tax: number;
  discounts: number;
  shipping: number;
  total: number;
  net_sales: number;
  units: number;
}

export interface LineRow {
  id: number;
  order_id: number;
  title: string | null;
  variant_title: string | null;
  sku: string | null;
  quantity: number;
  current_quantity: number;
  gross: number;
}

const amount = (m: Money | null | undefined) => Number(m?.shopMoney?.amount ?? 0) || 0;
export const numericId = (gid: string) => Number(gid.split("/").pop());
const round2 = (v: number) => Math.round(v * 100) / 100;

/** YYYY-MM-DD of an instant in the shop's time zone. */
export function localDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

export function toRows(node: OrderNode, timeZone: string): { order: OrderRow; lines: LineRow[] } {
  const id = numericId(node.id);
  const subtotal = amount(node.currentSubtotalPriceSet);
  const tax = amount(node.currentTotalTaxSet);
  const shipping = amount(node.totalShippingPriceSet);
  // With tax-inclusive prices the subtotal contains tax: take out the items'
  // share of it (tax is split between items and shipping by their size).
  const itemsTax = node.taxesIncluded && subtotal + shipping > 0 ? (tax * subtotal) / (subtotal + shipping) : 0;
  const lines = node.lineItems.nodes.map((l) => ({
    id: numericId(l.id),
    order_id: id,
    title: l.title ?? null,
    variant_title: l.variantTitle ?? null,
    sku: l.sku || null,
    quantity: l.quantity,
    current_quantity: l.currentQuantity,
    gross: round2(amount(l.originalTotalSet)),
  }));
  return {
    order: {
      id,
      name: node.name,
      created_at: node.createdAt,
      updated_at: node.updatedAt,
      local_date: localDate(node.createdAt, timeZone),
      cancelled_at: node.cancelledAt,
      test: node.test,
      source_name: node.sourceName,
      financial_status: node.displayFinancialStatus,
      currency: node.currencyCode,
      taxes_included: node.taxesIncluded,
      subtotal: round2(subtotal),
      tax: round2(tax),
      discounts: round2(amount(node.currentTotalDiscountsSet)),
      shipping: round2(shipping),
      total: round2(amount(node.currentTotalPriceSet)),
      net_sales: round2(subtotal - itemsTax),
      units: lines.reduce((s, l) => s + l.current_quantity, 0),
    },
    lines,
  };
}

/**
 * Orders typed into Shopify by hand (draft orders - WhatsApp, DM and similar
 * sales) are online sales, labelled "Online concierge".
 */
export const CONCIERGE_SOURCE = "shopify_draft_order";
export const CONCIERGE_LABEL = "Online concierge";
export function isConcierge(o: Pick<OrderRow, "source_name">): boolean {
  return (o.source_name ?? "").toLowerCase() === CONCIERGE_SOURCE;
}

/** Does this order count as an online sale? (Not Shopify POS, not a test, not cancelled.) */
export function countsAsOnline(o: Pick<OrderRow, "source_name" | "test" | "cancelled_at">): boolean {
  return !o.test && !o.cancelled_at && (o.source_name ?? "").toLowerCase() !== "pos";
}

export interface MonthTotals {
  online_sales: number;
  orders_online: number;
  aov_online: number | null;
  /** The Online concierge part of online_sales / orders_online. */
  concierge_sales: number;
  orders_concierge: number;
}

/** Monthly online sales from `coveredFrom` (first of a month) on. */
export function monthlyTotals(orders: Pick<OrderRow, "local_date" | "net_sales" | "source_name" | "test" | "cancelled_at">[], coveredFrom: string): Map<string, MonthTotals> {
  const out = new Map<string, MonthTotals>();
  for (const o of orders) {
    const month = `${o.local_date.slice(0, 7)}-01`;
    if (month < coveredFrom || !countsAsOnline(o)) continue;
    const m = out.get(month) ?? { online_sales: 0, orders_online: 0, aov_online: null, concierge_sales: 0, orders_concierge: 0 };
    m.online_sales += o.net_sales;
    m.orders_online += 1;
    if (isConcierge(o)) {
      m.concierge_sales += o.net_sales;
      m.orders_concierge += 1;
    }
    out.set(month, m);
  }
  for (const m of out.values()) {
    m.online_sales = round2(m.online_sales);
    m.concierge_sales = round2(m.concierge_sales);
    m.aov_online = m.orders_online ? round2(m.online_sales / m.orders_online) : null;
  }
  return out;
}

/** First full month the app can see every order for, when Shopify only gives the last 60 days. */
export function firstFullMonthWithin(days: number, now: Date): string {
  const earliest = new Date(now.getTime() - days * 86400000);
  const next = new Date(Date.UTC(earliest.getUTCFullYear(), earliest.getUTCMonth() + (earliest.getUTCDate() === 1 ? 0 : 1), 1));
  return next.toISOString().slice(0, 10);
}
