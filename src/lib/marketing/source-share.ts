/**
 * The master sheet's "Source" tab, worked out from the app's own monthly
 * walk-in counts (the Visitors tab up to Oct 2026, the in-store form from
 * Nov 2026) so the two always agree. Pure functions.
 *
 * Source share - the sheet's method:
 *  - Cumulative = the source's count summed over every complete month
 *    (the month in progress is left out);
 *  - % Share = cumulative / the total of all sources;
 *  - Avg visits / month = cumulative / the months that source has a figure
 *    for (ChatGPT and WA Business were only asked from Apr 2026; TikTok is
 *    blank for three months) - not / every month.
 */

export interface WalkinMonth {
  date: string;
  metrics: Record<string, number>;
}

/** The sheet's eight sources, in the sheet's order and with its names. */
export const SOURCE_ROWS = [
  { metric: "walkin_walking_by_count", label: "Walk-ins" },
  { metric: "walkin_member_count", label: "Members (Retargeted)" },
  { metric: "walkin_google_maps_count", label: "Google Maps" },
  { metric: "walkin_friend_referral_count", label: "Recommended (Friend)" },
  { metric: "walkin_instagram_count", label: "Instagram" },
  { metric: "walkin_chatgpt_count", label: "ChatGPT" },
  { metric: "walkin_wa_business_count", label: "WA Business" },
  { metric: "walkin_tiktok_count", label: "TikTok" },
] as const;
const OTHER = { metric: "walkin_other_count", label: "Other" } as const;

export interface SourceShareRow {
  metric: string;
  label: string;
  cumulative: number;
  /** 0-1 */
  share: number;
  avgPerMonth: number | null;
  monthsWithData: number;
}

export interface SourceShare {
  rows: SourceShareRow[];
  total: number;
  /** First and last month counted (YYYY-MM-01), null when there are none. */
  from: string | null;
  to: string | null;
  months: number;
}

/** `before` is the first month to leave out (the month in progress). */
export function sourceShare(months: WalkinMonth[], { before }: { before: string }): SourceShare {
  const complete = months.filter((m) => m.date < before).sort((a, b) => a.date.localeCompare(b.date));
  const sources = [...SOURCE_ROWS, OTHER];
  const rows = sources.map(({ metric, label }) => {
    const values = complete.map((m) => m.metrics[metric]).filter((v): v is number => typeof v === "number");
    const cumulative = values.reduce((a, b) => a + b, 0);
    return { metric, label, cumulative, share: 0, avgPerMonth: values.length ? cumulative / values.length : null, monthsWithData: values.length };
  });
  // "Other" (form answers outside the sheet's sources) only shows once someone gave one.
  const shown = rows.filter((r) => r.metric !== OTHER.metric || r.cumulative > 0);
  const total = shown.reduce((a, r) => a + r.cumulative, 0);
  for (const r of shown) r.share = total ? r.cumulative / total : 0;
  return {
    rows: shown,
    total,
    from: complete[0]?.date ?? null,
    to: complete[complete.length - 1]?.date ?? null,
    months: complete.length,
  };
}

export interface GeoRow {
  location: string;
  approx_visitors: number;
}

export interface NationalitySplit {
  top: { location: string; visitors: number; share: number }[];
  /** Everything after the top N, folded together. */
  other: { locations: number; visitors: number; share: number } | null;
  total: number;
  all: { location: string; visitors: number; share: number }[];
}

/** The nationality table, largest first: the top `top` rows and the rest folded into "Other". */
export function nationalitySplit(geo: GeoRow[], top = 12): NationalitySplit {
  const total = geo.reduce((a, g) => a + Number(g.approx_visitors), 0);
  const all = geo
    .map((g) => ({ location: g.location, visitors: Number(g.approx_visitors), share: total ? Number(g.approx_visitors) / total : 0 }))
    .sort((a, b) => b.visitors - a.visitors || a.location.localeCompare(b.location));
  const rest = all.slice(top);
  const restVisitors = rest.reduce((a, r) => a + r.visitors, 0);
  return {
    top: all.slice(0, top),
    other: rest.length ? { locations: rest.length, visitors: restVisitors, share: total ? restVisitors / total : 0 } : null,
    total,
    all,
  };
}
