import { SIGN_OFFS } from "@/lib/research/options";

/** Display helpers shared by the R&D list and entry pages. */

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const DAY_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Makassar",
});

/** A date-only value (YYYY-MM-DD) as "9 Dec 2026". */
export function formatDay(iso: string | null): string {
  return iso ? DAY.format(new Date(`${iso}T00:00:00Z`)) : "-";
}

/** A timestamp in Bali time. */
export function formatDayTime(iso: string): string {
  return DAY_TIME.format(new Date(iso));
}

/** Ticked options plus the "+ Other" text, as one list. */
export function withOther(values: string[], other: string | null): string[] {
  return other ? [...values, other] : values;
}

export function signOffLabels(keys: string[]): string[] {
  return SIGN_OFFS.filter((s) => keys.includes(s.key)).map((s) => s.label);
}

/**
 * A short, one-paragraph brief of an entry for the list: the ASASI notes
 * when there are any, otherwise the vendor/supplier notes (marked
 * "Vendor:" so they aren't read as ASASI's), with line breaks collapsed.
 * The list clamps it to two lines; the full text stays on the entry page.
 */
export function entryBrief(e: { asasiNotes: string | null; vendorNotes: string | null }, max = 220): string | null {
  const flat = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
  const asasi = flat(e.asasiNotes);
  const vendor = flat(e.vendorNotes);
  const text = asasi || (vendor && `Vendor: ${vendor}`);
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
