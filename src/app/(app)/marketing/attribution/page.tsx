import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { refreshSurveyIfStale, surveySyncStatus } from "@/lib/marketing/survey-sync";
import { fetchWalkinRows } from "@/lib/marketing/walkins";
import { createAdminClient } from "@/lib/supabase/admin";
import { nationalitySplit, sourceShare } from "@/lib/marketing/source-share";
import { BarList } from "@/components/ui/charts";
import { syncSurveyAction } from "./actions";

export const dynamic = "force-dynamic";

const MONTH_LABEL = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const CHANNEL_LABELS: Record<string, string> = {
  walkin_member_count: "Members",
  walkin_instagram_count: "Instagram",
  walkin_tiktok_count: "TikTok",
  walkin_google_maps_count: "Google Maps",
  walkin_walking_by_count: "Walking by",
  walkin_friend_referral_count: "Friend referral",
  walkin_chatgpt_count: "ChatGPT",
  walkin_wa_business_count: "WA Business",
  walkin_other_count: "Other",
};
const CHANNEL_ORDER = Object.keys(CHANNEL_LABELS);
const SYNCED_AT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Makassar",
});

// Validated categorical palette (dataviz skill), fixed slot order - light/dark.
const CHANNEL_COLORS: Record<string, { light: string; dark: string }> = {
  walkin_member_count: { light: "#2a78d6", dark: "#3987e5" },
  walkin_instagram_count: { light: "#eb6834", dark: "#d95926" },
  walkin_tiktok_count: { light: "#1baf7a", dark: "#199e70" },
  walkin_google_maps_count: { light: "#eda100", dark: "#c98500" },
  walkin_walking_by_count: { light: "#e87ba4", dark: "#d55181" },
  walkin_friend_referral_count: { light: "#008300", dark: "#008300" },
  walkin_chatgpt_count: { light: "#4a3aa7", dark: "#9085e9" },
  walkin_wa_business_count: { light: "#e34948", dark: "#e66767" },
  // Not a ninth hue: anything the form's answers don't fit folds into a neutral grey.
  walkin_other_count: { light: "#8a8a8a", dark: "#9a9a9a" },
};

interface MonthData {
  date: string;
  metrics: Record<string, number>;
}

const CHART_WIDTH = 720;
const CHART_HEIGHT = 300;
const PAD_LEFT = 44;
const PAD_RIGHT = 12;
const PAD_TOP = 12;
const PAD_BOTTOM = 28;

function buildLineChart(months: MonthData[]) {
  const plotW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;
  const maxTotal = Math.max(...months.map((m) => m.metrics.walkin_total_count ?? 0), 1);
  // round up to a clean step for gridlines
  const step = Math.ceil(maxTotal / 4 / 50) * 50 || 50;
  const yMax = step * 4;

  const x = (i: number) => PAD_LEFT + (months.length > 1 ? (i / (months.length - 1)) * plotW : 0);
  const y = (v: number) => PAD_TOP + plotH - (v / yMax) * plotH;

  const totalArea = (() => {
    const points = months.map((m, i) => `${x(i)},${y(m.metrics.walkin_total_count ?? 0)}`);
    return `M ${PAD_LEFT},${y(0)} L ${points.join(" L ")} L ${x(months.length - 1)},${y(0)} Z`;
  })();

  const channelPaths = CHANNEL_ORDER.map((metric) => {
    // break the line at gaps rather than interpolating through missing months
    const segments: string[] = [];
    let current: string[] = [];
    months.forEach((m, i) => {
      const v = m.metrics[metric];
      if (v === undefined) {
        if (current.length) segments.push(`M ${current.join(" L ")}`);
        current = [];
      } else {
        current.push(`${x(i)},${y(v)}`);
      }
    });
    if (current.length) segments.push(`M ${current.join(" L ")}`);
    return { metric, d: segments.join(" ") };
  });

  const xLabels = months
    .map((m, i) => ({ i, label: MONTH_LABEL.format(new Date(m.date + "T00:00:00Z")) }))
    .filter((_, i) => i === 0 || i === months.length - 1 || i % 3 === 0);

  const yTicks = [0, step, step * 2, step * 3, step * 4];

  return { plotW, plotH, x, y, yMax, totalArea, channelPaths, xLabels, yTicks };
}

