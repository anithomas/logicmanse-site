// Tests for the dashboard Worker, run with fake sources (no network, no
// real keys):  npm test
import { mergeSocialLive, scorecard, compareHistory, funnel, socialView, periodOf, changeText, etsyByMonth, type Snapshots, type SocialSnap } from '../../../src/lib/dashboard/data';
import { summarize } from '../../../src/lib/dashboard/summary';
import { EMPTY_MANUAL, moneyByMonth, parseManual } from '../../../src/lib/dashboard/manual';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { type Env } from '../src/index';
import { verifyIdToken, AuthError } from '../src/auth';
import { referrerName, isCrawler } from '../src/cloudflare';
import { orderRevenue } from '../src/etsy';
import { rowsFrom } from '../src/history';
import { parseReply, CommentError } from '../src/comments';
import { parseFeed, joinPosts, unanswered, routeOf, hashFor } from '../../../src/lib/dashboard/comments';

const PROJECT = 'logicmanse-site';
const ADMIN = 'admin-uid';

// ---------- a fake Google signing key and Firebase tokens ----------

const keyPair = (await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
)) as CryptoKeyPair;
const otherPair = (await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
)) as CryptoKeyPair;
const jwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
const accessJwk = { ...(await crypto.subtle.exportKey('jwk', otherPair.publicKey)), kid: 'a1', alg: 'RS256', use: 'sig' };
const AUD = 'a'.repeat(64);
const TEAM = 'logicmanse';

const b64url = (b: Uint8Array | string) =>
  Buffer.from(typeof b === 'string' ? new TextEncoder().encode(b) : b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function token(over: Record<string, unknown> = {}, signer = keyPair.privateKey, kid = 'k1') {
  const now = Math.floor(Date.now() / 1000);
  const h = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const p = b64url(JSON.stringify({
    iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: ADMIN, iat: now - 10, exp: now + 3000, auth_time: now - 10,
    email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...over,
  }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signer, new TextEncoder().encode(`${h}.${p}`)));
  return `${h}.${p}.${b64url(sig)}`;
}

async function accessToken(over: Record<string, unknown> = {}, signer = otherPair.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64url(JSON.stringify({ alg: 'RS256', kid: 'a1', typ: 'JWT' }));
  const p = b64url(JSON.stringify({ iss: `https://${TEAM}.cloudflareaccess.com`, aud: [AUD], exp: now + 3000, nbf: now - 10, email: 'owner@example.com', ...over }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signer, new TextEncoder().encode(`${h}.${p}`)));
  return `${h}.${p}.${b64url(sig)}`;
}

// ---------- fake KV and fake upstream services ----------

class FakeKV {
  m = new Map<string, string>();
  async get(k: string) { return this.m.get(k) ?? null; }
  async put(k: string, v: string) { this.m.set(k, v); }
  async delete(k: string) { this.m.delete(k); }
}

let calls: string[] = [];
let upstream: Record<string, (req: Request) => Response | Promise<Response>> = {};

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input as string, init);
  calls.push(req.url);
  for (const [prefix, handler] of Object.entries(upstream)) if (req.url.startsWith(prefix)) return handler(req);
  return new Response('unexpected', { status: 599 });
}) as typeof fetch;

const env = (): Env => ({
  FIREBASE_PROJECT_ID: PROJECT,
  ADMIN_ORIGIN: 'https://admin.logicmanse.ca',
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUD,
  ASSETS: { fetch: async () => new Response('<!doctype html><p>studio</p>', { headers: { 'Content-Type': 'text/html' } }) } as unknown as Fetcher,
  SITE_HOST: 'www.logicmanse.ca',
  DOWNLOADS_HOST: 'downloads.logicmanse.ca',
  CACHE_SECONDS: '900',
  FREEBIE_DAYS: '14',
  CF_ANALYTICS_API_TOKEN: 'cf-token',
  CF_ACCOUNT_ID: 'acct',
  CF_ZONE_ID: 'zone',
  CF_WEB_ANALYTICS_SITE_TAG: 'site',
  SITE_FREEBIES: JSON.stringify([{ freebie: 'Kindergarten', delivery: 'PDF', host: 'www.logicmanse.ca', path: '/k.pdf' }]),
  ETSY_API_KEY: 'key',
  ETSY_SHARED_SECRET: 'secret',
  ETSY_REFRESH_TOKEN: 'refresh-0',
  ETSY_SHOP_ID: '123',
  YOUTUBE_HANDLE: '@antz311',
  DASH_KV: new FakeKV() as unknown as KVNamespace,
});

const get = async (e: Env, path: string, tok?: string, origin?: string, access: string | null = undefined as unknown as string) =>
  worker.fetch(new Request(`https://admin.logicmanse.ca${path}`, {
    headers: {
      ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
      ...(origin ? { Origin: origin } : {}),
      ...(access === null ? {} : { 'Cf-Access-Jwt-Assertion': access ?? (await accessToken()) }),
    },
  }), e);

beforeEach(() => {
  calls = [];
  upstream = {
    'https://www.googleapis.com/service_accounts/': () => Response.json({ keys: [jwk] }),
    [`https://${TEAM}.cloudflareaccess.com/cdn-cgi/access/certs`]: () => Response.json({ keys: [accessJwk] }),
    'https://firestore.googleapis.com/': (req) => {
      const uid = decodeURIComponent(new URL(req.url).pathname.split('/').pop() ?? '');
      return new Response('{}', { status: uid === ADMIN ? 200 : 404 });
    },
  };
});

// ---------- who may call ----------

test('a valid admin sign-in is accepted', async () => {
  assert.deepEqual(await verifyIdToken(await token(), PROJECT), { uid: ADMIN });
});

test('bad sign-ins are refused', async () => {
  const bad = [
    await token({ aud: 'other-project' }),
    await token({ iss: 'https://securetoken.google.com/other' }),
    await token({ exp: Math.floor(Date.now() / 1000) - 3600 }),
    await token({ iat: Math.floor(Date.now() / 1000) + 3600 }),
    await token({ email_verified: false }),
    await token({ firebase: { sign_in_provider: 'password' } }),
    await token({ sub: '' }),
    await token({}, otherPair.privateKey),
    await token({}, keyPair.privateKey, 'unknown-kid'),
  ];
  for (const t of bad) await assert.rejects(verifyIdToken(t, PROJECT), AuthError);
  await assert.rejects(verifyIdToken('not.a.token', PROJECT), AuthError);
  const [h, p] = (await token()).split('.');
  const forged = `${h}.${b64url(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64').toString()), sub: 'someone-else' }))}.${(await token()).split('.')[2]}`;
  await assert.rejects(verifyIdToken(forged, PROJECT), AuthError);
});

test('no sign-in, a stranger, or another site gets no numbers', async () => {
  const e = env();
  upstream['https://api.cloudflare.com/'] = () => Response.json({ data: {} });
  assert.equal((await get(e, '/api/dashboard/website')).status, 401);
  assert.equal((await get(e, '/api/dashboard/website', await token({ sub: 'stranger' }))).status, 403);
  assert.equal((await get(e, '/api/dashboard/website', await token(), 'https://www.logicmanse.ca')).status, 403);
  assert.equal((await get(e, '/api/dashboard/payroll', await token())).status, 404);
  assert.ok(!calls.some((u) => u.startsWith('https://api.cloudflare.com/')), 'no source is called before the admin check passes');
});

test('nothing is served without Cloudflare Access, the page included', async () => {
  const e = env();
  for (const path of ['/', '/api/dashboard/website']) {
    assert.equal((await get(e, path, await token(), undefined, null)).status, 403, `${path} without Access`);
    assert.equal((await get(e, path, await token(), undefined, await accessToken({ aud: ['b'.repeat(64)] }))).status, 403);
    assert.equal((await get(e, path, await token(), undefined, await accessToken({ iss: 'https://other.cloudflareaccess.com' }))).status, 403);
    assert.equal((await get(e, path, await token(), undefined, await accessToken({ exp: 1 }))).status, 403);
    assert.equal((await get(e, path, await token(), undefined, await accessToken({}, keyPair.privateKey))).status, 403);
  }
  const page = await get(e, '/');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('X-Frame-Options'), 'DENY');
  assert.match(page.headers.get('Cache-Control') ?? '', /no-store/);
});

test('until Access is set up, the Worker serves nothing', async () => {
  const e = { ...env(), ACCESS_AUD: '' };
  assert.equal((await get(e, '/')).status, 503);
  assert.equal((await get(e, '/api/dashboard/etsy', await token())).status, 503);
});

// ---------- website ----------

const rum = (visits: number, count: number, dims?: Record<string, string>) => ({ count, sum: { visits }, ...(dims ? { dimensions: dims } : {}) });

test('website numbers come back in the snapshot shape, cached, never stored by the browser', async () => {
  const e = env();
  let hits = 0;
  upstream['https://api.cloudflare.com/client/v4/graphql'] = async (req) => {
    const body = (await req.json()) as { query: string; variables: Record<string, unknown> };
    assert.equal(req.headers.get('Authorization'), 'Bearer cf-token');
    if (body.query.includes('Clicks(')) {
      // Buy-button clicks: made-up paths and crawlers must not be counted.
      const row = (count: number, clientRequestPath: string, userAgent: string) => ({ count, dimensions: { clientRequestPath, userAgent } });
      const ua = 'Mozilla/5.0 (iPhone)';
      return Response.json({ data: { viewer: { zones: [{ rows: [
        row(4, '/c/etsy/leia/', ua), row(2, '/c/amazon/leia/', ua), row(1, '/c/etsy/leia', ua),
        row(50, '/c/etsy/leia/', 'Googlebot/2.1'), row(9, '/c/paypal/leia/', ua), row(7, '/c/etsy/<script>/', ua), row(3, '/c/etsy/', ua),
      ] }] } } });
    }
    hits++;
    assert.equal(body.variables.site, 'site');
    return Response.json({ data: { viewer: { accounts: [{
      total: [rum(190, 390)],
      www: [rum(180, 370)],
      referrers: [rum(150, 300, { refererHost: '' }), rum(20, 30, { refererHost: 'l.instagram.com' }), rum(5, 5, { refererHost: 'www.logicmanse.ca' }), rum(10, 10, { refererHost: 'www.google.ca' })],
      pages: [rum(110, 200, { requestPath: '/' })],
      countries: [rum(150, 300, { countryName: 'Canada' })],
      days: [rum(10, 30, { date: today }), rum(20, 40, { date: weekAgo })],
    }] } } });
  };
  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
  const tok = await token();
  const res = await get(e, '/api/dashboard/website', tok);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Cache-Control') ?? '', /no-store/);
  const body = (await res.json()) as { totals: { metric: string; value: number }[]; referrers: { source: string; visits: number }[] };
  assert.deepEqual(body.totals.map((t) => t.value), [190, 390, 180]);
  assert.deepEqual((body as unknown as { clicks: unknown[] }).clicks, [
    { store: 'etsy', book: 'leia', clicks: 5 },
    { store: 'amazon', book: 'leia', clicks: 2 },
  ]);
  assert.deepEqual(body.referrers[0], { source: 'Direct (no referrer)', visits: 155 });
  assert.ok(body.referrers.some((r) => r.source === 'Instagram' && r.visits === 20));
  assert.ok(body.referrers.some((r) => r.source === 'Google search'));
  // Every one of the 30 days is listed, oldest first, with 0 on quiet days.
  const daily = (body as unknown as { daily: { date: string; visits: number; pageViews: number }[] }).daily;
  assert.equal(daily.length, 30);
  assert.deepEqual(daily[29], { date: today, visits: 10, pageViews: 30 });
  assert.deepEqual(daily[22], { date: weekAgo, visits: 20, pageViews: 40 });
  assert.equal(daily.filter((d) => d.visits === 0).length, 28);
  assert.ok(daily.every((d, i) => i === 0 || d.date > daily[i - 1].date));
  await get(e, '/api/dashboard/website', tok);
  assert.equal(hits, 1, 'second call within CACHE_SECONDS comes from KV');
  await get(e, '/api/dashboard/website?fresh=1', tok);
  assert.equal(hits, 2, 'fresh=1 skips the cache');
});

