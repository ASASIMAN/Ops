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
  let res: Response;
  try {
    // OAuth client credentials grant, form-encoded as Shopify documents it.
    // Works for an app made in the Dev Dashboard by the store's own organisation
    // and installed on the store; the token lasts about a day and is renewed here.
    res = await fetch(`${base()}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new Error(`Couldn't reach the Shopify store at ${domain()} (${e instanceof Error ? e.message : String(e)}). Check SHOPIFY_STORE_DOMAIN.`);
  }
  if (!res.ok) throw new Error(tokenError(res.status, await res.text().catch(() => "")));
  const body = (await res.json()) as { access_token: string; expires_in?: number };
  cached = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

/** Shopify's reason for refusing the client ID/secret, with what to do about it. */
export function tokenError(status: number, text: string): string {
  let code = "";
  let description = "";
  try {
    const j = JSON.parse(text) as { error?: string; error_description?: string; errors?: string };
    code = j.error ?? "";
    description = j.error_description ?? j.errors ?? "";
  } catch {
    description = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
  const said = `Shopify said: ${[code, description].filter(Boolean).join(" - ").slice(0, 200).replace(/\.+$/, "") || `HTTP ${status}`}.`;
  if (status === 404) return `There's no Shopify store at ${domain()} - set SHOPIFY_STORE_DOMAIN to the store's .myshopify.com address. ${said}`;
  if (/shop_not_permitted|not installed|not_installed/i.test(code + " " + description)) {
    return `The app isn't installed on the ${domain()} store, or belongs to a different organisation than the store: install it on the store from the app's page in the Dev Dashboard. ${said}`;
  }
  if (code === "invalid_client" || status === 401) {
    return `Shopify didn't accept the app's client ID and secret - check SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in Vercel (after a Rotate, the new secret has to go in). ${said}`;
  }
  return `Shopify refused the app's client ID/secret (HTTP ${status}). ${said}`;
}

/** Turns Shopify's GraphQL errors into what to change in the app's set-up. */
export function graphQLError(messages: string[]): string {
  const text = messages.join("; ").slice(0, 300);
  if (/protected customer data|not approved to access/i.test(text)) {
    return `Shopify hasn't approved this app for order data yet. In the Dev Dashboard, open the app's protected customer data access and request it for orders (the app reads no names, emails or addresses, so the basic level is enough). Shopify said: ${text}`;
  }
  if (/access denied|read_orders|required access/i.test(text)) {
    return `The app doesn't have the read_orders permission: add read_orders (and read_all_orders) to the app's access scopes in the Dev Dashboard, release the new version, and approve it on the store. Shopify said: ${text}`;
  }
  return `Shopify: ${text}`;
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
      const detail = (await res.text().catch(() => "")).slice(0, 200);
      throw new Error(
        res.status === 403
          ? graphQLError([`HTTP 403 ${detail}`.trim()]).replace(/^Shopify: /, "Shopify refused the request: ")
          : `Shopify didn't accept the app's access token (HTTP 401) - check ${process.env.SHOPIFY_ADMIN_TOKEN ? "SHOPIFY_ADMIN_TOKEN" : "SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET"} in Vercel. ${detail}`.trim(),
      );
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
    if (body.errors?.length) throw new Error(graphQLError(body.errors.map((e) => e.message)));
    if (throttle && minAvailable && throttle.currentlyAvailable < minAvailable) {
      await sleep(Math.min(20, (minAvailable - throttle.currentlyAvailable) / (throttle.restoreRate || 50)) * 1000);
    }
    return body.data as T;
  }
  throw new Error("Shopify kept throttling the requests - try again in a minute.");
}
