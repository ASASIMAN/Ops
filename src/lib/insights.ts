import { fetchWalkinRows } from "@/lib/marketing/walkins";
import { createAdminClient } from "@/lib/supabase/admin";

export interface Insight {
  text: string;
  href: string;
}

export interface InsightsResult {
  active: Insight[];
  good: Insight[];
  blocked: { rule: string; reason: string }[];
}

const currencyFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

const MONTH_LABEL = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Every rule from the brief's §6 that's actually computable with the data
 * on hand right now. Rules that aren't computable are returned in
 * `blocked` with the specific reason, rather than silently omitted -
 * the point of this module is to be honest about coverage, not to look
 * more complete than it is.
 */
export async function getInsights(): Promise<InsightsResult> {
  const admin = createAdminClient();
  const active: Insight[] = [];
  const good: Insight[] = [];
  const blocked: { rule: string; reason: string }[] = [];

  const [
    { data: factRows },
    { data: assumptionRows },
    { data: contentRows },
    { data: kolRows },
    { data: attributionRows },
  ] = await Promise.all([
    admin
      .from("facts_daily")
      .select("date, metric, value")
      .eq("source", "financials_sheet")
      .order("date", { ascending: false }),
    admin.from("assumptions").select("key, value"),
    admin.from("content_calendar").select("id, post_date, production_status, pillar"),
    admin.from("kols").select("id, name, social_handle, status, opportunity_cost_idr"),
    // Visitors sheet history + the live in-store form (form wins per month).
    fetchWalkinRows(admin).then((data) => ({ data })),
  ]);

  const assumptions = new Map((assumptionRows ?? []).map((a) => [a.key, a.value]));

  // 1. Budget pacing (latest month with spend data).
  const monthMetrics = new Map<string, Record<string, number>>();
  for (const row of factRows ?? []) {
    if (!monthMetrics.has(row.date)) monthMetrics.set(row.date, {});
    monthMetrics.get(row.date)![row.metric] = Number(row.value);
  }
  const latestMonthDate = [...monthMetrics.keys()].sort().pop();
  if (latestMonthDate) {
    const m = monthMetrics.get(latestMonthDate)!;
    const spend = m.total_spend_idr;
    const budget = m.total_budget_idr ?? assumptions.get("monthly_marketing_budget_idr");
    const monthDate = new Date(latestMonthDate + "T00:00:00Z");
    const now = new Date();
    const isCurrentMonth =
      monthDate.getUTCFullYear() === now.getUTCFullYear() &&
      monthDate.getUTCMonth() === now.getUTCMonth();
    if (spend && budget && isCurrentMonth) {
      const daysInMonth = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
      ).getUTCDate();
      const projected = (spend / now.getUTCDate()) * daysInMonth;
      const percent = Math.round((projected / budget) * 100);
      if (percent > 110) {
        active.push({
          text: `${MONTH_LABEL.format(monthDate)} is pacing at ${percent}% of budget - projected to land at ${currencyFormatter.format(projected)} against a ${currencyFormatter.format(budget)} budget.`,
          href: "/marketing/financials",
        });
      } else if (percent < 70) {
        active.push({
          text: `${MONTH_LABEL.format(monthDate)} is pacing at only ${percent}% of budget - room to spend more before month end.`,
          href: "/marketing/financials",
        });
      } else {
        good.push({
          text: `${MONTH_LABEL.format(monthDate)} is pacing at ${percent}% of budget - on track.`,
          href: "/marketing/financials",
        });
      }
    }
  } else {
    blocked.push({ rule: "Budget pacing", reason: "No monthly spend data entered yet." });
  }

  // Per-ad CPA/ranking alerts used to live here as a growing list of
  // individual "Needs attention" bullets - moved to the Creative Brief's
  // collapsed Account Health disclosure instead (/marketing/creative-brief),
  // since a running feed of Meta ad warnings isn't useful to anyone but
  // whoever's buying media, and it drowned out the signals that are.
  blocked.push({
    rule: "Meta ad account health (CPA outliers, below-average rankings, creative fatigue)",
    reason: "Moved to the Creative Brief's Account health disclosure (/marketing/creative-brief) so it's not a running alert feed here.",
  });

  // 6. Plan adherence.
  const contentTotal = contentRows?.length ?? 0;
  if (contentTotal > 0) {
    const published = (contentRows ?? []).filter(
      (c) => c.production_status === "Published",
    ).length;
    active.push({
      text: `${published} of ${contentTotal} planned posts are marked Published.`,
      href: "/marketing/creative",
    });
  } else {
    blocked.push({
      rule: "Plan adherence (planned vs published posts)",
      reason: "No posts have been entered into the Creative Planner yet - the source content plan is still blocked on Drive access.",
    });
  }

  // New creative alert: is anything actually queued up to publish next, or
  // has the pipeline run dry? "Published" posts don't count - this checks
  // for work in progress or scheduled ahead of it.
  const pipelineStatuses = [
    "Concept",
    "Shoot scheduled",
    "Shot",
    "In edit",
    "Awaiting delivery",
    "Approved",
    "Scheduled",
  ];
  const inPipeline = (contentRows ?? []).filter((c) =>
    pipelineStatuses.includes(c.production_status),
  );
  if (contentTotal > 0) {
    if (inPipeline.length === 0) {
      active.push({
        text: "Nothing is currently in the creative pipeline (Concept through Scheduled) - every planner entry is already Published. New creative is needed.",
        href: "/marketing/creative",
      });
    } else {
      const upcoming = inPipeline.filter(
        (c) => c.post_date && c.post_date >= new Date().toISOString().slice(0, 10),
      );
      if (upcoming.length === 0) {
        active.push({
          text: `${inPipeline.length} post${inPipeline.length === 1 ? "" : "s"} in the pipeline, but none has a scheduled date on or after today.`,
          href: "/marketing/creative",
        });
      } else {
        good.push({
          text: `${upcoming.length} post${upcoming.length === 1 ? "" : "s"} in the pipeline with a scheduled date coming up.`,
          href: "/marketing/creative",
        });
      }
    }
  }

  // 7. KOL missed bookings (the "confirmed-but-never-delivered" flag -
  // "Missed" is the closest status to that in the real data).
  const missed = (kolRows ?? []).filter((k) => k.status === "Missed");
  if (missed.length > 0) {
    active.push({
      text: `${missed.length} KOL booking${missed.length === 1 ? "" : "s"} marked Missed: ${missed
        .slice(0, 3)
        .map((k) => k.name || k.social_handle || "unnamed")
        .join(", ")}${missed.length > 3 ? ", ..." : ""}.`,
      href: "/marketing/kols",
    });
  }
  const done = (kolRows ?? []).filter((k) => k.status === "Done");
  if (done.length > 0) {
    good.push({
      text: `${done.length} KOL collaboration${done.length === 1 ? "" : "s"} completed (Done).`,
      href: "/marketing/kols",
    });
  }
  blocked.push({
    rule: "KOL ROI (opportunity cost vs content reach/engagement)",
    reason: "KOL records aren't linked to specific organic posts, so opportunity cost can't be compared against the reach/engagement that content delivered.",
  });

  // Real walk-in attribution mix, latest month with data.
  const attributionByMonth = new Map<string, Record<string, number>>();
  for (const row of attributionRows ?? []) {
    if (!attributionByMonth.has(row.date)) attributionByMonth.set(row.date, {});
    attributionByMonth.get(row.date)![row.metric] = Number(row.value);
  }
  const latestAttributionDate = [...attributionByMonth.keys()].sort().pop();
  if (latestAttributionDate) {
    const m = attributionByMonth.get(latestAttributionDate)!;
    const channelLabels: Record<string, string> = {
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
    const channels = Object.entries(channelLabels)
      .map(([metric, label]) => ({ label, count: m[metric] }))
      .filter((c) => c.count !== undefined)
      .sort((a, b) => b.count - a.count);
    // The in-store form fills months as they go, so the latest month can have
    // only a few answers - and a "top source" of 0 visits says nothing.
    if (channels.length > 0 && channels[0].count > 0) {
      const top = channels[0];
      const total = m.walkin_total_count;
      const pct = total ? Math.round((top.count / total) * 100) : undefined;
      good.push({
        text: `${MONTH_LABEL.format(new Date(latestAttributionDate + "T00:00:00Z"))}: "${top.label}" is the top stated walk-in source (${top.count}${pct !== undefined ? `, ${pct}% of ${total}` : ""}).`,
        href: "/marketing/financials",
      });
    }
    blocked.push({
      rule: "Attribution reconciliation (stated walk-in source vs actual Maps/Meta data)",
      reason: "Real monthly counts of what customers say brought them in are now tracked (see above), but there's still no per-channel Meta/GBP number to check that against - only a single business-wide GBP figure exists, not per-store direction requests or per-channel click data to compare it to.",
    });
  } else {
    blocked.push({
      rule: "Attribution reconciliation (stated walk-in source vs actual Maps/Meta data)",
      reason: "No monthly walk-in attribution counts have been entered, and Google Business Profile data available so far is a single business-wide number, not per-store direction requests.",
    });
  }

  blocked.push({
    rule: "Store performance ranking (revenue normalized by Maps impressions)",
    reason: "Store revenue is available via the Odoo sync, but Maps impressions per store isn't - only one business-wide GBP figure exists so far.",
  });

  return { active, good, blocked };
}
