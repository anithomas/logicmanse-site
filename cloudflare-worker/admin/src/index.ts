/**
 * logicmanse-admin: serves https://admin.logicmanse.ca.
 *
 *   /                          the Publisher's Studio (built by
 *                              scripts/build-admin.mjs into ./public)
 *   /api/dashboard/website     live numbers for its Dashboard tab
 *   /api/dashboard/freebies
 *   /api/dashboard/etsy
 *
 * Two locks, both required:
 *  1. Cloudflare Access in front of the whole subdomain, Google sign-in,
 *     allow list of the publisher's own accounts (access.ts checks its
 *     signed header on every request, and refuses all until it is set up).
 *  2. For the numbers, the studio admin's Firebase sign-in, checked against
 *     Firestore's admins list (auth.ts), the same lock as the studio itself.
 *
 * Keys live only in this Worker's secrets, set by the publisher with
 * `wrangler secret put`, never in the page, this repository or a chat.
 */
import { AccessError, requireAccess, type AccessEnv } from './access';
import { AuthError, requireAdmin } from './auth';
import { freebies, website, type CfEnv } from './cloudflare';
import { etsy, type EtsyEnv } from './etsy';

export interface Env extends CfEnv, EtsyEnv, AccessEnv {
  ASSETS: Fetcher;
  FIREBASE_PROJECT_ID: string;
  ADMIN_ORIGIN: string;
  CACHE_SECONDS: string;
  FREEBIE_DAYS: string;
}

const SOURCES = {
  website: (env: Env) => website(env),
  freebies: (env: Env) => freebies(env, Math.min(30, Math.max(1, Number(env.FREEBIE_DAYS) || 14))),
  etsy: (env: Env) => etsy(env),
} as const;
type Source = keyof typeof SOURCES;

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function withHeaders(res: Response, extra: Record<string, string> = {}): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...extra })) out.headers.set(k, v);
  return out;
}

const json = (body: unknown, status = 200) =>
  withHeaders(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } }), {
    // Business numbers: never stored by a browser or a shared cache.
    'Cache-Control': 'no-store, private',
  });

async function api(request: Request, env: Env, url: URL): Promise<Response> {
  const m = /^\/api\/dashboard\/([a-z]+)$/.exec(url.pathname);
  if (!m || !(m[1] in SOURCES)) return json({ error: 'Not found.' }, 404);
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== env.ADMIN_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);

  try {
    await requireAdmin(request, env.FIREBASE_PROJECT_ID);
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status);
    return json({ error: 'Could not check your sign-in.' }, 503);
  }

  const source = m[1] as Source;
  const cacheKey = `cache:${source}`;
  const ttl = Math.max(60, Number(env.CACHE_SECONDS) || 900);
  if (url.searchParams.get('fresh') !== '1') {
    const hit = await env.DASH_KV.get(cacheKey);
    if (hit) return json(JSON.parse(hit));
  }
  try {
    const body = { ...(await SOURCES[source](env)), fetchedAt: new Date().toISOString() };
    await env.DASH_KV.put(cacheKey, JSON.stringify(body), { expirationTtl: ttl });
    return json(body);
  } catch (err) {
    // The message names the source and what failed, never a key.
    return json({ error: (err as Error).message || 'This source failed.' }, 502);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      await requireAccess(request, env);
    } catch (err) {
      const e = err instanceof AccessError ? err : new AccessError('Could not check your Access sign-in.', 503);
      return url.pathname.startsWith('/api/')
        ? json({ error: e.message }, e.status)
        : withHeaders(new Response(e.message, { status: e.status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }));
    }

    if (url.pathname.startsWith('/api/')) return api(request, env, url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return withHeaders(new Response('Method not allowed', { status: 405 }));

    // The studio page itself is never cached; hashed scripts and styles may be.
    const res = await env.ASSETS.fetch(request);
    const html = (res.headers.get('Content-Type') ?? '').includes('text/html');
    return withHeaders(res, html ? { 'Cache-Control': 'no-store' } : {});
  },
};
