/**
 * Reading the in-store "How did you find us?" form's responses sheet:
 * columns are found by their question text (so reordering the form
 * doesn't break anything), and each answer to "How did they discover
 * ASASI?" is counted towards one of the walk-in channels the Visitors sheet
 * always used. Pure functions - the sync is in survey-sync.ts.
 */

export const WALKIN_METRICS = {
  instagram: "walkin_instagram_count",
  tiktok: "walkin_tiktok_count",
  google_maps: "walkin_google_maps_count",
  walking_by: "walkin_walking_by_count",
  friend_referral: "walkin_friend_referral_count",
  chatgpt: "walkin_chatgpt_count",
  wa_business: "walkin_wa_business_count",
  member: "walkin_member_count",
  other: "walkin_other_count",
} as const;
export type Channel = keyof typeof WALKIN_METRICS;

/**
 * Which channel an answer counts towards. Staff type some answers by hand
 * ("member", "regular cust"), so this matches on words, in this order:
 * a recommendation from an existing customer is a referral, not a member.
 */
export function channelFor(answer: string): Channel {
  const a = answer.toLowerCase();
  if (/insta/.test(a)) return "instagram";
  if (/tik ?tok/.test(a)) return "tiktok";
  if (/chat ?gpt|\bai\b|perplexity|gemini/.test(a)) return "chatgpt";
  if (/google|maps?\b/.test(a)) return "google_maps";
  if (/walk|passing|passed by|window/.test(a)) return "walking_by";
  if (/friend|word of mouth|recommend|referr/.test(a)) return "friend_referral";
  if (/whats ?app|\bwa\b/.test(a)) return "wa_business";
  if (/member|regular|returning|existing|repeat|loyal/.test(a)) return "member";
  return "other";
}

export interface SurveyResponse {
  sheetRow: number;
  /** Submission time as the sheet shows it (its local time), YYYY-MM-DDTHH:MM:SS. */
  submittedLocal: string | null;
  /** YYYY-MM-DD: the form's own date, else the day it was submitted. */
  visitDate: string;
  store: string | null;
  country: string | null;
  based: string | null;
  firstPurchase: string | null;
  discovery: string;
  channel: Channel;
  reasonIn: string | null;
  purchased: string | null;
  mainReason: string | null;
  membership: string | null;
  wantsUpdates: string | null;
  staffNotes: string | null;
}

const COLUMNS: { key: keyof SurveyResponse | "timestamp" | "date"; pattern: RegExp }[] = [
  { key: "timestamp", pattern: /^timestamp$/i },
  { key: "date", pattern: /^(visit )?date$/i },
  { key: "store", pattern: /store/i },
  { key: "country", pattern: /country/i },
  { key: "based", pattern: /based/i },
  { key: "firstPurchase", pattern: /first purchase/i },
  { key: "discovery", pattern: /discover|find us|hear about/i },
  { key: "reasonIn", pattern: /brings? them/i },
  { key: "purchased", pattern: /what did they (purchase|buy)/i },
  { key: "mainReason", pattern: /main reason/i },
  { key: "membership", pattern: /membership/i },
  { key: "wantsUpdates", pattern: /promotion|product updates/i },
  { key: "staffNotes", pattern: /notes/i },
];

/** Google Sheets serial date (days since 30 Dec 1899) or "M/D/YYYY[ H:MM:SS]" text -> Date (UTC fields = the sheet's local time). */
function toDate(cell: unknown): Date | null {
  if (typeof cell === "number" && Number.isFinite(cell) && cell > 0) {
    return new Date(Math.round((cell - 25569) * 86400000));
  }
  if (typeof cell === "string") {
    const m = cell.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (m) return new Date(Date.UTC(+m[3], +m[1] - 1, +m[2], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)));
    const iso = cell.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
  }
  return null;
}

const text = (cell: unknown): string | null => {
  if (cell === undefined || cell === null) return null;
  const t = String(cell).trim();
  return t ? t : null;
};

export interface ParsedSurvey {
  responses: SurveyResponse[];
  /** Rows with no answer to the "how did they discover" question (test or half-filled submissions). */
  skipped: number;
}

/** The sheet's grid (first row = the form's questions) -> responses. */
export function parseSurvey(values: unknown[][]): ParsedSurvey {
  const header = (values[0] ?? []).map((h) => String(h ?? "").trim());
  const index = new Map<string, number>();
  for (const col of COLUMNS) {
    const i = header.findIndex((h, n) => col.pattern.test(h) && ![...index.values()].includes(n));
    if (i >= 0) index.set(col.key, i);
  }
  if (!index.has("discovery")) {
    throw new Error(`The responses sheet has no "How did they discover ASASI?" column (found: ${header.join(", ") || "no header row"}).`);
  }
  if (!index.has("timestamp") && !index.has("date")) throw new Error("The responses sheet has neither a Timestamp nor a Date column.");

  const cell = (row: unknown[], key: string) => (index.has(key) ? row[index.get(key)!] : undefined);
  const responses: SurveyResponse[] = [];
  let skipped = 0;
  values.slice(1).forEach((row, i) => {
    const discovery = text(cell(row, "discovery"));
    const submitted = toDate(cell(row, "timestamp"));
    const visit = toDate(cell(row, "date")) ?? submitted;
    if (!discovery || !visit) {
      if (row.some((c) => text(c))) skipped++;
      return;
    }
    responses.push({
      sheetRow: i + 2,
      submittedLocal: submitted ? submitted.toISOString().slice(0, 19) : null,
      visitDate: visit.toISOString().slice(0, 10),
      store: text(cell(row, "store")),
      country: text(cell(row, "country")),
      based: text(cell(row, "based")),
      firstPurchase: text(cell(row, "firstPurchase")),
      discovery,
      channel: channelFor(discovery),
      reasonIn: text(cell(row, "reasonIn")),
      purchased: text(cell(row, "purchased")),
      mainReason: text(cell(row, "mainReason")),
      membership: text(cell(row, "membership")),
      wantsUpdates: text(cell(row, "wantsUpdates")),
      staffNotes: text(cell(row, "staffNotes")),
    });
  });
  return { responses, skipped };
}

/**
 * Monthly counts in the Visitors sheet's metrics: the total, plus each
 * channel the form has ever been answered with (0 in months nobody picked
 * it, so "tracked, none" isn't confused with "not tracked").
 */
export function monthlyCounts(responses: SurveyResponse[]): Map<string, Record<string, number>> {
  // Every source the Visitors tab has is counted in every month, so a source
  // nobody gave is 0 (as the sheet shows it), not missing. "Other" only
  // appears once someone gives an answer outside those sources.
  const channels = new Set<Channel>([
    ...(Object.keys(WALKIN_METRICS) as Channel[]).filter((c) => c !== "other"),
    ...responses.map((r) => r.channel),
  ]);
  const out = new Map<string, Record<string, number>>();
  for (const r of responses) {
    const month = `${r.visitDate.slice(0, 7)}-01`;
    let m = out.get(month);
    if (!m) {
      m = { walkin_total_count: 0 };
      for (const c of channels) m[WALKIN_METRICS[c]] = 0;
      out.set(month, m);
    }
    m.walkin_total_count++;
    m[WALKIN_METRICS[r.channel]]++;
  }
  return out;
}
