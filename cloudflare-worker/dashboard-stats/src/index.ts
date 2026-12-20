/**
 * logicmanse-dashboard-stats
 *
 * Cloudflare Worker that answers GET /api/dashboard-stats on
 * www.logicmanse.ca with fresh Etsy / website / social numbers for the
 * admin dashboard (src/pages/admin/dashboard.astro in the main site repo).
 *
 * Design: every source is fetched independently and wrapped in try/catch.
 * One source failing (wrong token, API changed, not configured yet) never
 * takes the other two down — it just reports an `error` string for that
 * section, which the dashboard page shows inline.
 *
 * Etsy shop *visits* are deliberately never fetched here: Etsy's public
 * API has no endpoint for that figure (only orders/receipts and
 * per-listing views). See docs/ADMIN_DASHBOARD.md for the full writeup.
 *
 * SECURITY: this route must be covered by the same Cloudflare Access
 * policy as /admin/*. The access-check below is defense in depth, not a
 * substitute for that — see docs/ADMIN_DASHBOARD.md step 2.
 */

export interface Env {
  METRICOOL_BRAND_ID: string;
  METRICOOL_USER_ID: string;
  METRICOOL_USER_TOKEN: string;

  CF_WEB_ANALYTICS_SITE_TAG: string;
  CF_ANALYTICS_API_TOKEN: string;

  ETSY_SHOP_ID: string;
  ETSY_API_KEY: string;
  ETSY_CLIENT_SECRET: string;
  ETSY_REFRESH_TOKEN: string;

  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'GET') {
      return new Response('Method not allowed', { status: 405 });
    }

    const authError = await checkAccess(request, env);
    if (authError) return authError;

    const [social, website, etsy] = await Promise.all([
      getMetricoolSummary(env).catch((err) => ({ error: String(err) })),
      getWebsiteTraffic(env).catch((err) => ({ error: String(err) })),
      getEtsyOrders(env).catch((err) => ({ error: String(err) })),
    ]);

    const body = {
      generatedAt: new Date().toISOString(),
      social,
      website,
      etsy: { ...etsy, shopVisitsNote: 'Not available via Etsy API — kept as a manual figure on the page.' },
    };

    return new Response(JSON.stringify(body), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  },
};

/**
 * Confirms the request actually came through Cloudflare Access. Access
 * (when configured on this path) injects a signed JWT in
 * Cf-Access-Jwt-Assertion; we verify its signature against Access's own
 * public keys and check it was issued for this application (aud) and
 * hasn't expired. If ACCESS_TEAM_DOMAIN/ACCESS_AUD aren't filled in yet
 * (fresh install), this check is skipped — fill them in before relying
 * on this Worker for anything real.
 */
async function checkAccess(request: Request, env: Env): Promise<Response | null> {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null; // not configured yet

  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt) return new Response('Unauthorized', { status: 401 });

  try {
    const [headerB64, payloadB64, sigB64] = jwt.split('.');
    const payload = JSON.parse(atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/')));
    if (!payload.aud?.includes(env.ACCESS_AUD)) return new Response('Unauthorized (wrong audience)', { status: 401 });
    if (payload.exp && payload.exp * 1000 < Date.now()) return new Response('Unauthorized (expired)', { status: 401 });

    const header = JSON.parse(atob(headerB64.replace(/-/g, '+').replace(/_/g, '/')));
    const certsRes = await fetch(`https://${env.ACCESS_TEAM_DOMAIN}.cloudflareaccess.com/cdn-cgi/access/certs`);
    const certs = await certsRes.json<{ keys: JsonWebKey[] }>();
    const key = certs.keys.find((k: JsonWebKey & { kid?: string }) => (k as { kid?: string }).kid === header.kid);
    if (!key) return new Response('Unauthorized (unknown signing key)', { status: 401 });

    const cryptoKey = await crypto.subtle.importKey('jwk', key, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, [
      'verify',
    ]);
    const signature = base64UrlToBytes(sigB64);
    const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signedData);
    if (!valid) return new Response('Unauthorized (bad signature)', { status: 401 });
  } catch (err) {
    return new Response(`Unauthorized (${String(err)})`, { status: 401 });
  }

  return null; // all checks passed
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Metricool brand-summary metrics (followers, impressions) across all
 * connected networks. Endpoint/metric codes below match what the
 * Metricool MCP connector uses today (brandSummary metrics such as
 * BSPO05/BSPO06 for impressions) — verify against
 * https://app.metricool.com/resources/apidocs/index.html if this starts
 * 404ing, since Metricool can change exact paths between API versions.
 */
