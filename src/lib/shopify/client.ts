/**
 * Shopify Admin GraphQL API client for the studioasasi store, read-only.
 *
 * Two ways in, whichever the store's app gives:
 *  - SHOPIFY_ADMIN_TOKEN: an Admin API access token (shpat_...) from a
 *    custom app made in the Shopify admin;
 *  - SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET: an app made in Shopify's Dev
 *    Dashboard, exchanged for a short-lived token (client credentials) and
 *    renewed automatically.
 * SHOPIFY_STORE_DOMAIN is the store's .myshopify.com address.
 */

export const DEFAULT_STORE_DOMAIN = "studioasasi.myshopify.com";
export const DEFAULT_API_VERSION = "2026-10";

function domain(): string {
  return (process.env.SHOPIFY_STORE_DOMAIN || DEFAULT_STORE_DOMAIN).replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/** SHOPIFY_API_BASE_URL points at a stand-in server for local testing; unset (always, in production) it's the store. */
function base(): string {
  return process.env.SHOPIFY_API_BASE_URL || `https://${domain()}`;
}

export function shopifyConfigured(): boolean {
  return Boolean(process.env.SHOPIFY_ADMIN_TOKEN || (process.env.SHOPIFY_CLIENT_ID && process.env.SHOPIFY_CLIENT_SECRET));
}

let cached: { token: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (process.env.SHOPIFY_ADMIN_TOKEN) return process.env.SHOPIFY_ADMIN_TOKEN;
  const id = process.env.SHOPIFY_CLIENT_ID;
  const secret = process.env.SHOPIFY_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Shopify isn't connected: set SHOPIFY_ADMIN_TOKEN, or SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET (see README).");
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const res = await fetch(`${base()}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: "client_credentials" }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Shopify refused the app's client ID/secret (HTTP ${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
  }
  const body = (await res.json()) as { access_token: string; expires_in?: number };
  cached = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: { message: string; extensions?: { code?: string } }[];
  extensions?: { cost?: { throttleStatus?: { currentlyAvailable: number; restoreRate: number; maximumAvailable: number } } };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One Admin GraphQL request. Waits and retries when Shopify throttles
 * (cost-based limits), and afterwards pauses if the bucket is low so the
 * next page doesn't get throttled.
 */
export async function shopifyGraphQL<T>(query: string, variables: Record<string, unknown> = {}, minAvailable = 0): Promise<T> {
  const version = process.env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`${base()}/admin/api/${version}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": await accessToken() },
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 401 && cached && attempt === 0) {
      // A client-credentials token Shopify no longer accepts (expired early,
      // secret rotated): get a fresh one and try once more.
      cached = null;
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      cached = null;
      throw new Error(`Shopify refused the request (HTTP ${res.status}): check the app's access token and that it has the read_orders permission.`);
    }
    if (res.status === 429 || res.status >= 500) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`Shopify request failed: HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
    const body = (await res.json()) as GraphQLResponse<T>;
    const throttle = body.extensions?.cost?.throttleStatus;
    if (body.errors?.some((e) => e.extensions?.code === "THROTTLED")) {
      const wait = throttle ? Math.max(1, (Math.max(minAvailable, 100) - throttle.currentlyAvailable) / (throttle.restoreRate || 50)) : 2;
      await sleep(Math.min(20, wait) * 1000);
      continue;
    }
    if (body.errors?.length) throw new Error(`Shopify: ${body.errors.map((e) => e.message).join("; ").slice(0, 300)}`);
    if (throttle && minAvailable && throttle.currentlyAvailable < minAvailable) {
      await sleep(Math.min(20, (minAvailable - throttle.currentlyAvailable) / (throttle.restoreRate || 50)) * 1000);
    }
    return body.data as T;
  }
  throw new Error("Shopify kept throttling the requests - try again in a minute.");
}
