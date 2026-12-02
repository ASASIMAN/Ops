/**
 * The master sheet's KOL tab -> the app's KOL CRM. Pure functions (the
 * reads and writes are in kol-sync.ts).
 *
 * The sheet is the source of truth for every KOL it lists: its fields
 * overwrite the app's copies (SHEET_FIELDS). Fields only the app keeps
 * (follower count, engagement, person in charge, deal terms, numeric
 * opportunity cost, performance notes...) are never touched. The app never
 * writes to the sheet.
 *
 * Columns are found by their header, not their position - the tab's
 * layout has changed twice. A row is matched to an app record by, in order:
 * the sheet's NO. once linked (kols.sheet_no); the Instagram link and the
 * month; the Instagram link alone when only one unlinked record has it.
 * Otherwise it's added.
 */

export interface KolSheetRow {
  no: number;
  name: string | null;
  instagram: string | null;
  tiktok: string | null;
  gender: string | null;
  category: string | null;
  status: string | null;
  month: string | null;
  /** YYYY-MM-01 */
  scheduledMonth: string | null;
  /** YYYY-MM-DD */
  date: string | null;
  notes: string | null;
  productGiven: string | null;
  opportunityCost: string | null;
  deliverables: string | null;
}

export interface AppKol {
  id: number;
  name: string | null;
  social_handle: string | null;
  month_label: string | null;
  sheet_no: number | null;
}

/** The app columns the sheet owns, from a sheet row. */
export function sheetFields(r: KolSheetRow) {
  return {
    sheet_no: r.no,
    name: r.name,
    social_handle: r.instagram,
    tiktok: r.tiktok,
    gender: r.gender,
    // kols.category and .status are required; the sheet leaves neither blank in practice.
    category: r.category ?? "KOL",
    status: r.status ?? "Not confirmed",
    month_label: r.month ?? "",
    scheduled_month: r.scheduledMonth,
    booking_date: r.date,
    notes: r.notes,
    product_given: r.productGiven,
    opportunity_cost_raw: r.opportunityCost,
    deliverables: r.deliverables,
  };
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const COLUMNS: Record<keyof Omit<KolSheetRow, "scheduledMonth">, RegExp> = {
  no: /^no\.?$/i,
  month: /^month$/i,
  date: /^date$/i,
  name: /^name$/i,
  instagram: /instagram/i,
  tiktok: /tiktok/i,
  gender: /^gender$/i,
  category: /^category$/i,
  status: /^status$/i,
  notes: /^notes?$/i,
  productGiven: /product/i,
  opportunityCost: /opportunity/i,
  deliverables: /deliverable/i,
};

/** Blank, "-", "—" and "N/A"-style placeholders become null. */
function text(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).replace(/\s+/g, " ").trim();
  return s === "" || s === "-" || s === "—" ? null : s;
}

/** A date cell: a serial number (a real date) or dd/mm/yyyy text. */
function toIsoDate(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) {
    return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  const m = typeof v === "string" ? v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) : null;
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

export interface ParsedKolTab {
  rows: KolSheetRow[];
  /** Non-empty rows without a NO., left out (they can't be linked reliably). */
  skipped: number;
  missingColumns: string[];
}