test('a source error is reported without any key in it', async () => {
  const e = env();
  upstream['https://api.cloudflare.com/client/v4/graphql'] = () => Response.json({ errors: [{ message: 'unknown field' }] });
  const res = await get(e, '/api/dashboard/website', await token());
  assert.equal(res.status, 502);
  const text = await res.text();
  assert.match(text, /unknown field/);
  assert.doesNotMatch(text, /cf-token/);
});

// ---------- free downloads ----------

test('downloads split people from crawlers, and count scanners', async () => {
  const e = env();
  const row = (host: string, path: string, status: number, ua: string, count: number) =>
    ({ count, dimensions: { clientRequestHTTPHost: host, clientRequestPath: path, edgeResponseStatus: status, userAgent: ua } });
  upstream['https://api.cloudflare.com/client/v4/graphql'] = () => Response.json({ data: { viewer: { zones: [{ statuses: [{ count: 60, dimensions: { edgeResponseStatus: 200 } }, { count: 900, dimensions: { edgeResponseStatus: 404 } }, { count: 43, dimensions: { edgeResponseStatus: 403 } }], files: [
    row('www.logicmanse.ca', '/k.pdf', 200, 'Mozilla/5.0 (Linux; Android 14) Chrome/120', 1),
    row('www.logicmanse.ca', '/k.pdf', 200, 'Mozilla/5.0 (compatible; bingbot/2.0)', 4),
    row('downloads.logicmanse.ca', '/Leias_Color_Pack.pdf', 200, 'Mozilla/5.0 (Windows NT 10.0) Firefox/130', 2),
    row('www.logicmanse.ca', '/samples/rental-property-record-book-free-sample.pdf', 200, 'Mozilla/5.0 (iPhone) Safari/604', 3),
    // Cloudflare's own error page parts are not downloads.
    row('downloads.logicmanse.ca', '/cdn-cgi/styles/cf.errors.css', 200, 'Mozilla/5.0 Chrome/120', 10),
    row('downloads.logicmanse.ca', '/cdn-cgi/images/browser-bar.png', 200, 'Mozilla/5.0 Chrome/120', 4),
  ] }] } } });
  const res = await get(e, '/api/dashboard/freebies', await token());
  const body = (await res.json()) as { items: { freebie: string; downloads: number; crawlers: number }[]; totals: { metric: string; value: number }[] };
  assert.deepEqual(body.items.find((i) => i.freebie === 'Kindergarten'), { freebie: 'Kindergarten', delivery: 'PDF', downloads: 1, crawlers: 4 });
  assert.equal(body.items.find((i) => i.freebie === 'Leias_Color_Pack.pdf')?.downloads, 2);
  assert.equal(body.items.find((i) => i.freebie === 'Free sample: Rental Property Record Book')?.downloads, 3);
  assert.equal(body.items.length, 3);
  assert.deepEqual(body.totals, [
    { metric: 'People downloads', value: 6 },
    { metric: 'All requests', value: 1003 },
    { metric: 'Scanner requests', value: 943 },
  ]);
});

test('crawler and referrer names', () => {
  assert.ok(isCrawler('Mozilla/5.0 (compatible; Googlebot/2.1)'));
  assert.ok(isCrawler(''));
  assert.ok(!isCrawler('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1'));
  assert.equal(referrerName('', 'www.logicmanse.ca'), 'Direct (no referrer)');
  assert.equal(referrerName('logicmanse.ca', 'www.logicmanse.ca'), 'Direct (no referrer)');
  assert.equal(referrerName('chatgpt.com', 'www.logicmanse.ca'), 'ChatGPT');
  assert.equal(referrerName('example.org', 'www.logicmanse.ca'), 'example.org');
});

// ---------- Etsy ----------

test('Etsy: renewed sign-in is kept, cancelled orders are left out', async () => {
  const e = env();
  const kv = e.DASH_KV as unknown as FakeKV;
  let refreshes = 0;
  upstream['https://api.etsy.com/v3/public/oauth/token'] = async (req) => {
    refreshes++;
    const form = new URLSearchParams(await req.text());
    assert.equal(form.get('refresh_token'), refreshes === 1 ? 'refresh-0' : 'refresh-1');
    return Response.json({ access_token: `access-${refreshes}`, refresh_token: `refresh-${refreshes}`, expires_in: 3600 });
  };
  upstream['https://openapi.etsy.com/v3/application/shops/123/receipts'] = (req) => {
    assert.equal(req.headers.get('x-api-key'), 'key:secret');
    assert.match(req.headers.get('Authorization') ?? '', /^Bearer access-/);
    return Response.json({ results: [
      { status: 'Paid', grandtotal: { amount: 399, divisor: 100, currency_code: 'CAD' } },
      { status: 'Completed', grandtotal: { amount: 299, divisor: 100, currency_code: 'CAD' } },
      { status: 'Canceled', grandtotal: { amount: 999, divisor: 100, currency_code: 'CAD' } },
    ] });
  };
  const res = await get(e, '/api/dashboard/etsy', await token());
  const body = (await res.json()) as { totals: { metric: string; value: number }[] };
  assert.deepEqual(body.totals, [{ metric: 'Orders', value: 2 }, { metric: 'Revenue (CA$)', value: 6.98 }, { metric: 'Items sold', value: 0 }, { metric: 'Refunds (CA$)', value: 0 }]);
  assert.equal(kv.m.get('etsy:refresh_token'), 'refresh-1');
  // When the hour-long access token is gone, the renewed refresh token is the one used.
  kv.m.delete('etsy:access_token');
  kv.m.delete('cache:etsy');
  await get(e, '/api/dashboard/etsy', await token());
  assert.equal(refreshes, 2);
});

test('Etsy revenue: items after discounts and refunds, no tax or shipping', () => {
  const cad = (amount: number) => ({ amount, divisor: 100, currency_code: 'CAD' });
  // The buyer paid 6.99 + 0.91 tax + 0 shipping; the shop earned the items.
  assert.deepEqual(orderRevenue({ subtotal: cad(699), grandtotal: cad(790), total_tax_cost: cad(91) }), { revenue: 6.99, refunded: 0 });
  assert.deepEqual(orderRevenue({ total_price: cad(1000), discount_amt: cad(200), grandtotal: cad(1000) }), { revenue: 8, refunded: 0 });
  assert.deepEqual(orderRevenue({ grandtotal: cad(790), total_tax_cost: cad(91) }), { revenue: 6.99, refunded: 0 });
  assert.deepEqual(orderRevenue({ subtotal: cad(699), refunds: [{ amount: cad(300) }] }), { revenue: 3.99, refunded: 3 });
  assert.equal(orderRevenue({ subtotal: { amount: 500, divisor: 100, currency_code: 'USD' } }), null);
});

test('Etsy: daily orders, items and per-listing sales come with the totals', async () => {
  const e = env();
  const cad = (amount: number) => ({ amount, divisor: 100, currency_code: 'CAD' });
  const now = Math.floor(Date.now() / 1000);
  upstream['https://api.etsy.com/v3/public/oauth/token'] = () => Response.json({ access_token: 'a', refresh_token: 'r', expires_in: 3600 });
  upstream['https://openapi.etsy.com/v3/application/shops/123/receipts'] = () => Response.json({ results: [
    { status: 'Paid', created_timestamp: now - 60, subtotal: cad(699), grandtotal: cad(790), total_tax_cost: cad(91),
      transactions: [{ listing_id: 11, title: 'Rental book', quantity: 1, price: cad(399) }, { listing_id: 12, title: 'Renovation book', quantity: 2, price: cad(150) }] },
    { status: 'Completed', created_timestamp: now - 60, subtotal: cad(399), transactions: [{ listing_id: 11, title: 'Rental book', quantity: 1, price: cad(399) }] },
  ] });
  const body = (await (await get(e, '/api/dashboard/etsy', await token())).json()) as {
    totals: { metric: string; value: number }[]; sales: { listingId: number; orders: number; items: number; revenue: number }[]; ordersDaily: { orders: number; revenue: number }[];
  };
  assert.deepEqual(body.totals, [{ metric: 'Orders', value: 2 }, { metric: 'Revenue (CA$)', value: 10.98 }, { metric: 'Items sold', value: 4 }, { metric: 'Refunds (CA$)', value: 0 }]);
  assert.deepEqual(body.sales.find((r) => r.listingId === 11), { listingId: 11, listing: 'Rental book', orders: 2, items: 2, revenue: 7.98 });
  assert.equal(body.ordersDaily.length, 30);
  assert.equal(body.ordersDaily.reduce((s, r) => s + r.orders, 0), 2);
  // The history keeps the day-by-day orders for good.
  const h = (await (await get(e, '/api/dashboard/history', await token())).json()) as { history: { orders?: number; revenue?: number }[] };
  assert.equal(h.history.reduce((s, r) => s + (r.orders ?? 0), 0), 2);
});

test('downloads count only full answers, not partial or cached ones', async () => {
  const e = env();
  let query = '';
  upstream['https://api.cloudflare.com/client/v4/graphql'] = async (req) => {
    query = ((await req.json()) as { query: string }).query;
    return Response.json({ data: { viewer: { zones: [{ statuses: [], files: [] }] } } });
  };
  await get(e, '/api/dashboard/freebies', await token());
  assert.match(query, /edgeResponseStatus_in: \[200\]/);
});

test('history rows: daily visits and orders, rolling totals dated today', () => {
  assert.deepEqual(rowsFrom('website', { daily: [{ date: '2026-12-01', visits: 20, pageViews: 50 }], clicks: [{ clicks: 3 }, { clicks: 4 }] }, '2026-12-27'), [
    { date: '2026-12-01', visits: 20, pageViews: 50 },
    { date: '2026-12-27', clicks30: 7 },
  ]);
  assert.deepEqual(rowsFrom('freebies', { totals: [{ metric: 'People downloads', value: 9 }] }, '2026-12-27'), [{ date: '2026-12-27', downloads14: 9 }]);
  assert.deepEqual(rowsFrom('social', {}), []);
});

