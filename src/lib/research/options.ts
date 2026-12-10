/**
 * The R&D Tracking Form's fixed choices and attachment rules. Shared by the
 * form (client), the server actions that check what it sends, and the
 * pages that display saved entries - so a label is only ever spelled once.
 */

export const CATEGORY_OPTIONS = ["Measurement Change", "Fabric & Trims Change", "Detail Change"] as const;
export const PLATFORM_OPTIONS = ["Meeting", "Chat / Call", "Internal Discussion"] as const;

export const SIGN_OFFS = [
  { key: "vendor", label: "Vendor/Supplier" },
  { key: "sample_maker", label: "Sample Maker" },
  { key: "designer", label: "Designer" },
  { key: "head_of_design", label: "Head of Design" },
  { key: "director", label: "Director" },
] as const;
export type SignOffKey = (typeof SIGN_OFFS)[number]["key"];

export type Priority = "normal" | "urgent";
export const PRIORITY_LABEL: Record<Priority, string> = { normal: "Normal", urgent: "Urgent" };

/** Storage bucket for attachments (migration 0055). */
export const RD_BUCKET = "rd-attachments";
export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // matches the bucket's file_size_limit

/** Allowed file types by extension. Phones and some desktops send an empty or generic type, so the extension decides. */
const TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const ALLOWED_TYPES = new Set(Object.values(TYPE_BY_EXTENSION));

/** For the file picker's `accept`. */
export const ATTACHMENT_ACCEPT = [
  "image/*",
  ...Object.keys(TYPE_BY_EXTENSION).map((ext) => `.${ext}`),
].join(",");

/** The content type to store a file as, or null if it isn't an allowed photo or document. */
export function attachmentContentType(name: string, type: string): string | null {
  if (ALLOWED_TYPES.has(type)) return type;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return TYPE_BY_EXTENSION[ext] ?? null;
}

export function isImageType(type: string): boolean {
  return type.startsWith("image/");
}

export interface Attachment {
  /** Object path inside RD_BUCKET. */
  path: string;
  name: string;
  type: string;
  size: number;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Today's date in Bali (WITA), as YYYY-MM-DD - the app's day boundary. */
export function baliDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(now);
}