async function getMetricoolSummary(env: Env) {
  if (!env.METRICOOL_USER_TOKEN || !env.METRICOOL_USER_ID || !env.METRICOOL_BRAND_ID) {
    return { error: 'Metricool not configured yet (missing token/userId/brandId).' };
  }

  const to = new Date();
  const from = new Date(to.getTime() - THIRTY_DAYS_MS);
  const fmt = (d: Date) => d.toISOString().slice(0, 19);

  const url = new URL('https://app.metricool.com/api/v2/analytics/posts/brandSummary');
  url.searchParams.set('userId', env.METRICOOL_USER_ID);
  url.searchParams.set('blogId', env.METRICOOL_BRAND_ID);
  url.searchParams.set('from', fmt(from));
  url.searchParams.set('to', fmt(to));

  const res = await fetch(url.toString(), {
    headers: { 'X-Mc-Auth': env.METRICOOL_USER_TOKEN, 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error(`Metricool ${res.status}`);
  const data = await res.json<Record<string, unknown>>();

  // Shape of `data` depends on which metrics Metricool returns; this pulls
  // a best-effort total. Adjust the field names once you've seen a real
  // response (the dashboard shows the raw error here if this guess is off).
  const impressions28d = sumNumericFields(data, ['impressions', 'reach']);
  return { impressions28d, topNetwork: findTopNetwork(data), raw: undefined };
}

function sumNumericFields(obj: unknown, keys: string[]): number {
  let total = 0;
  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (keys.includes(k) && typeof v === 'number') total += v;
      else if (typeof v === 'object') visit(v);
    }
  };
  visit(obj);
  return total;
}

function findTopNetwork(_data: unknown): string | undefined {
  // Placeholder — fill in once a real Metricool response shape is seen.
  return undefined;
}

/**
 * Cloudflare Web Analytics (RUM) pageview/visit counts via the GraphQL
 * Analytics API. Uses the Web Analytics *site tag*, not the zone ID —
 * see wrangler.toml comments. Verify the query against
 * https://developers.cloudflare.com/analytics/graphql-api/ if it errors.
 */
async function getWebsiteTraffic(env: Env) {
  if (!env.CF_ANALYTICS_API_TOKEN || !env.CF_WEB_ANALYTICS_SITE_TAG) {
    return { error: 'Cloudflare Web Analytics not configured yet (missing token/site tag).', source: 'Cloudflare' };
  }

  const since = new Date(Date.now() - THIRTY_DAYS_MS).toISOString().slice(0, 10);
  const until = new Date().toISOString().slice(0, 10);

  const query = `
    query DashboardTraffic($siteTag: string, $since: string, $until: string) {
      viewer {
        accounts: zones(filter: { }) { __typename }
        rumSites: rumWebVitalsEventAdaptiveGroups(
          filter: { date_geq: $since, date_leq: $until }
          limit: 1000
        ) {
          count
        }
      }
    }
  `;
  // NOTE: Cloudflare's RUM GraphQL schema varies by plan/product; this is
  // a best-effort starting query. If it 400s, open GraphQL introspection
  // in the Cloudflare dashboard's "Web Analytics" > API explorer and swap
  // the query body in for the real one — everything else in this file
  // stays the same.
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.CF_ANALYTICS_API_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables: { siteTag: env.CF_WEB_ANALYTICS_SITE_TAG, since, until } }),
  });
  if (!res.ok) throw new Error(`Cloudflare Analytics ${res.status}`);
  const data = await res.json<{ data?: { viewer?: { rumSites?: { count: number }[] } }; errors?: unknown[] }>();
  if (data.errors?.length) throw new Error(`Cloudflare Analytics GraphQL error: ${JSON.stringify(data.errors)}`);

  const visits30d = (data.data?.viewer?.rumSites ?? []).reduce((sum, g) => sum + (g.count ?? 0), 0);
  return { visits30d, source: 'Cloudflare (live)' };
}

/**
 * Etsy orders/revenue for the last 30 days via the Shop Receipts
 * endpoint. Refreshes the OAuth access token from the stored refresh
 * token on every call (simple and correct; add KV caching later if this
 * gets called often enough to matter).
 */
async function getEtsyOrders(env: Env) {
  if (!env.ETSY_SHOP_ID || !env.ETSY_API_KEY || !env.ETSY_CLIENT_SECRET || !env.ETSY_REFRESH_TOKEN) {
    return { error: 'Etsy API not configured yet (missing shop id / keys / refresh token).' };
  }

  const tokenRes = await fetch('https://api.etsy.com/v3/public/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: env.ETSY_API_KEY,
      refresh_token: env.ETSY_REFRESH_TOKEN,
    }),
  });
  if (!tokenRes.ok) throw new Error(`Etsy token refresh ${tokenRes.status}`);
  const { access_token: accessToken } = await tokenRes.json<{ access_token: string }>();

  const minCreated = Math.floor((Date.now() - THIRTY_DAYS_MS) / 1000);
  const receiptsUrl = new URL(`https://openapi.etsy.com/v3/application/shops/${env.ETSY_SHOP_ID}/receipts`);
  receiptsUrl.searchParams.set('min_created', String(minCreated));
  receiptsUrl.searchParams.set('limit', '100');

  const receiptsRes = await fetch(receiptsUrl.toString(), {
    headers: { 'x-api-key': env.ETSY_API_KEY, Authorization: `Bearer ${accessToken}` },
  });
  if (!receiptsRes.ok) throw new Error(`Etsy receipts ${receiptsRes.status}`);
  const receipts = await receiptsRes.json<{
    count: number;
    results: { grandtotal: { amount: number; divisor: number; currency_code: string } }[];
  }>();

  const orders30d = receipts.count ?? receipts.results?.length ?? 0;
  const currency = receipts.results?.[0]?.grandtotal?.currency_code ?? 'CAD';
  const revenue30d = (receipts.results ?? []).reduce(
    (sum, r) => sum + (r.grandtotal ? r.grandtotal.amount / r.grandtotal.divisor : 0),
    0
  );

  return { orders30d, revenue30d, currency };
}