export default async function AttributionPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; synced?: string; skipped?: string; syncError?: string }>;
}) {
  const { month: monthParam, synced, skipped, syncError } = await searchParams;
  const admin = createAdminClient();

  // Pull in responses entered since the last sync (at most every 10 minutes).
  await refreshSurveyIfStale();

  const [rows, { data: geoRows }, sync] = await Promise.all([
    fetchWalkinRows(admin),
    admin
      .from("visitor_geography")
      .select("location, approx_visitors, pct_share")
      .order("approx_visitors", { ascending: false }),
    surveySyncStatus(),
  ]);
  const formMonths = new Set(rows.filter((r) => r.source === "form").map((r) => r.date));
  const firstFormMonth = [...formMonths].sort()[0];

  const byMonth = new Map<string, MonthData>();
  for (const row of rows) {
    if (!byMonth.has(row.date)) byMonth.set(row.date, { date: row.date, metrics: {} });
    byMonth.get(row.date)!.metrics[row.metric] = Number(row.value);
  }
  const months = Array.from(byMonth.values()).sort((a, b) => a.date.localeCompare(b.date));
  const selected = months.find((m) => m.date === monthParam) ?? months[months.length - 1];
  const selectedIndex = months.findIndex((m) => m.date === selected?.date);
  const previous = selectedIndex > 0 ? months[selectedIndex - 1] : undefined;
  // The form surveys buyers and the Visitors sheet counted everyone asked, so
  // their totals aren't on the same scale - no month-on-month change across the switch.
  const crossesSources = Boolean(previous && formMonths.has(previous.date) !== formMonths.has(selected?.date ?? ""));
  // The form fills the current month as it goes - a part-month vs a full one would read as a collapse.
  const now = new Date();
  const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const inProgress = selected?.date === thisMonth;
  const prior = crossesSources || inProgress ? undefined : previous;

  const channels = selected
    ? CHANNEL_ORDER.map((metric) => ({
        metric,
        label: CHANNEL_LABELS[metric],
        count: selected.metrics[metric],
      })).filter((c) => c.count !== undefined)
    : [];
  const maxCount = Math.max(...channels.map((c) => c.count), 1);
  const total = selected?.metrics.walkin_total_count;

  const chart = months.length > 1 ? buildLineChart(months) : null;

  // Where customers found us, all time - the master sheet's Source tab
  // method (cumulative over complete months; average over months with data).
  const share = sourceShare(months, { before: thisMonth });
  const shareSpan =
    share.from && share.to
      ? `${MONTH_LABEL.format(new Date(share.from + "T00:00:00Z"))} – ${MONTH_LABEL.format(new Date(share.to + "T00:00:00Z"))}`
      : null;
  const nationality = nationalitySplit(geoRows ?? [], 12);
  const fmtN = (v: number) => v.toLocaleString("en-US");
  const fmtPct = (v: number, digits: number) => `${(v * 100).toFixed(digits)}%`;

  const colorVarStyle = Object.fromEntries(
    Object.entries(CHANNEL_COLORS).map(([metric, c]) => [`--wc-${metric}`, c.light]),
  ) as React.CSSProperties;
  const colorVarDarkClasses = Object.entries(CHANNEL_COLORS)
    .map(([metric, c]) => `dark:[--wc-${metric}:${c.dark}]`)
    .join(" ");

  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Attribution &amp; Visitors</h1>
        <Link href="/marketing" className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-50">
          ← Marketing
        </Link>
      </div>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        What customers say brought them in, self-reported in store. Real monthly counts, not
        derived from Meta or Google Maps data - there&apos;s no per-channel platform number yet
        to check this against (see the Insights page).
      </p>

      <div className="mt-4 rounded border border-zinc-200 px-4 py-3 text-sm dark:border-zinc-800">
        {sync.configured ? (
          <p>
            {firstFormMonth ? (
              <>
                From {MONTH_LABEL.format(new Date(firstFormMonth + "T00:00:00Z"))}: live from the in-store &ldquo;How did you find
                us?&rdquo; form
              </>
            ) : (
              <>The in-store &ldquo;How did you find us?&rdquo; form is connected (no answered responses yet)</>
            )}
            {sync.lastSuccess && <> - synced {SYNCED_AT.format(new Date(sync.lastSuccess))} (Bali)</>}. Earlier months: the
            Visitors sheet tally.
          </p>
        ) : (
          <p>
            Months from the Visitors sheet tally. The in-store &ldquo;How did you find us?&rdquo; form isn&apos;t connected yet - set
            GOOGLE_SHEETS_REFRESH_TOKEN (see README, &ldquo;In-store survey&rdquo;).
          </p>
        )}
        {synced && (
          <p className="mt-1 text-emerald-700 dark:text-emerald-400">
            Synced {synced} responses{Number(skipped) > 0 ? ` (${skipped} unanswered rows skipped)` : ""}.
          </p>
        )}
        {(syncError || sync.lastError) && (
          <p className="mt-1 text-red-700 dark:text-red-400">Last sync failed: {syncError ?? sync.lastError?.message}</p>
        )}
        {sync.configured && (
          <form action={syncSurveyAction} className="mt-2">
            <SubmitButton className="as-btn as-btn-quiet as-btn-sm" pendingLabel="Syncing…">
              Sync form now
            </SubmitButton>
          </form>
        )}
      </div>

      {months.length === 0 ? (
        <p className="mt-8 text-sm text-zinc-600 dark:text-zinc-400">No attribution data yet.</p>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap gap-2">
            {months
              .slice()
              .reverse()
              .map((m) => (
                <Link
                  key={m.date}
                  href={`/marketing/attribution?month=${m.date}`}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    m.date === selected.date
                      ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-50 dark:bg-zinc-50 dark:text-zinc-900"
                      : "border-zinc-300 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-400"
                  }`}
                >
                  {MONTH_LABEL.format(new Date(m.date + "T00:00:00Z"))}
                </Link>
              ))}
          </div>

          {chart && (
            <div className={`mt-8 ${colorVarDarkClasses}`} style={colorVarStyle}>
              <h2 className="text-lg font-medium">Monthly trend by channel</h2>
              <svg
                viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                className="mt-2 w-full h-auto"
                role="img"
                aria-label="Walk-in attribution by channel, monthly"
              >
                {chart.yTicks.map((t) => (
                  <g key={t}>
                    <line
                      x1={PAD_LEFT}
                      x2={CHART_WIDTH - PAD_RIGHT}
                      y1={chart.y(t)}
                      y2={chart.y(t)}
                      stroke="currentColor"
                      className="text-zinc-200 dark:text-zinc-800"
                      strokeWidth={1}
                    />
                    <text
                      x={PAD_LEFT - 6}
                      y={chart.y(t) + 3}
                      textAnchor="end"
                      className="fill-zinc-400 text-[9px]"
                    >
                      {t}
                    </text>
                  </g>
                ))}
                <path d={chart.totalArea} fill="currentColor" className="text-zinc-400" opacity={0.12} />
                {chart.channelPaths.map((p) => (
                  <path
                    key={p.metric}
                    d={p.d}
                    fill="none"
                    stroke={`var(--wc-${p.metric})`}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ))}
                {chart.xLabels.map(({ i, label }) => (
                  <text
                    key={i}
                    x={chart.x(i)}
                    y={CHART_HEIGHT - PAD_BOTTOM + 16}
                    textAnchor="middle"
                    className="fill-zinc-400 text-[9px]"
                  >
                    {label}
                  </text>
                ))}
              </svg>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {CHANNEL_ORDER.map((metric) => (
                  <span key={metric} className="flex items-center gap-1.5 text-xs text-zinc-500">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: `var(--wc-${metric})` }}
                    />
                    {CHANNEL_LABELS[metric]}
                  </span>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-zinc-400">
                Shaded area is the monthly total. Lines break where a channel wasn&apos;t tracked
                that month, rather than joining across the gap.
              </p>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-zinc-500 hover:underline">
                  Table view
                </summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead>
                      <tr className="text-zinc-500">
                        <th className="px-2 py-1">Month</th>
                        {CHANNEL_ORDER.map((metric) => (
                          <th key={metric} className="px-2 py-1 text-right">
                            {CHANNEL_LABELS[metric]}
                          </th>
                        ))}
                        <th className="px-2 py-1 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {months.map((m) => (
                        <tr key={m.date} className="border-t border-zinc-100 dark:border-zinc-800">
                          <td className="px-2 py-1">
                            {MONTH_LABEL.format(new Date(m.date + "T00:00:00Z"))}
                          </td>
                          {CHANNEL_ORDER.map((metric) => (
                            <td key={metric} className="px-2 py-1 text-right">
                              {m.metrics[metric] ?? "-"}
                            </td>
                          ))}
                          <td className="px-2 py-1 text-right">{m.metrics.walkin_total_count ?? "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          )}

          {share.total > 0 && (
            <div className="mt-8">
              <h2 className="text-lg font-medium">Source share</h2>
              <p className="mt-1 text-xs text-zinc-500">
                {shareSpan} · {share.months} complete months · {fmtN(share.total)} visits. Worked out the same way as the
                master sheet&apos;s Source tab: each source&apos;s total over the whole period, and its average over the
                months it was asked.
              </p>
              <div className="mt-3 rounded border border-zinc-200 dark:border-zinc-800">
                <BarList
                  rows={[...share.rows]
                    .sort((a, b) => b.cumulative - a.cumulative)
                    .map((r) => ({
                      key: r.metric,
                      label: r.label,
                      value: r.cumulative,
                      valueText: fmtPct(r.share, 2),
                      aside: `${fmtN(r.cumulative)} visits`,
                    }))}
                />
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="text-left text-xs text-zinc-500">
                      <th className="px-3 py-2 font-normal">Source</th>
                      <th className="px-3 py-2 text-right font-normal">Cumulative</th>
                      <th className="px-3 py-2 text-right font-normal">% share</th>
                      <th className="px-3 py-2 text-right font-normal">Avg visits / month</th>
                      <th className="px-3 py-2 text-right font-normal">Months with data</th>
                    </tr>
                  </thead>
                  <tbody>
                    {share.rows.map((r) => (
                      <tr key={r.metric} className="border-t border-zinc-100 dark:border-zinc-800">
                        <td className="px-3 py-2">{r.label}</td>
                        <td className="px-3 py-2 text-right">{fmtN(r.cumulative)}</td>
                        <td className="px-3 py-2 text-right">{fmtPct(r.share, 2)}</td>
                        <td className="px-3 py-2 text-right">{r.avgPerMonth === null ? "No data" : r.avgPerMonth.toFixed(1)}</td>
                        <td className="px-3 py-2 text-right">{r.monthsWithData}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-zinc-300 font-medium dark:border-zinc-700">
                      <td className="px-3 py-2">Total</td>
                      <td className="px-3 py-2 text-right">{fmtN(share.total)}</td>
                      <td colSpan={3} />
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="mt-8">
            <h2 className="text-lg font-medium">
              {MONTH_LABEL.format(new Date(selected.date + "T00:00:00Z"))}
              {total !== undefined && (
                <span className="ml-2 text-sm font-normal text-zinc-500">
                  {total} total · {formMonths.has(selected.date) ? "in-store form" : "Visitors sheet"}
                </span>
              )}
            </h2>
            <div className="mt-3 space-y-2">
              {channels.map((c) => {
                const priorCount = prior?.metrics[c.metric];
                const delta =
                  priorCount !== undefined && priorCount !== 0
                    ? Math.round(((c.count - priorCount) / priorCount) * 100)
                    : null;
                return (
                  <div key={c.metric} className="text-xs">
                    <div className="flex justify-between text-zinc-500">
                      <span>{c.label}</span>
                      <span>
                        {c.count}
                        {delta !== null && (
                          <span className="ml-1">
                            ({delta > 0 ? "+" : ""}
                            {delta}% MoM)
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="mt-0.5 h-3 bg-zinc-100 dark:bg-zinc-900">
                      <div
                        className="h-3 bg-zinc-700 dark:bg-zinc-400"
                        style={{ width: `${(c.count / maxCount) * 100}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            {inProgress && !crossesSources && (
              <p className="mt-3 text-xs text-zinc-500">
                This month is still in progress - it&apos;s compared with last month once it&apos;s over.
              </p>
            )}
            {crossesSources && (
              <p className="mt-3 text-xs text-zinc-500">
                No change vs last month shown: last month came from the Visitors sheet tally and this one from the in-store
                form, which aren&apos;t counted the same way.
              </p>
            )}
            {CHANNEL_ORDER.some((metric) => selected.metrics[metric] === undefined) && (
              <p className="mt-3 text-xs text-zinc-500">
                Some channels (ChatGPT, WA Business) weren&apos;t tracked as categories before
                April &apos;26 - not shown for earlier months rather than shown as zero.
              </p>
            )}
          </div>
        </>
      )}

      {nationality.total > 0 && (
        <div className="mt-10">
          <h2 className="text-lg font-medium">Nationality</h2>
          <p className="mt-1 text-xs text-zinc-500">
            All time, from the master sheet&apos;s Source tab · {nationality.all.length} countries ·{" "}
            {fmtN(nationality.total)} visitors. &ldquo;Live in Bali&rdquo; is the count from before the in-store form asked
            nationality and where customers are based as two questions; since November 2026 residents are counted under
            their nationality, so it no longer grows.
          </p>
          <div className="mt-3 rounded border border-zinc-200 dark:border-zinc-800">
            <BarList
              rows={[
                ...nationality.top.map((r) => ({
                  key: r.location,
                  label: r.location,
                  value: r.visitors,
                  valueText: fmtPct(r.share, 1),
                  aside: fmtN(r.visitors),
                })),
                ...(nationality.other
                  ? [
                      {
                        key: "other",
                        label: `Other (${nationality.other.locations} more countries)`,
                        value: nationality.other.visitors,
                        valueText: fmtPct(nationality.other.share, 1),
                        aside: fmtN(nationality.other.visitors),
                      },
                    ]
                  : []),
              ]}
            />
          </div>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-zinc-600 dark:text-zinc-400">
              All {nationality.all.length} countries
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr className="text-xs text-zinc-500">
                    <th className="px-3 py-2 font-normal">Nationality / location</th>
                    <th className="px-3 py-2 text-right font-normal">Approx. visitors</th>
                    <th className="px-3 py-2 text-right font-normal">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {nationality.all.map((g) => (
                    <tr key={g.location} className="border-t border-zinc-100 dark:border-zinc-800">
                      <td className="px-3 py-2">{g.location}</td>
                      <td className="px-3 py-2 text-right">{fmtN(g.visitors)}</td>
                      <td className="px-3 py-2 text-right">{fmtPct(g.share, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