test('history survives later reads and is for the admin only', async () => {
  const e = env();
  upstream['https://api.cloudflare.com/client/v4/graphql'] = () => Response.json({ data: { viewer: { accounts: [{ total: [{ count: 9, sum: { visits: 3 } }], www: [], referrers: [], pages: [], countries: [], days: [{ count: 9, sum: { visits: 3 }, dimensions: { date: '2026-12-20' } }] }], zones: [{ rows: [] }] } } });
  assert.equal((await get(e, '/api/dashboard/history')).status, 401);
  await get(e, '/api/dashboard/website', await token());
  const h = (await (await get(e, '/api/dashboard/history', await token())).json()) as { history: { date: string; visits?: number }[] };
  assert.equal(h.history.find((r) => r.date === '2026-12-20')?.visits, 3);
  assert.equal((await get(e, '/api/dashboard/history', await token(), 'https://www.logicmanse.ca')).status, 403);
});

// ---------- numbers typed in by the publisher ----------

const post = async (e: Env, path: string, body: string, origin = 'https://admin.logicmanse.ca', tok?: string) =>
  worker.fetch(new Request(`https://admin.logicmanse.ca${path}`, {
    method: 'POST',
    headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), ...(tok === '' ? {} : { Authorization: `Bearer ${tok ?? (await token())}` }), ...(origin ? { Origin: origin } : {}) },
    body,
  }), e);

test('manual numbers: saved after checks, read back, admin and own site only', async () => {
  const e = env();
  const good = { kdp: [{ month: '2026-11', book: 'rental-log', units: 3, royalties: '8.5', currency: 'USD' }], ads: [{ month: '2026-12', channel: 'Amazon Ads', spend: 12, sales: 40, orders: 3, currency: 'USD' }], targets: { visits: 500 }, extra: 'dropped' };
  assert.equal((await post(e, '/api/dashboard/manual', JSON.stringify(good), 'https://www.logicmanse.ca')).status, 403);
  assert.equal((await post(e, '/api/dashboard/manual', JSON.stringify(good), 'https://admin.logicmanse.ca', '')).status, 401);
  assert.equal((await post(e, '/api/dashboard/manual', JSON.stringify(good), 'https://admin.logicmanse.ca', await token({ sub: 'stranger' }))).status, 403);
  const saved = await post(e, '/api/dashboard/manual', JSON.stringify(good));
  assert.equal(saved.status, 200);
  const back = ((await (await get(e, '/api/dashboard/manual', await token())).json()) as { manual: Record<string, unknown> }).manual;
  assert.deepEqual(back.kdp, [{ month: '2026-11', book: 'rental-log', units: 3, royalties: 8.5, currency: 'USD' }]);
  assert.equal((back.targets as { visits: number }).visits, 500);
  assert.ok(!('extra' in back));
  for (const bad of ['not json', JSON.stringify({ kdp: [{ month: '2026-13', book: 'x', units: 1, royalties: 1, currency: 'USD' }] }), JSON.stringify({ kdp: [{ month: '2026-11', book: '<b>', units: 1, royalties: 1, currency: 'USD' }] }), JSON.stringify({ ads: [{ month: '2026-11', channel: 'Amazon Ads', spend: -1, sales: 0, orders: 0, currency: 'USD' }] }), JSON.stringify({ kdp: [{ month: '2026-11', book: 'x', units: 1.5, royalties: 1, currency: 'USD' }] })]) {
    assert.equal((await post(e, '/api/dashboard/manual', bad)).status, 400, bad);
  }
});

// ---------- the page's own arithmetic ----------

test('scorecard joins visits, clicks, Etsy orders by listing number, KDP and reviews', () => {
  const tracked = [{ key: 'rental', label: 'Rental book', kind: 'Book', path: '/books/rental/', etsy: '11' }, { key: 'bundle-x', label: 'X (bundle)', kind: 'Series', path: '/books/x/', etsy: '99' }];
  const snaps: Snapshots = {
    website: { meta: [], totals: [], referrers: [], countries: [], daily: [], pages: [{ path: '/books/rental', visits: 100 }], clicks: [{ book: 'rental', store: 'etsy', clicks: 8 }, { book: 'rental', store: 'amazon', clicks: 2 }] },
    etsy: { meta: [], totals: [], daily: [], listings: [], ordersDaily: [], sales: [{ listingId: 11, listing: 'Rental', orders: 3, items: 3, revenue: 11.97 }, { listingId: 55, listing: 'Old', orders: 1, items: 1, revenue: 2 }] },
  };
  const manual = parseManual({ kdp: [{ month: '2026-11', book: 'rental', units: 2, royalties: 6, currency: 'USD' }], reviews: [{ date: '2026-12-01', book: 'rental', channel: 'Amazon', count: 4, rating: 4.5 }] });
  const rows = scorecard(tracked, snaps, manual);
  assert.deepEqual(rows[0], { key: 'rental', label: 'Rental book', kind: 'Book', visits: 100, etsyClicks: 8, amazonClicks: 2, clickRate: 0.1, orders: 3, items: 3, revenue: 11.97, kdpUnits: 2, kdpRoyalties: 'US$6.00', reviews: 'Amazon 4.5★ (4)' });
  assert.equal(rows[1].visits, 0);
  assert.equal(rows[1].orders, 0);
  assert.equal(rows[2].label, 'Other Etsy listings');
  assert.equal(rows[2].orders, 1);
  // Without live Etsy orders the order columns are unknown, not 0.
  assert.equal(scorecard(tracked, { website: snaps.website }, EMPTY_MANUAL)[0].orders, null);
});

test('funnel is one unit and comparisons wait for enough days', () => {
  const tracked = [{ key: 'a', label: 'A', kind: 'Book', path: '/a/' }];
  const f = funnel(tracked, { website: { meta: [], totals: [{ metric: 'Visits', value: 200 }], referrers: [], countries: [], daily: [], pages: [{ path: '/a', visits: 40 }], clicks: [{ book: 'a', store: 'etsy', clicks: 5 }] }, etsy: { meta: [], totals: [{ metric: 'Orders', value: 2 }], daily: [], listings: [], sales: [], ordersDaily: [] } });
  assert.deepEqual(f.map((r) => r.value), [200, 40, 5, 2]);
  const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
  const short = Array.from({ length: 13 }, (_, i) => ({ date: day(i + 1), orders: 1 }));
  assert.equal(compareHistory(short, 'orders', 7), null);
  const ok = Array.from({ length: 14 }, (_, i) => ({ date: day(i + 1), orders: i < 7 ? 1 : 3 }));
  assert.deepEqual(compareHistory(ok, 'orders', 7), { now: 21, before: 7, days: 7 });
  assert.equal(changeText(21, 7), '+200%');
  assert.equal(changeText(2, 0), 'new');
  assert.equal(changeText(0, 0), '');
});

test('unknown stays unknown: no Pinterest numbers is null, not 0', () => {
  const social: SocialSnap = { meta: [], youtube: [], posts: [], daily: [{ date: '2026-12-20', instagramFollowers: 5, facebookFollowers: null, tiktokFollowers: null, youtubeSubscribers: null, pinterestFollowers: null, pinterestOutboundClicks: null }] };
  const v = socialView(social, periodOf(social, 28));
  assert.equal(v.totals.pinterestOutbound, null);
  const withPins = { ...social, daily: [{ ...social.daily[0], pinterestOutboundClicks: 0 }] };
  assert.equal(socialView(withPins, periodOf(withPins, 28)).totals.pinterestOutbound, 0);
});

test('money by month never mixes currencies', () => {
  const m = parseManual({ kdp: [{ month: '2026-12', book: 'a', units: 1, royalties: 5, currency: 'USD' }], ads: [{ month: '2026-12', channel: 'Amazon Ads', spend: 3, sales: 9, orders: 1, currency: 'USD' }], costs: [{ month: '2026-12', category: 'Etsy fees', amount: 1.5, currency: 'CAD' }] });
  const rows = moneyByMonth(m, new Map([['2026-12', 20]]));
  assert.deepEqual(rows.map((r) => [r.currency, r.etsy, r.kdp, r.ads, r.costs, r.net]), [['CAD', 20, 0, 0, 1.5, 18.5], ['USD', 0, 5, 3, 0, 2]]);
  assert.deepEqual(etsyByMonth([{ date: '2026-12-02', revenue: 1.5 }, { date: '2026-12-09', revenue: 2 }]).months.get('2026-12'), 3.5);
});

// ---------- social: YouTube and Pinterest ----------

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const recent = new Date(Date.now() - 5 * 86_400_000).toISOString();
const old = new Date(Date.now() - 200 * 86_400_000).toISOString();

