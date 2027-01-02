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

type Money = { amount: number; divisor: number; currency_code: string };
export type Receipt = {
  status?: string;
  created_timestamp?: number;
  create_timestamp?: number;
  subtotal?: Money;
  total_price?: Money;
  discount_amt?: Money;
  grandtotal?: Money;
  total_shipping_cost?: Money;
  total_tax_cost?: Money;
  total_vat_cost?: Money;
  refunds?: { amount?: Money }[];
  transactions?: { listing_id?: number; title?: string; quantity?: number; price?: Money }[];
};
const NOT_A_SALE = new Set(['canceled', 'cancelled', 'fully refunded']);

const value = (m?: Money) => (m && Number.isFinite(m.amount) ? m.amount / (m.divisor || 1) : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** What the order earned for the shop before Etsy's own fees: the items after
    discounts, with no tax or shipping (the buyer's grand total includes both),
    less any refund. Null when the order is not in Canadian dollars. */
export function orderRevenue(r: Receipt): { revenue: number; refunded: number } | null {
  const cur = (r.subtotal ?? r.total_price ?? r.grandtotal)?.currency_code;
  if (cur !== 'CAD') return null;
  let items: number;
  if (r.subtotal) items = value(r.subtotal);
  else if (r.total_price) items = value(r.total_price) - value(r.discount_amt);
  else items = value(r.grandtotal) - value(r.total_shipping_cost) - value(r.total_tax_cost) - value(r.total_vat_cost);
  const refunded = (r.refunds ?? []).reduce((s, x) => s + (x.amount?.currency_code === 'CAD' ? value(x.amount) : 0), 0);
  return { revenue: Math.max(0, round2(items - refunded)), refunded: round2(refunded) };
}

const torontoDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

/** Every order created since the given time (seconds), newest pages last. */
export async function receiptsSince(env: EtsyEnv, minCreated: number): Promise<Receipt[]> {
  const shopId = env.ETSY_SHOP_ID || (await env.DASH_KV.get('etsy:shop_id')) || '';
  if (!env.ETSY_API_KEY || !env.ETSY_SHARED_SECRET || !shopId || !(env.ETSY_REFRESH_TOKEN || (await env.DASH_KV.get(KV_REFRESH)))) {
    throw new Error('Etsy is not set up yet: save the Etsy app keys, then press Connect Etsy in the studio.');
  }
  const token = await accessToken(env);
  const headers = { 'x-api-key': `${env.ETSY_API_KEY}:${env.ETSY_SHARED_SECRET}`, Authorization: `Bearer ${token}` };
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
  return receipts;
}

export const isSale = (r: Receipt) => !NOT_A_SALE.has((r.status ?? '').toLowerCase());
export const receiptTime = (r: Receipt) => r.created_timestamp ?? r.create_timestamp ?? 0;

export async function etsy(env: EtsyEnv, now = new Date()) {
  const to = now;
  const receipts = await receiptsSince(env, Math.floor(to.getTime() / 1000) - 30 * 86_400);

  const sales = receipts.filter((r) => !NOT_A_SALE.has((r.status ?? '').toLowerCase()));
  let revenue = 0;
  let refunds = 0;
  let cadOrders = 0;
  let items = 0;
  const perDay = new Map<string, { orders: number; revenue: number }>();
  const perListing = new Map<string, { listingId: number | null; listing: string; orders: number; items: number; revenue: number }>();
  for (const r of sales) {
    const made = orderRevenue(r);
    const when = r.created_timestamp ?? r.create_timestamp;
    const day = when ? torontoDay(new Date(when * 1000)) : '';
    if (day) {
      const d = perDay.get(day) ?? { orders: 0, revenue: 0 };
      d.orders += 1;
      d.revenue += made?.revenue ?? 0;
      perDay.set(day, d);
    }
    if (made) {
      revenue += made.revenue;
      refunds += made.refunded;
      cadOrders += 1;
    }
    const seen = new Set<string>();
    for (const t of r.transactions ?? []) {
      const qty = Math.max(1, Number(t.quantity) || 1);
      items += qty;
      const key = t.listing_id ? String(t.listing_id) : String(t.title ?? 'Other').slice(0, 200);
      const row = perListing.get(key) ?? { listingId: t.listing_id ?? null, listing: String(t.title ?? 'Other').slice(0, 200), orders: 0, items: 0, revenue: 0 };
      if (!seen.has(key)) row.orders += 1;
      seen.add(key);
      row.items += qty;
      if (t.price?.currency_code === 'CAD') row.revenue += value(t.price) * qty;
      perListing.set(key, row);
    }
  }
  const other = sales.length - cadOrders;
  const ordersDaily = Array.from({ length: 30 }, (_, i) => torontoDay(new Date(to.getTime() - (29 - i) * 86_400_000))).map((date) => ({
    date,
    orders: perDay.get(date)?.orders ?? 0,
    revenue: round2(perDay.get(date)?.revenue ?? 0),
  }));
  return {
    kind: 'etsy',
    meta: [
      {
        label: 'Live',
        value: `Orders and revenue from the Etsy API, last 30 days to ${to.toISOString().slice(0, 10)}. Revenue is the items after discounts and refunds, without tax or shipping, and before Etsy's own fees. Cancelled and fully refunded orders are left out${other ? `; ${other} order(s) in another currency are counted but not in revenue` : ''}. Listing revenue uses the listed item price.`,
      },
    ],
    totals: [
      { metric: 'Orders', value: sales.length },
      { metric: 'Revenue (CA$)', value: round2(revenue) },
      { metric: 'Items sold', value: items },
      { metric: 'Refunds (CA$)', value: round2(refunds) },
    ],
    daily: [],
    listings: [],
    sales: [...perListing.values()].map((r) => ({ ...r, revenue: round2(r.revenue) })).sort((a, b) => b.orders - a.orders),
    ordersDaily,
  };
}
