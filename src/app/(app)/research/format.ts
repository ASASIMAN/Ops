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
