// Tests for the dashboard Worker, run with fake sources (no network, no
// real keys):  npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { type Env } from '../src/index';
import { verifyIdToken, AuthError } from '../src/auth';
import { referrerName, isCrawler } from '../src/cloudflare';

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
    hits++;
    const body = (await req.json()) as { variables: Record<string, unknown> };
    assert.equal(req.headers.get('Authorization'), 'Bearer cf-token');
    assert.equal(body.variables.site, 'site');
    return Response.json({ data: { viewer: { accounts: [{
      total: [rum(190, 390)],
      www: [rum(180, 370)],
      referrers: [rum(150, 300, { refererHost: '' }), rum(20, 30, { refererHost: 'l.instagram.com' }), rum(5, 5, { refererHost: 'www.logicmanse.ca' }), rum(10, 10, { refererHost: 'www.google.ca' })],
      pages: [rum(110, 200, { requestPath: '/' })],
      countries: [rum(150, 300, { countryName: 'Canada' })],
    }] } } });
  };
  const tok = await token();
  const res = await get(e, '/api/dashboard/website', tok);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Cache-Control') ?? '', /no-store/);
  const body = (await res.json()) as { totals: { metric: string; value: number }[]; referrers: { source: string; visits: number }[] };
  assert.deepEqual(body.totals.map((t) => t.value), [190, 390, 180]);
  assert.deepEqual(body.referrers[0], { source: 'Direct (no referrer)', visits: 155 });
  assert.ok(body.referrers.some((r) => r.source === 'Instagram' && r.visits === 20));
  assert.ok(body.referrers.some((r) => r.source === 'Google search'));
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
  upstream['https://api.cloudflare.com/client/v4/graphql'] = () => Response.json({ data: { viewer: { zones: [{ rows: [
    row('www.logicmanse.ca', '/k.pdf', 200, 'Mozilla/5.0 (Linux; Android 14) Chrome/120', 1),
    row('www.logicmanse.ca', '/k.pdf', 200, 'Mozilla/5.0 (compatible; bingbot/2.0)', 4),
    row('downloads.logicmanse.ca', '/Leias_Color_Pack.pdf', 200, 'Mozilla/5.0 (Windows NT 10.0) Firefox/130', 2),
    row('downloads.logicmanse.ca', '/.env', 404, 'python-requests/2.31', 900),
    row('downloads.logicmanse.ca', '/wp-login.php', 404, '', 43),
  ] }] } } });
  const res = await get(e, '/api/dashboard/freebies', await token());
  const body = (await res.json()) as { items: { freebie: string; downloads: number; crawlers: number }[]; totals: { metric: string; value: number }[] };
  assert.deepEqual(body.items.find((i) => i.freebie === 'Kindergarten'), { freebie: 'Kindergarten', delivery: 'PDF', downloads: 1, crawlers: 4 });
  assert.equal(body.items.find((i) => i.freebie === 'Leias_Color_Pack.pdf')?.downloads, 2);
  assert.deepEqual(body.totals, [
    { metric: 'People downloads', value: 3 },
    { metric: 'All requests', value: 945 },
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
  assert.deepEqual(body.totals, [{ metric: 'Orders', value: 2 }, { metric: 'Revenue (CA$)', value: 6.98 }]);
  assert.equal(kv.m.get('etsy:refresh_token'), 'refresh-1');
  // When the hour-long access token is gone, the renewed refresh token is the one used.
  kv.m.delete('etsy:access_token');
  kv.m.delete('cache:etsy');
  await get(e, '/api/dashboard/etsy', await token());
  assert.equal(refreshes, 2);
});