function youtubeUpstream() {
  upstream['https://www.googleapis.com/youtube/v3/channels'] = (req) => {
    const u = new URL(req.url);
    assert.equal(u.searchParams.get('forHandle'), '@antz311');
    assert.equal(u.searchParams.get('key'), 'yt-key');
    return Response.json({ items: [{ statistics: { subscriberCount: '15' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] });
  };
  upstream['https://www.googleapis.com/youtube/v3/playlistItems'] = () =>
    Response.json({ items: [
      { contentDetails: { videoId: 'v1', videoPublishedAt: recent } },
      { contentDetails: { videoId: 'v0', videoPublishedAt: old } },
    ] });
  upstream['https://www.googleapis.com/youtube/v3/videos'] = (req) => {
    assert.equal(new URL(req.url).searchParams.get('id'), 'v1');
    return Response.json({ items: [{ id: 'v1', snippet: { title: 'Blue jackal' }, statistics: { viewCount: '40', likeCount: '3', commentCount: '1' } }] });
  };
}

function pinterestUpstream() {
  let tokenCalls = 0;
  upstream['https://api.pinterest.com/v5/oauth/token'] = async (req) => {
    tokenCalls++;
    assert.equal(req.headers.get('Authorization'), `Basic ${btoa('pin-app:pin-secret')}`);
    const form = new URLSearchParams(await req.text());
    if (form.get('grant_type') === 'authorization_code') {
      assert.equal(form.get('redirect_uri'), 'https://admin.logicmanse.ca/oauth/pinterest/callback');
      return Response.json({ access_token: 'pin-access-1', refresh_token: 'pin-refresh-1', expires_in: 2592000 });
    }
    assert.equal(form.get('refresh_token'), 'pin-refresh-0');
    return Response.json({ access_token: 'pin-access-2', expires_in: 2592000 });
  };
  const authed = (h: (req: Request) => Response) => (req: Request) => {
    assert.match(req.headers.get('Authorization') ?? '', /^Bearer pin-access-/);
    return h(req);
  };
  upstream['https://api.pinterest.com/v5/user_account/analytics/top_pins'] = authed(() =>
    Response.json({ pins: [{ pin_id: 'p1', metrics: { IMPRESSION: 120, ENGAGEMENT: 9 } }] }));
  upstream['https://api.pinterest.com/v5/user_account/analytics'] = authed(() =>
    Response.json({ all: { daily_metrics: [
      { date: '2026-12-19', data_status: 'READY', metrics: { OUTBOUND_CLICK: 2 } },
      { date: '2026-12-20', data_status: 'PROCESSING', metrics: { OUTBOUND_CLICK: 9 } },
    ] } }));
  upstream['https://api.pinterest.com/v5/user_account'] = authed(() => Response.json({ follower_count: 31 }));
  upstream['https://api.pinterest.com/v5/pins'] = authed(() =>
    Response.json({ items: [{ id: 'p1', created_at: recent, title: 'Leia pin' }, { id: 'p0', created_at: old }], bookmark: null }));
  return () => tokenCalls;
}

test('social: YouTube and Pinterest come back live in the snapshot shape', async () => {
  const e = { ...env(), YOUTUBE_API_KEY: 'yt-key', PINTEREST_APP_ID: 'pin-app', PINTEREST_APP_SECRET: 'pin-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('pinterest:refresh_token', 'pin-refresh-0');
  youtubeUpstream();
  const tokenCalls = pinterestUpstream();
  const res = await get(e, '/api/dashboard/social', await token());
  assert.equal(res.status, 200);
  const text = await res.text();
  for (const secret of ['yt-key', 'pin-secret', 'pin-access', 'pin-refresh']) assert.ok(!text.includes(secret), `${secret} not in the answer`);
  const body = JSON.parse(text) as { kind: string; live: string[]; daily: Record<string, unknown>[]; posts: Record<string, unknown>[] };
  assert.equal(body.kind, 'social');
  assert.deepEqual(body.live, ['YouTube', 'Pinterest']);
  assert.deepEqual(body.posts.map((p) => [p.network, p.impressions, p.interactions]), [['YouTube', 40, 4], ['Pinterest', 120, 9]]);
  assert.equal(body.posts[0].link, 'https://www.youtube.com/watch?v=v1');
  const t = body.daily.find((d) => d.date === today)!;
  assert.equal(t.youtubeSubscribers, 15);
  assert.equal(t.pinterestFollowers, 31);
  assert.equal(t.instagramFollowers, null);
  assert.equal(body.daily.find((d) => d.date === '2026-12-19')?.pinterestOutboundClicks, 2);
  assert.ok(!body.daily.some((d) => d.date === '2026-12-20' && d.pinterestOutboundClicks === 9), 'days still processing are left out');
  assert.equal(tokenCalls(), 1);
  assert.equal(kv.m.get('pinterest:access_token'), 'pin-access-2');
  assert.deepEqual(JSON.parse(kv.m.get('social:followers')!)[today], { youtubeSubscribers: 15, pinterestFollowers: 31 });
});

test('social: one network failing still shows the other; none set up is an error', async () => {
  const e = { ...env(), YOUTUBE_API_KEY: 'yt-key', PINTEREST_APP_ID: 'pin-app', PINTEREST_APP_SECRET: 'pin-secret' };
  (e.DASH_KV as unknown as FakeKV).m.set('pinterest:refresh_token', 'pin-refresh-0');
  pinterestUpstream();
  upstream['https://www.googleapis.com/youtube/v3/'] = () => Response.json({ error: { message: 'API key not valid' } }, { status: 400 });
  const res = await get(e, '/api/dashboard/social', await token());
  assert.equal(res.status, 200);
  const body = (await res.json()) as { live: string[]; meta: { label: string; value: string }[] };
  assert.deepEqual(body.live, ['Pinterest']);
  assert.match(body.meta.find((m) => m.label === 'Not live this time')!.value, /YouTube channel answered 400: API key not valid/);

  const none = await get(env(), '/api/dashboard/social', await token());
  assert.equal(none.status, 502);
  assert.match(await none.text(), /No social network is connected yet/);
});

test('Connect Pinterest: admin only, from the studio only, one-use state', async () => {
  const e = { ...env(), PINTEREST_APP_ID: 'pin-app', PINTEREST_APP_SECRET: 'pin-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  pinterestUpstream();
  const post = async (tok?: string, origin?: string) =>
    worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/pinterest', {
      method: 'POST',
      headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...(origin ? { Origin: origin } : {}) },
    }), e);
  assert.equal((await post(await token())).status, 403, 'no Origin');
  assert.equal((await post(await token(), 'https://evil.example')).status, 403);
  assert.equal((await post(undefined, 'https://admin.logicmanse.ca')).status, 401);
  assert.equal((await post(await token({ sub: 'stranger' }), 'https://admin.logicmanse.ca')).status, 403);
  const ok = await post(await token(), 'https://admin.logicmanse.ca');
  assert.equal(ok.status, 200);
  const url = new URL(((await ok.json()) as { url: string }).url);
  assert.equal(url.origin + url.pathname, 'https://www.pinterest.com/oauth/');
  assert.equal(url.searchParams.get('client_id'), 'pin-app');
  assert.equal(url.searchParams.get('scope'), 'user_accounts:read,pins:read,boards:read');
  const state = url.searchParams.get('state')!;
  assert.match(state, /^[a-f0-9]{64}$/);

  assert.equal((await get(e, `/oauth/pinterest/callback?code=c&state=${'0'.repeat(64)}`)).status, 400, 'unknown state');
  assert.equal((await get(e, `/oauth/pinterest/callback?code=c&state=${state}`, undefined, undefined, null)).status, 403, 'no Access');
  const back = await get(e, `/oauth/pinterest/callback?code=c&state=${state}`);
  assert.equal(back.status, 200);
  const html = await back.text();
  assert.match(html, /Pinterest is connected/);
  assert.ok(!html.includes('pin-access') && !html.includes('pin-refresh'));
  assert.equal(kv.m.get('pinterest:refresh_token'), 'pin-refresh-1');
  assert.equal((await get(e, `/oauth/pinterest/callback?code=c&state=${state}`)).status, 400, 'state is one-use');

  const bare = { ...env() };
  const notSet = await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/pinterest', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), bare);
  assert.equal(notSet.status, 400);
  assert.match(await notSet.text(), /Pinterest is not set up yet/);
});

// ---------- social: Facebook and Instagram (one Meta sign-in) ----------

function metaUpstream(pages = [{ id: 'page1', name: 'LogicManse', access_token: 'page-token' }]) {
  const G = 'https://graph.facebook.com/v25.0';
  upstream[`${G}/oauth/access_token`] = (req) => {
    const u = new URL(req.url);
    assert.equal(u.searchParams.get('client_secret'), 'meta-secret');
    if (u.searchParams.get('grant_type') === 'fb_exchange_token') {
      assert.equal(u.searchParams.get('fb_exchange_token'), 'short-user');
      return Response.json({ access_token: 'long-user', expires_in: 5184000 });
    }
    assert.equal(u.searchParams.get('code'), 'meta-code');
    assert.equal(u.searchParams.get('redirect_uri'), 'https://admin.logicmanse.ca/oauth/meta/callback');
    return Response.json({ access_token: 'short-user' });
  };
  upstream[`${G}/me/accounts`] = (req) => {
    assert.equal(req.headers.get('Authorization'), 'Bearer long-user');
    return Response.json({ data: pages });
  };
  const page = (h: (u: URL) => Response) => (req: Request) => {
    assert.equal(req.headers.get('Authorization'), 'Bearer page-token');
    return h(new URL(req.url));
  };
  upstream[`${G}/page1/posts`] = page((u) => {
    assert.match(u.searchParams.get('fields')!, /insights\.metric\(post_media_view,post_reactions_by_type_total,post_clicks\)/);
    return Response.json({ data: [{ id: 'page1_10', created_time: recent, message: 'New book!', permalink_url: 'https://www.facebook.com/page1/posts/10', status_type: 'added_video', shares: { count: 2 }, comments: { data: [], summary: { total_count: 5 } }, insights: { data: [
      { name: 'post_media_view', values: [{ value: 250 }] },
      { name: 'post_reactions_by_type_total', values: [{ value: { like: 4, love: 2 } }] },
      { name: 'post_clicks', values: [{ value: 3 }] },
    ] } }] });
  });
  upstream[`${G}/page1`] = page((u) => u.searchParams.get('fields') === 'followers_count'
    ? Response.json({ followers_count: 8 })
    : Response.json({ instagram_business_account: { id: 'ig1', followers_count: 18 } }));
  upstream[`${G}/ig1/media`] = page(() => Response.json({ data: [
    { id: 'm1', timestamp: recent, caption: 'Reel', permalink: 'https://www.instagram.com/reel/abc/', media_type: 'VIDEO', media_product_type: 'REELS', insights: { data: [{ name: 'views', values: [{ value: 900 }] }, { name: 'total_interactions', values: [{ value: 31 }] }] } },
    { id: 'm0', timestamp: old, caption: 'Old', permalink: 'https://www.instagram.com/p/old/', media_type: 'IMAGE', media_product_type: 'FEED' },
  ] }));
}

test('Connect Facebook and Instagram: keeps only the Page token and Page ID', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'meta-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  metaUpstream();
  const res = await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/meta', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), e);
  const url = new URL(((await res.json()) as { url: string }).url);
  assert.equal(url.origin + url.pathname, 'https://www.facebook.com/v25.0/dialog/oauth');
  assert.match(url.searchParams.get('scope')!, /read_insights/);
  const back = await get(e, `/oauth/meta/callback?code=meta-code&state=${url.searchParams.get('state')}`);
  assert.equal(back.status, 200);
  assert.match(await back.text(), /Facebook and Instagram is connected/);
  assert.equal(kv.m.get('meta:page_id'), 'page1');
  assert.equal(kv.m.get('meta:access_token'), 'page-token');
  assert.ok(![...kv.m.values()].some((v) => v.includes('user')), 'user tokens are not kept');

  const cfg = { ...e, META_CONFIG_ID: 'cfg1' };
  const r2 = await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/meta', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), cfg);
  const u2 = new URL(((await r2.json()) as { url: string }).url);
  assert.equal(u2.searchParams.get('config_id'), 'cfg1');
  assert.equal(u2.searchParams.get('scope'), null);
});

