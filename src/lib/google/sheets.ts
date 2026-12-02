import { getGoogleAccessToken } from "./oauth";

/**
 * Google Sheets API (read-only): the first tab of a spreadsheet as a grid
 * of cells. Uses its own refresh token (GOOGLE_SHEETS_REFRESH_TOKEN,
 * authorised for the spreadsheets.readonly scope) with the same OAuth
 * client as GA4 and Search Console - see oauth.ts.
 *
 * Values come back unformatted and dates as serial numbers (days since
 * 30 Dec 1899), so the reading doesn't depend on the sheet's locale.
 */
const API = () => process.env.GOOGLE_API_BASE_URL || "https://sheets.googleapis.com";

export function sheetsConfigured(): boolean {
  return Boolean(process.env.GOOGLE_SHEETS_REFRESH_TOKEN && process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET);
}

async function get<T>(path: string, accessToken: string): Promise<T> {
  const res = await fetch(`${API()}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 403 || res.status === 404)
      throw new Error(
        `Google Sheets refused (HTTP ${res.status}): the account behind GOOGLE_SHEETS_REFRESH_TOKEN needs access to this spreadsheet, and the Sheets API must be enabled. ${body.slice(0, 200)}`,
      );
    throw new Error(`Google Sheets request failed: HTTP ${res.status} ${body.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

/** Every cell of the spreadsheet's first tab, row by row (trailing empty cells omitted by Google). */
export async function fetchFirstSheetValues(spreadsheetId: string): Promise<{ title: string; values: unknown[][] }> {
  const refreshToken = process.env.GOOGLE_SHEETS_REFRESH_TOKEN;
  if (!refreshToken) throw new Error("Google Sheets is not connected. Set GOOGLE_SHEETS_REFRESH_TOKEN (see README).");
  const accessToken = await getGoogleAccessToken(refreshToken);
  const id = encodeURIComponent(spreadsheetId);
  const meta = await get<{ sheets?: { properties?: { title?: string } }[] }>(`/v4/spreadsheets/${id}?fields=sheets.properties.title`, accessToken);
  const title = meta.sheets?.[0]?.properties?.title;
  if (!title) throw new Error("The responses spreadsheet has no tabs.");
  const range = encodeURIComponent(`'${title.replace(/'/g, "''")}'`);
  const data = await get<{ values?: unknown[][] }>(
    `/v4/spreadsheets/${id}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
    accessToken,
  );
  return { title, values: data.values ?? [] };
}

/** Every value on one named tab (unformatted, dates as serial numbers). */
export async function fetchSheetTabValues(spreadsheetId: string, tab: string): Promise<unknown[][]> {
  const refreshToken = process.env.GOOGLE_SHEETS_REFRESH_TOKEN;
  if (!refreshToken) throw new Error("Google Sheets is not connected. Set GOOGLE_SHEETS_REFRESH_TOKEN (see README).");
  const accessToken = await getGoogleAccessToken(refreshToken);
  const range = encodeURIComponent(`'${tab.replace(/'/g, "''")}'`);
  const data = await get<{ values?: unknown[][] }>(
    `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
    accessToken,
  );
  return data.values ?? [];
}