export function parseKolTab(values: unknown[][], today: Date = new Date()): ParsedKolTab {
  const headerIndex = values.findIndex((row) => row.some((c) => COLUMNS.no.test(String(c ?? "").trim())));
  if (headerIndex < 0) return { rows: [], skipped: 0, missingColumns: ["NO."] };
  const header = values[headerIndex].map((h) => String(h ?? "").trim());
  const index = {} as Record<keyof typeof COLUMNS, number>;
  const missingColumns: string[] = [];
  for (const [key, re] of Object.entries(COLUMNS) as [keyof typeof COLUMNS, RegExp][]) {
    const i = header.findIndex((h) => re.test(h));
    index[key] = i;
    if (i < 0) missingColumns.push(key);
  }
  const cell = (row: unknown[], key: keyof typeof COLUMNS) => (index[key] >= 0 ? row[index[key]] : undefined);

  const raw: KolSheetRow[] = [];
  let skipped = 0;
  for (const row of values.slice(headerIndex + 1)) {
    if (!row.some((c) => text(c))) continue;
    const no = Number(cell(row, "no"));
    if (!Number.isInteger(no) || no <= 0) {
      skipped++;
      continue;
    }
    const month = text(cell(row, "month"));
    const date = toIsoDate(cell(row, "date"));
    raw.push({
      no,
      name: text(cell(row, "name")),
      instagram: text(cell(row, "instagram")),
      tiktok: text(cell(row, "tiktok")),
      gender: text(cell(row, "gender")),
      category: text(cell(row, "category")),
      status: text(cell(row, "status")),
      month,
      scheduledMonth: date ? `${date.slice(0, 7)}-01` : null,
      date,
      notes: text(cell(row, "notes")),
      productGiven: text(cell(row, "productGiven")),
      opportunityCost: text(cell(row, "opportunityCost")),
      deliverables: text(cell(row, "deliverables")),
    });
  }
  // A row with a month but no date: the year other rows of that month are
  // dated in, else the latest dated year, else this year.
  const yearOfMonth = new Map<number, number>();
  let latestYear: number | null = null;
  for (const r of raw) {
    if (!r.date) continue;
    const y = Number(r.date.slice(0, 4));
    yearOfMonth.set(Number(r.date.slice(5, 7)), y);
    latestYear = Math.max(latestYear ?? y, y);
  }
  for (const r of raw) {
    if (r.scheduledMonth || !r.month) continue;
    const m = MONTHS.findIndex((name) => name.startsWith(r.month!.toLowerCase().slice(0, 3))) + 1;
    if (!m) continue;
    const y = yearOfMonth.get(m) ?? latestYear ?? today.getUTCFullYear();
    r.scheduledMonth = `${y}-${String(m).padStart(2, "0")}-01`;
  }
  return { rows: raw, skipped, missingColumns };
}

/** Instagram username from a link or handle, lower-case, for matching. */
export function instagramKey(v: string | null): string | null {
  if (!v) return null;
  const m = v.match(/instagram\.com\/([^/?#\s]+)/i) ?? v.trim().match(/^@?([a-z0-9._]+)$/i);
  return m ? m[1].toLowerCase().replace(/_+$/, "") : null;
}

export interface KolSyncPlan {
  updates: { id: number; row: KolSheetRow }[];
  inserts: KolSheetRow[];
  /** App records linked to a NO. the sheet no longer has: unlinked, kept. */
  unlink: number[];
}

export function planKolSync(sheet: KolSheetRow[], app: AppKol[]): KolSyncPlan {
  const taken = new Set<number>();
  const updates: KolSyncPlan["updates"] = [];
  const inserts: KolSheetRow[] = [];
  const byNo = new Map(app.filter((a) => a.sheet_no !== null).map((a) => [a.sheet_no!, a]));
  for (const row of sheet) {
    let match = byNo.get(row.no);
    if (!match) {
      const key = instagramKey(row.instagram);
      const free = app.filter((a) => a.sheet_no === null && !taken.has(a.id) && key && instagramKey(a.social_handle) === key);
      const sameMonth = free.filter((a) => (a.month_label ?? "").toLowerCase() === (row.month ?? "").toLowerCase());
      match = sameMonth.length === 1 ? sameMonth[0] : free.length === 1 ? free[0] : undefined;
    }
    if (match) {
      taken.add(match.id);
      updates.push({ id: match.id, row });
    } else {
      inserts.push(row);
    }
  }
  const nos = new Set(sheet.map((r) => r.no));
  const unlink = app.filter((a) => a.sheet_no !== null && !nos.has(a.sheet_no)).map((a) => a.id);
  return { updates, inserts, unlink };
}