test('Connect Facebook: several Pages need FACEBOOK_PAGE_ID', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'meta-secret' };
  metaUpstream([{ id: 'page1', name: 'A', access_token: 'page-token' }, { id: 'page2', name: 'B', access_token: 'other' }]);
  const start = async (x: Env) => new URL(((await (await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/meta', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), x)).json()) as { url: string }).url).searchParams.get('state');
  const bad = await get(e, `/oauth/meta/callback?code=meta-code&state=${await start(e)}`);
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /2 Facebook Pages/);
  const e2 = { ...e, FACEBOOK_PAGE_ID: 'page1' };
  assert.equal((await get(e2, `/oauth/meta/callback?code=meta-code&state=${await start(e2)}`)).status, 200);
  assert.equal((e2.DASH_KV as unknown as FakeKV).m.get('meta:access_token'), 'page-token');
});

test('social: Facebook and Instagram posts and followers', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'meta-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('meta:page_id', 'page1');
  kv.m.set('meta:access_token', 'page-token');
  metaUpstream();
  upstream['https://graph.facebook.com/v25.0/'] = async (req) => {
    assert.equal(req.method, 'POST');
    const batch = JSON.parse(new URLSearchParams(await req.text()).get('batch')!) as { relative_url: string }[];
    return Response.json(batch.map((b) =>
      b.relative_url === 'm1/insights?metric=ig_reels_video_view_total_time' ? { code: 200, body: JSON.stringify({ data: [{ name: 'ig_reels_video_view_total_time', values: [{ value: 1_800_000 }] }] }) }
      : b.relative_url === 'page1_10/insights?metric=post_video_view_time' ? { code: 200, body: JSON.stringify({ data: [{ name: 'post_video_view_time', values: [{ value: 600_000 }] }] }) }
      : { code: 400, body: '{}' }));
  };
  const res = await get(e, '/api/dashboard/social', await token());
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.ok(!text.includes('page-token') && !text.includes('meta-secret'));
  assert.deepEqual((JSON.parse(text).posts as { network: string; watchMinutes: number | null }[]).map((p) => [p.network, p.watchMinutes]), [['Facebook', 10], ['Instagram', 30]]);
  const body = JSON.parse(text) as { live: string[]; posts: Record<string, unknown>[]; daily: Record<string, unknown>[] };
  assert.deepEqual(body.live, ['Facebook', 'Instagram']);
  assert.deepEqual(body.posts.map((p) => [p.network, p.format, p.impressions, p.interactions]), [['Facebook', 'Video', 250, 16], ['Instagram', 'Reel', 900, 31]]);
  const t = body.daily.find((d) => d.date === today)!;
  assert.equal(t.facebookFollowers, 8);
  assert.equal(t.instagramFollowers, 18);
});

test('social: many posts are all read, within the Worker limit on outside requests', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'meta-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('meta:page_id', 'page1');
  kv.m.set('meta:access_token', 'page-token');
  metaUpstream();
  const G = 'https://graph.facebook.com/v25.0';
  const N = 90;
  const paged = (make: (i: number) => object) => (req: Request) => {
    const u = new URL(req.url);
    const from = Number(u.searchParams.get('after') ?? 0);
    const to = Math.min(N, from + Number(u.searchParams.get('limit')));
    return Response.json({ data: Array.from({ length: to - from }, (_, i) => make(from + i)), paging: { cursors: { after: String(to) }, ...(to < N ? { next: 'more' } : {}) } });
  };
  upstream[`${G}/page1/posts`] = paged((i) => ({ id: `page1_${i}`, created_time: recent, permalink_url: `https://www.facebook.com/p/${i}`, status_type: 'added_video', comments: { summary: { total_count: 0 } }, insights: { data: [{ name: 'post_media_view', values: [{ value: 10 }] }] } }));
  upstream[`${G}/ig1/media`] = paged((i) => ({ id: `m${i}`, timestamp: recent, permalink: `https://www.instagram.com/reel/${i}/`, media_product_type: 'REELS', insights: { data: [{ name: 'views', values: [{ value: 7 }] }, { name: 'total_interactions', values: [{ value: 1 }] }] } }));
  const body = (await (await get(e, '/api/dashboard/social', await token())).json()) as { posts: { network: string; impressions: number }[]; meta: { label: string }[] };
  const views = (n: string) => body.posts.filter((p) => p.network === n).reduce((a, p) => a + p.impressions, 0);
  assert.equal(views('Facebook'), 900);
  assert.equal(views('Instagram'), 630);
  assert.ok(!body.meta.some((m) => m.label === 'Not complete this time'));
  assert.ok(calls.length < 25, `${calls.length} outside requests`);
});

test('social: unreadable post numbers use the last known ones, never 0, and say so', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'meta-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('meta:page_id', 'page1');
  kv.m.set('meta:access_token', 'page-token');
  metaUpstream();
  await get(e, '/api/dashboard/social', await token());
  // Meta now refuses the numbers, together and one by one; a new post was never read.
  const G = 'https://graph.facebook.com/v25.0';
  upstream[`${G}/page1/posts`] = (req) => /insights/.test(new URL(req.url).searchParams.get('fields')!)
    ? Response.json({ error: { message: 'Please reduce the amount of data' } }, { status: 500 })
    : Response.json({ data: [
      { id: 'page1_10', created_time: recent, permalink_url: 'https://www.facebook.com/page1/posts/10', status_type: 'added_video' },
      { id: 'page1_11', created_time: recent, permalink_url: 'https://www.facebook.com/page1/posts/11', status_type: 'added_video' },
    ] });
  const res = await get(e, '/api/dashboard/social?fresh=1', await token());
  const body = (await res.json()) as { posts: { network: string; impressions: number; interactions: number }[]; meta: { label: string; value: string }[] };
  assert.deepEqual(body.posts.filter((p) => p.network === 'Facebook').map((p) => [p.impressions, p.interactions]), [[250, 16]]);
  const note = body.meta.find((m) => m.label === 'Not complete this time')!.value;
  assert.match(note, /Facebook: 1 post shown with the last known numbers\./);
  assert.match(note, /Facebook: 1 post could not be read and is left out\./);
});

test('social: Facebook refusing comments keeps views and shares, and says so', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'meta-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('meta:page_id', 'page1');
  kv.m.set('meta:access_token', 'page-token');
  metaUpstream();
  const full = upstream['https://graph.facebook.com/v25.0/page1/posts'];
  upstream['https://graph.facebook.com/v25.0/page1/posts'] = async (req) => {
    if (/comments/.test(new URL(req.url).searchParams.get('fields')!)) return Response.json({ error: { message: 'Missing permission' } }, { status: 403 });
    const b = (await (await full(req)).json()) as { data: { comments?: unknown }[] };
    delete b.data[0].comments;
    return Response.json(b);
  };
  const body = (await (await get(e, '/api/dashboard/social', await token())).json()) as { posts: { network: string; impressions: number; interactions: number }[]; meta: { label: string; value: string }[] };
  assert.deepEqual(body.posts.filter((p) => p.network === 'Facebook').map((p) => [p.impressions, p.interactions]), [[250, 11]]);
  assert.match(body.meta.find((m) => m.label === 'Note')!.value, /not comments/);
  assert.ok(!body.meta.some((m) => m.label === 'Not complete this time'));
});

test('social: YouTube views per day come from the all-time totals kept each day', async () => {
  const e = { ...env(), YOUTUBE_API_KEY: 'yt-key' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('social:youtube-views', JSON.stringify({ '2026-01-01': 100, '2026-01-02': 130, '2026-01-03': 128 }));
  youtubeUpstream();
  upstream['https://www.googleapis.com/youtube/v3/channels'] = () => Response.json({ items: [{ statistics: { subscriberCount: '15', viewCount: '178' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] });
  const body = (await (await get(e, '/api/dashboard/social', await token())).json()) as { youtube: { date: string; views: number }[] };
  assert.deepEqual(body.youtube, [{ date: '2026-01-02', views: 30 }, { date: '2026-01-03', views: 0 }, { date: today, views: 50 }]);
  assert.equal(JSON.parse(kv.m.get('social:youtube-views')!)[today], 178);
});

test('the page carries YouTube views on from the last day of the file', () => {
  const day = (date: string, views: number) => ({ date, views });
  const file = { meta: [], daily: [], posts: [], youtube: [day('2026-01-01', 5), day('2026-01-02', 6)] };
  const live = { meta: [], daily: [], posts: [], youtube: [day('2026-01-02', 99), day('2026-01-03', 7)] };
  assert.deepEqual(mergeSocialLive(file, live, ['YouTube']).youtube, [day('2026-01-01', 5), day('2026-01-02', 6), day('2026-01-03', 7)]);
});

test('Connect Facebook: Meta own reason is shown when it refuses', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'wrong' };
  upstream['https://graph.facebook.com/v25.0/oauth/access_token'] = () =>
    Response.json({ error: { message: 'Error validating client secret.', type: 'OAuthException', code: 1 } }, { status: 400 });
  const res = await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/meta', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), e);
  const state = new URL(((await res.json()) as { url: string }).url).searchParams.get('state');
  const back = await get(e, `/oauth/meta/callback?code=c&state=${state}`);
  assert.equal(back.status, 400);
  const html = await back.text();
  assert.match(html, /Facebook sign-in answered 400: Error validating client secret\./);
  assert.ok(!html.includes('wrong'));
});

test('Connect Facebook: a Page granted through a business portfolio is found by its ID', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'meta-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  metaUpstream([]);
  upstream['https://graph.facebook.com/v25.0/debug_token'] = (req) => {
    assert.equal(new URL(req.url).searchParams.get('access_token'), 'meta-app|meta-secret');
    return Response.json({ data: { granular_scopes: [{ scope: 'pages_show_list', target_ids: ['123456789'] }, { scope: 'business_management' }] } });
  };
  upstream['https://graph.facebook.com/v25.0/123456789'] = (req) => {
    assert.equal(req.headers.get('Authorization'), 'Bearer long-user');
    return Response.json({ id: '123456789', name: 'LogicManse', access_token: 'page-token' });
  };
  const res = await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/meta', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), e);
  const state = new URL(((await res.json()) as { url: string }).url).searchParams.get('state');
  const back = await get(e, `/oauth/meta/callback?code=meta-code&state=${state}`);
  assert.equal(back.status, 200, await back.clone().text());
  assert.equal(kv.m.get('meta:page_id'), '123456789');
  assert.equal(kv.m.get('meta:access_token'), 'page-token');
});

test('Connect Facebook: a mismatched FACEBOOK_PAGE_ID falls back to the only granted Page', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'meta-secret', FACEBOOK_PAGE_ID: '61594783539838' };
  const kv = e.DASH_KV as unknown as FakeKV;
  metaUpstream([{ id: 'page9', name: 'Logicmanse Publications', access_token: 'page-token' }]);
  upstream['https://graph.facebook.com/v25.0/debug_token'] = () => Response.json({ data: { granular_scopes: [] } });
  upstream['https://graph.facebook.com/v25.0/61594783539838'] = () => Response.json({ error: { message: 'Unsupported get request.' } }, { status: 400 });
  upstream['https://graph.facebook.com/v25.0/me'] = () => Response.json({ id: 'user1' });
  const res = await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/meta', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), e);
  const state = new URL(((await res.json()) as { url: string }).url).searchParams.get('state');
  const back = await get(e, `/oauth/meta/callback?code=meta-code&state=${state}`);
  assert.equal(back.status, 200, await back.clone().text());
  assert.equal(kv.m.get('meta:page_id'), 'page9');
  assert.equal(kv.m.get('meta:access_token'), 'page-token');
});

