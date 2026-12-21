// Etsy orders and revenue for the last 30 days, from Etsy's Open API v3
// (shop receipts). Etsy has no API for shop visits, favourites or the
// per-day visits chart, so those keep coming from the weekly snapshot file.
//
// Etsy's sign-in for apps is OAuth: an access token lasts an hour, a
// refresh token 90 days, and each refresh may hand back a new refresh token.
// "Connect Etsy" in the studio keeps the tokens and the shop's ID in KV; the
// older ETSY_REFRESH_TOKEN secret and ETSY_SHOP_ID var still work as a
// starting point. The dashboard's daily use keeps the sign-in from lapsing.

export type EtsyEnv = {
  ETSY_API_KEY?: string;
  ETSY_SHARED_SECRET?: string;
  ETSY_REFRESH_TOKEN?: string;
  ETSY_SHOP_ID?: string;
  DASH_KV: KVNamespace;
};

const TOKEN_URL = 'https://api.etsy.com/v3/public/oauth/token';
const API = 'https://openapi.etsy.com/v3/application';
const KV_REFRESH = 'etsy:refresh_token';
const KV_ACCESS = 'etsy:access_token';

async function accessToken(env: EtsyEnv): Promise<string> {
  const cached = await env.DASH_KV.get(KV_ACCESS);
  if (cached) return cached;
  const refresh = (await env.DASH_KV.get(KV_REFRESH)) ?? env.ETSY_REFRESH_TOKEN ?? '';
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: env.ETSY_API_KEY ?? '', refresh_token: refresh }),
  });
  if (!res.ok) {
    throw new Error(
      res.status === 400 || res.status === 401
        ? 'Etsy refused the saved sign-in. It may have lapsed after 90 days unused; press Connect Etsy in the studio again.'
        : `Etsy sign-in answered ${res.status}.`,
    );
  }
  const t = (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  if (t.refresh_token) await env.DASH_KV.put(KV_REFRESH, t.refresh_token);
  // Keep the access token a few minutes less than it lasts.
  await env.DASH_KV.put(KV_ACCESS, t.access_token, { expirationTtl: Math.max(60, (t.expires_in ?? 3600) - 300) });
  return t.access_token;
}

type Receipt = { status?: string; grandtotal?: { amount: number; divisor: number; currency_code: string } };
const NOT_A_SALE = new Set(['canceled', 'cancelled', 'fully refunded']);

export async function etsy(env: EtsyEnv) {
  const shopId = env.ETSY_SHOP_ID || (await env.DASH_KV.get('etsy:shop_id')) || '';
  if (!env.ETSY_API_KEY || !env.ETSY_SHARED_SECRET || !shopId || !(env.ETSY_REFRESH_TOKEN || (await env.DASH_KV.get(KV_REFRESH)))) {
    throw new Error('Etsy is not set up yet: save the Etsy app keys, then press Connect Etsy in the studio.');
  }
  const token = await accessToken(env);
  const headers = { 'x-api-key': `${env.ETSY_API_KEY}:${env.ETSY_SHARED_SECRET}`, Authorization: `Bearer ${token}` };
  const to = new Date();
  const minCreated = Math.floor(to.getTime() / 1000) - 30 * 86_400;

  const receipts: Receipt[] = [];
  for (let offset = 0; offset < 2000; offset += 100) {
    const url = new URL(`${API}/shops/${encodeURIComponent(shopId)}/receipts`);
    url.searchParams.set('min_created', String(minCreated));
    url.searchParams.set('limit', '100');
    url.searchParams.set('offset', String(offset));
    const res = await fetch(url, { headers });
    if (res.status === 401) await env.DASH_KV.delete(KV_ACCESS);
    if (!res.ok) throw new Error(`Etsy orders answered ${res.status}.`);
    const page = (await res.json()) as { results?: Receipt[] };
    const got = page.results ?? [];
    receipts.push(...got);
    if (got.length < 100) break;
  }

  const sales = receipts.filter((r) => !NOT_A_SALE.has((r.status ?? '').toLowerCase()));
  const cad = sales.filter((r) => r.grandtotal && r.grandtotal.currency_code === 'CAD');
  const revenue = cad.reduce((s, r) => s + r.grandtotal!.amount / (r.grandtotal!.divisor || 1), 0);
  const other = sales.length - cad.length;
  return {
    kind: 'etsy',
    meta: [
      {
        label: 'Live',
        value: `Orders and revenue from the Etsy API, last 30 days to ${to.toISOString().slice(0, 10)}, cancelled and fully refunded orders left out${other ? `; ${other} order(s) in another currency are counted but not in revenue` : ''}.`,
      },
    ],
    totals: [
      { metric: 'Orders', value: sales.length },
      { metric: 'Revenue (CA$)', value: Math.round(revenue * 100) / 100 },
    ],
    daily: [],
    listings: [],
  };
}
