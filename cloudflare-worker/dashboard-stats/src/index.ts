/**
 * logicmanse-dashboard-stats: live numbers for the business dashboard in
 * the Publisher's Studio (www.logicmanse.ca/admin/, Dashboard tab).
 *
 *   GET /api/dashboard/website    Cloudflare Web Analytics, last 30 days
 *   GET /api/dashboard/freebies   Cloudflare request analytics, last N days
 *   GET /api/dashboard/etsy       Etsy orders and revenue, last 30 days
 *
 * Every call must carry the studio admin's Firebase sign-in (see auth.ts).
 * Keys live only in this Worker's secrets, set by the publisher with
 * `wrangler secret put`, never in the page, this repository or a chat.
 * Answers are kept in KV for CACHE_SECONDS so a page reload doesn't call
 * every source again; `?fresh=1` skips that.
 */
import { AuthError, requireAdmin } from './auth';
import { freebies, website, type CfEnv } from './cloudflare';
import { etsy, type EtsyEnv } from './etsy';

export interface Env extends CfEnv, EtsyEnv {
  FIREBASE_PROJECT_ID: string;
  SITE_ORIGIN: string;
  CACHE_SECONDS: string;
  FREEBIE_DAYS: string;
}

const SOURCES = {
  website: (env: Env) => website(env),
  freebies: (env: Env) => freebies(env, Math.min(30, Math.max(1, Number(env.FREEBIE_DAYS) || 14))),
  etsy: (env: Env) => etsy(env),
} as const;
type Source = keyof typeof SOURCES;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // Business numbers: never stored by a browser or a shared cache.
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const m = /^\/api\/dashboard\/([a-z]+)$/.exec(url.pathname);
    if (!m || !(m[1] in SOURCES)) return json({ error: 'Not found.' }, 404);
    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);

    // Same-site only: the studio page calls this from its own origin.
    const origin = request.headers.get('Origin');
    if (origin && origin !== env.SITE_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);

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
  },
};