function tiktokUpstream() {
  const nowSec = Math.floor(Date.now() / 1000);
  upstream['https://open.tiktokapis.com/v2/oauth/token/'] = async (req) => {
    assert.equal(req.headers.get('Authorization'), null, 'TikTok takes the key in the body');
    const f = new URLSearchParams(await req.text());
    assert.equal(f.get('client_key'), 'tt-key');
    assert.equal(f.get('client_secret'), 'tt-secret');
    if (f.get('grant_type') === 'authorization_code') {
      assert.equal(f.get('redirect_uri'), 'https://admin.logicmanse.ca/oauth/tiktok/callback');
      return Response.json({ access_token: 'tt-access', refresh_token: 'tt-refresh-1', expires_in: 86400, open_id: 'o1', scope: 'user.info.basic,user.info.stats,video.list' });
    }
    assert.equal(f.get('refresh_token'), 'tt-refresh-1');
    return Response.json({ access_token: 'tt-access-2', refresh_token: 'tt-refresh-2', expires_in: 86400 });
  };
  upstream['https://open.tiktokapis.com/v2/user/info/'] = (req) => {
    assert.ok(req.headers.get('Authorization')?.startsWith('Bearer tt-access'));
    return Response.json({ data: { user: { open_id: 'o1', display_name: 'LogicManse', follower_count: 42, video_count: 3 } }, error: { code: 'ok', message: '' } });
  };
  upstream['https://open.tiktokapis.com/v2/video/list/'] = async (req) => {
    assert.equal(req.method, 'POST');
    const b = (await req.json()) as { cursor?: number };
    if (!b.cursor) return Response.json({ data: { videos: [
      { id: 'v1', create_time: nowSec - 3 * 86400, share_url: 'https://www.tiktok.com/@logicmanse/video/v1', title: 'Leia colours', view_count: 500, like_count: 20, comment_count: 3, share_count: 2 },
    ], cursor: 1700000000000, has_more: true }, error: { code: 'ok' } });
    return Response.json({ data: { videos: [
      { id: 'v2', create_time: nowSec - 10 * 86400, share_url: 'javascript:alert(1)', video_description: 'Second', view_count: 40, like_count: 1, comment_count: 0, share_count: 0 },
      { id: 'v0', create_time: nowSec - 200 * 86400, share_url: 'https://www.tiktok.com/@logicmanse/video/v0', title: 'Old', view_count: 9, like_count: 0, comment_count: 0, share_count: 0 },
    ], cursor: 1600000000000, has_more: true }, error: { code: 'ok' } });
  };
}

test('Connect TikTok: client_key on the consent page, key in the body, refresh kept', async () => {
  const e = { ...env(), TIKTOK_CLIENT_KEY: 'tt-key', TIKTOK_CLIENT_SECRET: 'tt-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  tiktokUpstream();
  const res = await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/tiktok', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), e);
  const url = new URL(((await res.json()) as { url: string }).url);
  assert.equal(url.origin + url.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(url.searchParams.get('client_key'), 'tt-key');
  assert.equal(url.searchParams.get('client_id'), null);
  assert.equal(url.searchParams.get('scope'), 'user.info.basic,user.info.stats,video.list');
  const back = await get(e, `/oauth/tiktok/callback?code=tt-code&state=${url.searchParams.get('state')}`);
  assert.equal(back.status, 200, await back.clone().text());
  const html = await back.text();
  assert.match(html, /TikTok is connected/);
  assert.ok(!html.includes('tt-access') && !html.includes('tt-secret'));
  assert.equal(kv.m.get('tiktok:refresh_token'), 'tt-refresh-1');

  // A refused sign-in that answers 200 still shows TikTok's reason.
  upstream['https://open.tiktokapis.com/v2/oauth/token/'] = () => Response.json({ error: 'invalid_request', error_description: 'Redirect URI mismatch.', log_id: 'x' });
  const r2 = await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/tiktok', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), e);
  const s2 = new URL(((await r2.json()) as { url: string }).url).searchParams.get('state');
  const bad = await get(e, `/oauth/tiktok/callback?code=c&state=${s2}`);
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /TikTok sign-in was refused: Redirect URI mismatch\./);
});

test('social: TikTok followers and recent videos, renewed token kept', async () => {
  const e = { ...env(), TIKTOK_CLIENT_KEY: 'tt-key', TIKTOK_CLIENT_SECRET: 'tt-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('tiktok:refresh_token', 'tt-refresh-1');
  tiktokUpstream();
  const res = await get(e, '/api/dashboard/social', await token());
  assert.equal(res.status, 200, await res.clone().text());
  const text = await res.text();
  assert.ok(!text.includes('tt-access') && !text.includes('tt-secret'));
  const body = JSON.parse(text) as { live: string[]; posts: Record<string, unknown>[]; daily: Record<string, unknown>[] };
  assert.deepEqual(body.live, ['TikTok']);
  assert.deepEqual(body.posts.map((p) => [p.format, p.impressions, p.interactions, p.link]), [
    ['Video', 500, 25, 'https://www.tiktok.com/@logicmanse/video/v1'],
    ['Video', 40, 1, 'https://www.tiktok.com/'],
  ]);
  assert.equal(body.daily.find((d) => d.date === today)!.tiktokFollowers, 42);
  assert.equal(kv.m.get('tiktok:refresh_token'), 'tt-refresh-2', 'rotated refresh token is kept');
});

test('Connect Etsy: PKCE check code, tokens and the shop ID kept, nothing typed in', async () => {
  const e = { ...env(), ETSY_API_KEY: 'key', ETSY_SHARED_SECRET: 'secret', ETSY_SHOP_ID: '', ETSY_REFRESH_TOKEN: '' };
  const kv = e.DASH_KV as unknown as FakeKV;
  let challenge = '';
  upstream['https://api.etsy.com/v3/public/oauth/token'] = async (req) => {
    const f = new URLSearchParams(await req.text());
    if (f.get('grant_type') === 'authorization_code') {
      assert.equal(f.get('client_id'), 'key');
      assert.equal(f.get('redirect_uri'), 'https://admin.logicmanse.ca/oauth/etsy/callback');
      const v = f.get('code_verifier')!;
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
      const b = btoa(String.fromCharCode(...d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      assert.equal(b, challenge, 'verifier matches the challenge');
      return Response.json({ access_token: '777.etsy-access', refresh_token: '777.etsy-refresh', expires_in: 3600 });
    }
    return Response.json({ access_token: '777.etsy-access-2', refresh_token: '777.etsy-refresh-2', expires_in: 3600 });
  };
  upstream['https://openapi.etsy.com/v3/application/users/777/shops'] = (req) => {
    assert.equal(req.headers.get('x-api-key'), 'key:secret');
    return Response.json({ shop_id: 456, shop_name: 'LogicMansePublications' });
  };
  upstream['https://openapi.etsy.com/v3/application/shops/456/receipts'] = () =>
    Response.json({ results: [{ status: 'Paid', grandtotal: { amount: 500, divisor: 100, currency_code: 'CAD' } }] });
  const res = await worker.fetch(new Request('https://admin.logicmanse.ca/api/connect/etsy', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await accessToken(), Authorization: `Bearer ${await token()}`, Origin: 'https://admin.logicmanse.ca' },
  }), e);
  const url = new URL(((await res.json()) as { url: string }).url);
  assert.equal(url.origin + url.pathname, 'https://www.etsy.com/oauth/connect');
  assert.equal(url.searchParams.get('client_id'), 'key');
  assert.equal(url.searchParams.get('scope'), 'transactions_r shops_r');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  challenge = url.searchParams.get('code_challenge')!;
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
  const back = await get(e, `/oauth/etsy/callback?code=c&state=${url.searchParams.get('state')}`);
  assert.equal(back.status, 200, await back.clone().text());
  const html = await back.text();
  assert.match(html, /Etsy is connected/);
  assert.ok(!html.includes('etsy-access') && !html.includes('etsy-refresh'));
  assert.equal(kv.m.get('etsy:shop_id'), '456');
  assert.equal(kv.m.get('etsy:refresh_token'), '777.etsy-refresh');
  const stats = await get(e, '/api/dashboard/etsy', await token());
  assert.equal(stats.status, 200, await stats.clone().text());
  const body = (await stats.json()) as { totals: { metric: string; value: number }[] };
  assert.deepEqual(body.totals, [{ metric: 'Orders', value: 1 }, { metric: 'Revenue (CA$)', value: 5 }, { metric: 'Items sold', value: 0 }, { metric: 'Refunds (CA$)', value: 0 }]);
});

test('files: weekly snapshots saved in KV are served to the admin only, broken ones skipped', async () => {
  const e = env();
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('file:etsy', JSON.stringify({ kind: 'etsy', savedAt: '2026-12-22T12:12:00Z', meta: [], totals: [{ metric: 'Shop visits', value: 40 }], daily: [], listings: [] }));
  kv.m.set('file:website', '{not json');
  kv.m.set('file:freebies', JSON.stringify({ items: [] }));
  assert.equal((await get(e, '/api/dashboard/files')).status, 401, 'needs the admin sign-in');
  assert.equal((await get(e, '/api/dashboard/files', await token({ sub: 'stranger' }))).status, 403);
  const res = await get(e, '/api/dashboard/files', await token());
  assert.equal(res.status, 200);
  const body = (await res.json()) as { files: Record<string, { savedAt: string; totals: unknown[] }> };
  assert.deepEqual(Object.keys(body.files), ['etsy']);
  assert.equal(body.files.etsy.savedAt, '2026-12-22T12:12:00.000Z');
  assert.deepEqual(body.files.etsy.totals, [{ metric: 'Shop visits', value: 40 }]);
});

// ---------- executive summary (made-up numbers)

const sumTracked = [{ key: 'red', label: 'Red Book', kind: 'book', path: '/books/red/' }, { key: 'blue', label: 'Blue Book', kind: 'book', path: '/books/blue/' }];
const sumSite = (visits: number, red: number, clicks: number) => ({
  meta: [], totals: [{ metric: 'Visits', value: visits }], referrers: [{ source: 'Instagram', visits: 30 }, { source: 'Google search', visits: 9 }],
  pages: [{ path: '/', visits }, { path: '/books/red', visits: red }], countries: [], daily: [], clicks: clicks ? [{ book: 'red', store: 'etsy', clicks }] : [],
});
const sumEtsy = (orders: number, revenue = 0) => ({ meta: [], totals: [{ metric: 'Orders', value: orders }, { metric: 'Revenue (CA$)', value: revenue }], daily: [], listings: [], sales: [], ordersDaily: [] });
const sumPosts = (network: string, count: number, impressions: number) =>
  Array.from({ length: count }, (_, i) => ({ date: `2026-01-${String(20 + i).padStart(2, '0')}`, network, format: 'Video', impressions, interactions: 0, link: '', text: `${network} post #tag`, id: `${network}-${i}`, likes: null, comments: null }));
const sumOf = (snaps: Snapshots, manual = EMPTY_MANUAL, etsyOld = 0) => {
  const social = snaps.social ? socialView(snaps.social, periodOf(snaps.social, 28, '2026-01-28')) : null;
  return summarize({ snaps, social, prevSocial: null, manual, tracked: sumTracked, etsyOld, today: '2026-01-28' });
};

test('summary: nothing loaded gives no summary; missing numbers are named, never read as 0', () => {
  assert.equal(sumOf({}), null);
  const s = sumOf({ etsy: sumEtsy(0) }, EMPTY_MANUAL, 12)!;
  assert.match(s.conclusion, /Website numbers are missing/);
  assert.ok(!s.points.some((p) => p.title === 'Website' || p.title === 'Social media'));
  assert.match(s.unseen.join(';'), /Amazon sales.*Etsy shop visits of the last 12 days.*website visits.*social media/);
  assert.match(sumOf({ website: sumSite(100, 5, 0) })!.status.label, /Not enough|sales/);
});

test('summary: the conclusion names the first weak step', () => {
  const c = (visits: number, red: number, clicks: number, orders: number) => sumOf({ website: sumSite(visits, red, clicks), etsy: sumEtsy(orders) })!;
  assert.match(c(100, 50, 5, 0).conclusion, /main limit is visitors/);
  assert.match(c(100, 50, 5, 0).actions[0].why, /About 30 of 100 visits/);
  assert.match(c(1000, 100, 50, 0).conclusion, /only 10% go on to a book page/);
  assert.match(c(1000, 500, 5, 0).conclusion, /only 1% press Buy/);
  assert.match(c(1000, 500, 100, 0).conclusion, /stop at the shop, or buy on Amazon/);
  const good = c(1000, 500, 100, 7);
  assert.equal(good.status.tone, 'good');
  assert.match(good.conclusion, /Books are selling and no step stands out/);
});

test('summary: compares networks per post, and does not call an uncounted network weak', () => {
  const social = { meta: [], daily: [], youtube: [], posts: [...sumPosts('TikTok', 6, 300), ...sumPosts('Facebook', 6, 50), ...sumPosts('Pinterest', 6, 0)] };
  const s = sumOf({ website: sumSite(100, 5, 0), etsy: sumEtsy(0), social })!;
  assert.match(s.actions.map((a) => a.what).join(' '), /TikTok first, and spend less time on Facebook/);
  assert.match(s.unseen.join(';'), /Pinterest views/);
  assert.match(s.points.find((p) => p.title === 'Best post')!.text, /"TikTok post" on TikTok, 300 views/);
  assert.ok(s.actions.length <= 3);
});

test('summary: Amazon sales typed in count as sales', () => {
  const manual = { ...EMPTY_MANUAL, kdp: [{ month: '2025-12', book: 'red', units: 3, royalties: 9, currency: 'CAD' as const }] };
  const s = sumOf({ website: sumSite(1000, 500, 100), etsy: sumEtsy(0) }, manual)!;
  assert.equal(s.status.label, 'Selling');
  assert.match(s.points[0].text, /No Etsy orders in the last 30 days\. Amazon: 3 copies in 2025-12/);
  assert.ok(!s.unseen.some((u) => /Amazon/.test(u)));
});

// ---------- comments and replies ----------

const sendJson = (e: Env, path: string, body: unknown, tok?: string, origin: string | null = 'https://admin.logicmanse.ca') =>
  (async () =>
    worker.fetch(new Request(`https://admin.logicmanse.ca${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
        ...(origin ? { Origin: origin } : {}),
        'Cf-Access-Jwt-Assertion': await accessToken(),
      },
      body: JSON.stringify(body),
    }), e))();

function commentsUpstream() {
  const graph = 'https://graph.facebook.com/v25.0/';
  upstream[graph] = (req) => {
    const u = new URL(req.url);
    if (u.pathname.endsWith('/PAGE/posts'))
      return Response.json({
        data: [{
          id: 'PAGE_1', created_time: '2026-12-30T12:00:00+0000', message: 'Rental book', permalink_url: 'https://www.facebook.com/PAGE/posts/1',
          reactions: { summary: { total_count: 7 } },
          comments: {
            summary: { total_count: 2 },
            data: [{ id: 'C1', message: 'Is it for Canada?', created_time: '2026-12-31T10:00:00+0000', from: { id: 'U1', name: 'Sam' }, like_count: 1,
              comments: { data: [{ id: 'C1R', message: 'Yes!', created_time: '2026-12-31T11:00:00+0000', from: { id: 'PAGE', name: 'LogicManse' }, like_count: 0 }] } }],
          },
        }],
      });
    if (u.pathname.endsWith('/PAGE')) return Response.json({ instagram_business_account: { id: 'IG', username: 'logicmanse' } });
    if (u.pathname.endsWith('/IG/media'))
      return Response.json({ data: [{ id: 'M1', timestamp: new Date().toISOString(), caption: 'Hi', permalink: 'https://www.instagram.com/p/x/', like_count: 3, comments_count: 1,
        comments: { data: [{ id: 'IC1', text: 'Love it <b>', username: 'leia_fan', timestamp: new Date().toISOString(), like_count: 0 }] } }] });
    if (u.pathname.endsWith('/C1/comments') && req.method === 'POST') return Response.json({ id: 'NEW1' });
    return new Response('unexpected', { status: 599 });
  };
}

test('comments: read as the admin, from Facebook and Instagram, with replies and our own marked', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('meta:access_token', 'page-token');
  kv.m.set('meta:page_id', 'PAGE');
  commentsUpstream();
  assert.equal((await get(e, '/api/comments')).status, 401);
  const res = await get(e, '/api/comments', await token());
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.ok(!text.includes('page-token'));
  const body = JSON.parse(text) as { networks: { network: string; connected: boolean; canReply: boolean; note?: string; posts: any[] }[] };
  const fb = body.networks.find((n) => n.network === 'Facebook')!;
  assert.equal(fb.connected, true);
  assert.equal(fb.posts[0].likes, 7);
  assert.equal(fb.posts[0].comments[0].author, 'Sam');
  assert.equal(fb.posts[0].comments[0].replies[0].mine, true);
  const ig = body.networks.find((n) => n.network === 'Instagram')!;
  assert.equal(ig.posts[0].comments[0].text, 'Love it <b>', 'kept as plain text for the page to show as text');
  const yt = body.networks.find((n) => n.network === 'YouTube')!;
  assert.equal(yt.connected, false, 'no YouTube key in this test');
  // A second read in two minutes is served from the short cache.
  const before = calls.filter((c) => c.startsWith('https://graph.facebook.com/')).length;
  await get(e, '/api/comments', await token());
  assert.equal(calls.filter((c) => c.startsWith('https://graph.facebook.com/')).length, before);
});

test('comments: a network that refuses is explained, and the others still answer', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('meta:access_token', 'page-token');
  kv.m.set('meta:page_id', 'PAGE');
  upstream['https://graph.facebook.com/v25.0/'] = () => Response.json({ error: { message: '(#10) Requires pages_read_user_content permission' } }, { status: 403 });
  const body = (await (await get(e, '/api/comments', await token())).json()) as { networks: { network: string; note?: string; posts: unknown[] }[] };
  const fb = body.networks.find((n) => n.network === 'Facebook')!;
  assert.match(fb.note ?? '', /pages_read_user_content/);
  assert.match(fb.note ?? '', /Connect Facebook and Instagram again/);
  assert.equal(fb.posts.length, 0);
  assert.equal(body.networks.length, 3);
});

test('comments: a reply needs the studio page, the admin and a valid comment', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('meta:access_token', 'page-token');
  kv.m.set('meta:page_id', 'PAGE');
  commentsUpstream();
  const ok = { network: 'facebook', commentId: 'C1', text: 'Thank you!' };
  assert.equal((await sendJson(e, '/api/comments/reply', ok, await token(), 'https://evil.example')).status, 403);
  assert.equal((await sendJson(e, '/api/comments/reply', ok, await token(), null)).status, 403);
  assert.equal((await sendJson(e, '/api/comments/reply', ok, undefined)).status, 401);
  assert.equal((await sendJson(e, '/api/comments/reply', { ...ok, network: 'tiktok' }, await token())).status, 400);
  assert.equal((await sendJson(e, '/api/comments/reply', { ...ok, commentId: '../me' }, await token())).status, 400);
  assert.equal((await sendJson(e, '/api/comments/reply', { ...ok, text: '   ' }, await token())).status, 400);
  assert.equal((await sendJson(e, '/api/comments/reply', { ...ok, text: 'x'.repeat(1001) }, await token())).status, 400);
  assert.equal(calls.filter((c) => c.includes('/C1/comments')).length, 0, 'nothing was posted by a refused call');

  await get(e, '/api/comments', await token()); // fills the cache
  assert.ok(kv.m.has('cache:comments'));
  const res = await sendJson(e, '/api/comments/reply', ok, await token());
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.deepEqual(await res.json(), { id: 'NEW1' });
  assert.ok(!kv.m.has('cache:comments'), 'the next read is fresh');
  assert.equal((await get(e, '/api/comments', await token(), undefined, null as never)).status, 403, 'no Access sign-in, no answer');
});

test('comments: replying on YouTube says to connect first when there is no sign-in', async () => {
  const res = await sendJson(env(), '/api/comments/reply', { network: 'youtube', commentId: 'Ugx12345', text: 'Thanks' }, await token());
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /not connected yet|not set up/);
});

test('comments: the reply check', () => {
  assert.deepEqual(parseReply('{"network":"Instagram","commentId":"17890","text":" hi "}'), { network: 'instagram', commentId: '17890', text: 'hi' });
  assert.throws(() => parseReply('nope'), CommentError);
});

test('comments page: the feed is checked, joined to the posts and linked by address', () => {
  const feed = parseFeed({
    fetchedAt: '2026-12-31T12:00:00Z',
    networks: [
      { network: 'Facebook', connected: true, canReply: true, posts: [
        { id: 'PAGE_1', link: 'https://www.facebook.com/x', text: 'Rental', date: '2026-12-30T12:00:00Z', likes: 7, commentCount: 2,
          comments: [
            { id: 'C1', author: 'Sam', text: 'Hi', date: '2026-12-31T10:00:00Z', likes: 0, mine: false, replies: [] },
            { id: 'C2', author: 'LogicManse', text: 'Hello', date: '2026-12-31T10:00:00Z', likes: 0, mine: true, replies: [] },
            { id: 'C3', author: 'Pat', text: 'Q?', date: '2026-12-31T10:00:00Z', likes: 0, mine: false, replies: [{ id: 'C3R', author: 'LogicManse', text: 'A', date: '', likes: 0, mine: true }] },
            { nope: true },
          ] },
      ] },
      { network: 'Bluesky', posts: [] },
    ],
  });
  assert.equal(feed.networks.length, 1, 'an unknown network is dropped');
  const rows = joinPosts(feed, [
    { date: '2026-12-30', network: 'Facebook', format: 'Post', impressions: 90, interactions: 9, link: 'https://www.facebook.com/x', text: 'Rental', id: 'PAGE_1', likes: 7, comments: 1 },
    { date: '2026-12-29', network: 'TikTok', format: 'Video', impressions: 10, interactions: 2, link: 'https://www.tiktok.com/v', text: 'Clip', id: 'T1', likes: 1, comments: 3 },
    { date: '2026-12-28', network: 'Pinterest', format: 'Pin', impressions: 5, interactions: 1, link: '', text: 'Pin', id: 'P1', likes: null, comments: null },
    { date: '2026-12-01', network: 'Facebook', format: 'Post', impressions: 1, interactions: 0, link: '', text: 'No id', id: '', likes: null, comments: null },
  ]);
  assert.deepEqual(rows.map((r) => r.id), ['PAGE_1', 'T1', 'P1'], 'newest first; a post without an id cannot be opened');
  assert.equal(rows[0].comments, 2, 'the network count wins over an older snapshot count');
  assert.equal(rows[0].threads.length, 3);
  assert.equal(unanswered(rows[0]).length, 1, 'only Sam is waiting');
  assert.equal(rows[1].canRead, false);
  assert.equal(rows[2].comments, null, 'unknown stays unknown');
  assert.deepEqual(routeOf(hashFor('Facebook', 'PAGE_1')), { network: 'Facebook', id: 'PAGE_1' });
  assert.equal(routeOf('#comments'), null);
  assert.equal(routeOf('#comments/myspace/1'), null);
});

test('comments: a post that counts comments but returns none names the missing permission', async () => {
  const e = { ...env(), META_APP_ID: 'meta-app', META_APP_SECRET: 'meta-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('meta:access_token', 'page-token');
  kv.m.set('meta:page_id', 'PAGE');
  upstream['https://graph.facebook.com/v25.0/'] = (req) => {
    const u = new URL(req.url);
    if (u.pathname.endsWith('/debug_token')) return Response.json({ data: { scopes: ['pages_read_engagement', 'read_insights'] } });
    if (u.pathname.endsWith('/PAGE/posts'))
      return Response.json({ data: [{ id: 'PAGE_9', created_time: '2026-12-12T12:00:00+0000', message: 'Reel', reactions: { summary: { total_count: 1 } }, comments: { summary: { total_count: 1 }, data: [] } }] });
    return Response.json({ error: { message: 'unexpected' } }, { status: 400 });
  };
  const body = (await (await get(e, '/api/comments', await token())).json()) as { networks: { network: string; note?: string }[] };
  const fb = body.networks.find((n) => n.network === 'Facebook')!;
  assert.match(fb.note ?? '', /missing pages_read_user_content, pages_manage_engagement/);
});

test('watch hours: YouTube daily minutes plus reels and Facebook videos, unknown stays unknown', async () => {
  const { parseSnapshot } = await import('../../../src/lib/dashboard/data');
  const post = (network: string, date: string, watchMinutes: number | null) => ({ date, network, format: 'Video', impressions: 10, interactions: 1, link: 'https://example.com/', text: '', id: 'x', likes: null, comments: null, watchMinutes });
  const snap = parseSnapshot('social', {
    meta: [], daily: [], youtube: [],
    watch: [{ date: '2026-12-30', minutes: 90 }, { date: '2026-12-31', minutes: 30 }, { date: '2026-10-01', minutes: 999 }],
    posts: [post('Instagram', '2026-12-30', 45), post('Instagram', '2026-12-31', null), post('Facebook', '2026-12-29', 15), post('TikTok', '2026-12-30', null)],
  }) as any;
  const v = socialView(snap, { days: 7, from: '2026-12-26', to: '2027-01-01' });
  const by = Object.fromEntries(v.byNetwork.map((r: any) => [r.network, r.watchMinutes]));
  assert.equal(by.YouTube, 120);
  assert.equal(by.Instagram, 45);
  assert.equal(by.Facebook, 15);
  assert.equal(by.TikTok, null);
  assert.equal(v.totals.watchMinutes, 180);
  // A live answer with no watch rows keeps the file's.
  const merged = mergeSocialLive(snap, { ...snap, watch: [] }, ['YouTube']);
  assert.equal(merged.watch?.length, 3);
});

test('social: YouTube watch time comes from YouTube Analytics; a missing permission is a note', async () => {
  const e = { ...env(), YOUTUBE_API_KEY: 'yt-key', YOUTUBE_CLIENT_ID: 'yt-id', YOUTUBE_CLIENT_SECRET: 'yt-secret' };
  const kv = e.DASH_KV as unknown as FakeKV;
  kv.m.set('youtube:refresh_token', 'yt-refresh');
  kv.m.set('youtube:access_token', 'yt-access');
  youtubeUpstream();
  let scopeOk = false;
  upstream['https://youtubeanalytics.googleapis.com/v2/reports'] = (req) => {
    const u = new URL(req.url);
    assert.equal(u.searchParams.get('ids'), 'channel==MINE');
    assert.equal(u.searchParams.get('metrics'), 'estimatedMinutesWatched');
    assert.equal(req.headers.get('Authorization'), 'Bearer yt-access');
    return scopeOk ? Response.json({ rows: [['2026-12-30', 75], ['2026-12-31', 45]] }) : Response.json({ error: { message: 'Insufficient Permission' } }, { status: 403 });
  };
  let res = await get(e, '/api/dashboard/social?fresh=1', await token());
  let body = (await res.json()) as { watch: unknown[]; meta: { label: string; value: string }[] };
  assert.deepEqual(body.watch, []);
  assert.match(body.meta.map((m) => m.value).join(' '), /press Connect YouTube again and allow YouTube Analytics/);
  scopeOk = true;
  res = await get(e, '/api/dashboard/social?fresh=1', await token());
  body = (await res.json()) as { watch: unknown[]; meta: { label: string; value: string }[] };
  assert.deepEqual(body.watch, [{ date: '2026-12-30', minutes: 75 }, { date: '2026-12-31', minutes: 45 }]);
});

// ---------- last 48 hours ----------

import { gainOf, recordPulse } from '../src/recent';
import { parseRecent, changeLine } from '../../../src/lib/dashboard/recent';

test('last 48 hours: a post gains from its oldest kept snapshot, and too-fresh ones say nothing', () => {
  const now = new Date('2027-01-02T12:00:00Z');
  const h = (n: number) => now.getTime() - n * 3_600_000;
  const snaps: [number, number, number, number][] = [[h(30), 10, 1, 0], [h(5), 40, 2, 1]];
  assert.deepEqual(gainOf(snaps, { views: 100, likes: 5, comments: 2 }, now), { since: new Date(h(30)).toISOString(), views: 90, likes: 4, comments: 2 });
  assert.equal(gainOf([[h(0.1), 1, 1, 1]], { views: 5, likes: 1, comments: 1 }, now), null);
  assert.equal(gainOf(undefined, { views: 5, likes: 1, comments: 1 }, now), null);
  assert.equal(gainOf([[h(60), 1, 1, 1]], { views: 5, likes: 1, comments: 1 }, now), null, 'older than 48 hours is not a 48-hour gain');
  assert.equal(gainOf(snaps, { views: null, likes: 5, comments: null }, now)?.views, null, 'an unread counter stays unknown');
});

test('last 48 hours: snapshots are spaced, unread counters are not saved as 0, old ones dropped', async () => {
  const kv = new FakeKV();
  const e = { DASH_KV: kv as unknown as KVNamespace };
  const post = (over = {}) => ({ network: 'YouTube' as const, id: 'v1', date: '2027-01-01', impressions: 10, interactions: 0, likes: 1, comments: 0, format: 'Video', link: '', text: '', ...over });
  const t0 = new Date('2027-01-02T10:00:00Z');
  await recordPulse(e, [post()], t0);
  await recordPulse(e, [post({ impressions: 11 })], new Date(t0.getTime() + 5 * 60_000));
  await recordPulse(e, [post({ impressions: -1, interactions: -1 })], new Date(t0.getTime() + 3_600_000));
  let pulse = JSON.parse(kv.m.get('pulse:posts')!) as Record<string, unknown[]>;
  assert.equal(pulse['YouTube:v1'].length, 1);
  await recordPulse(e, [post({ impressions: 30 })], new Date(t0.getTime() + 2 * 3_600_000));
  await recordPulse(e, [post({ impressions: 99 })], new Date(t0.getTime() + 80 * 3_600_000));
  pulse = JSON.parse(kv.m.get('pulse:posts')!);
  assert.equal(pulse['YouTube:v1'].length, 1, 'snapshots older than 72 hours are dropped');
});

test('last 48 hours: the page check keeps a failed part as unavailable, never as zero', () => {
  const d = parseRecent({
    website: { error: 'Cloudflare answered 500.' },
    clicks: { total: 3, prevTotal: 0, rows: [{ store: 'etsy', book: 'leia', clicks: 3 }] },
    downloads: 'junk',
    etsy: { orders: 1, prevOrders: 2, revenue: 6.99, recent: [{ at: '2027-01-02T01:00:00Z', items: ['Leia'] }] },
    posts: { list: [{ network: 'YouTube', date: '2027-01-02', text: 'Hi', link: 'javascript:alert(1)', isNew: true, views: null, likes: 2, comments: 0, gain: null }] },
    limits: ['x'],
  });
  assert.deepEqual(d.website, { ok: false, reason: 'Cloudflare answered 500.' });
  assert.equal(d.downloads.ok, false);
  assert.equal(d.clicks.ok && d.clicks.data.total, 3);
  assert.equal(d.posts.ok && d.posts.data[0].link, '', 'only https links survive');
  assert.equal(d.posts.ok && d.posts.data[0].views, null, 'an unread view count stays unknown');
  assert.equal(parseRecent(null).website.ok, false);
  assert.match(changeLine(5, 0), /none/);
  assert.match(changeLine(12, 8), /up 4 \(50%\) from 8/);
});

test('last 48 hours: the endpoint answers the admin only, and one failing source does not sink the rest', async () => {
  const e = env();
  upstream['https://api.cloudflare.com/client/v4/graphql'] = async (req) => {
    const body = (await req.json()) as { query: string };
    if (body.query.includes('Recent(')) return Response.json({ data: { viewer: { accounts: [{ hours: [{ count: 9, sum: { visits: 5 }, dimensions: { datetimeHour: new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - 3_600_000).toISOString() } }], referrers: [{ sum: { visits: 5 }, dimensions: { refererHost: 'www.google.com' } }], pages: [{ sum: { visits: 5 }, dimensions: { requestPath: '/' } }] }] } } });
    return new Response('boom', { status: 500 });
  };
  assert.equal((await get(e, '/api/dashboard/recent')).status, 401);
  assert.equal((await get(e, '/api/dashboard/recent', await token({ sub: 'stranger' }))).status, 403);
  const res = await get(e, '/api/dashboard/recent', await token());
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Cache-Control') ?? '', /no-store/);
  const body = (await res.json()) as any;
  assert.equal(body.kind, 'recent');
  assert.equal(body.website.visits, 5);
  assert.equal(body.website.hourly.length, 48);
  assert.equal(body.website.referrers[0].source, 'Google search');
  assert.ok(body.clicks.error && body.downloads.error && body.etsy.error && body.posts.error, 'failed parts carry a reason, not zeros');
  assert.ok(Array.isArray(body.limits) && body.limits.length);
});
