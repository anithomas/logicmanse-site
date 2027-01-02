/**
 * logicmanse-admin: serves https://admin.logicmanse.ca.
 *
 *   /                          the Publisher's Studio (built by
 *                              scripts/build-admin.mjs into ./public)
 *   /api/dashboard/website     live numbers for its Dashboard tab
 *   /api/dashboard/freebies
 *   /api/dashboard/etsy
 *   /api/dashboard/social      YouTube, Pinterest, Facebook, Instagram, TikTok (social.ts)
 *   /api/dashboard/recent      the "Last 48 hours" tab (recent.ts)

 *   GET  /api/comments         comments and replies on every network's recent posts
 *   POST /api/comments/reply   posts one reply (comments.ts)
 *   /api/dashboard/history     the day-by-day record of the key totals (history.ts)
 *   /api/dashboard/manual      GET / POST the numbers only the publisher can
 *                              supply: KDP, ad spend, costs, email, reviews, targets
 *   /api/dashboard/files       weekly snapshot files a scheduled run saved
 *                              in KV (file:<kind>), for the parts no API gives
 *   POST /api/connect/<net>    starts a network's one-time sign-in
 *   /oauth/<net>/callback      where that sign-in comes back (oauth.ts)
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
import { OAuthError, PROVIDERS, finishConnect, startConnect } from './oauth';
import { social, type SocialEnv } from './social';
import { hourlyPulse, recent } from './recent';
import { readHistory, recordHistory } from './history';
import { ManualError, readManual, saveManual } from './manual';
import { CommentError, KV_COMMENTS, comments, parseReply, sendReply } from './comments';

export interface Env extends CfEnv, EtsyEnv, AccessEnv, SocialEnv {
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
  social: (env: Env) => social(env),
  recent: (env: Env, fresh = false) => recent(env, fresh),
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

async function admin(request: Request, env: Env): Promise<Response | null> {
  try {
    await requireAdmin(request, env.FIREBASE_PROJECT_ID);
    return null;
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status);
    return json({ error: 'Could not check your sign-in.' }, 503);
  }
}

/** POST /api/connect/<network>: the network's consent page, for the admin only. */
async function connect(request: Request, env: Env, network: string): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  // A state-changing call: it must come from the studio page itself.
  if (request.headers.get('Origin') !== env.ADMIN_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);
  if (!(network in PROVIDERS)) return json({ error: 'Not found.' }, 404);
  const refused = await admin(request, env);
  if (refused) return refused;
  try {
    return json({ url: await startConnect(env, network) });
  } catch (err) {
    return json({ error: err instanceof OAuthError ? err.message : 'Could not start the sign-in.' }, 400);
  }
}

const page = (title: string, text: string, status = 200) =>
  withHeaders(
    new Response(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
        `<body style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1 style="font-size:1.4rem">${title}</h1><p>${text}</p><p><a href="/#dashboard">Back to the dashboard</a></p></body>`,
      { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" } },
    ),
  );

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** GET /oauth/<network>/callback: behind Cloudflare Access, spends the one-use state. */
async function callback(env: Env, network: string, url: URL): Promise<Response> {
  if (!(network in PROVIDERS)) return page('Not found', 'There is nothing here.', 404);
  try {
    const label = await finishConnect(env, network, url);
    await env.DASH_KV.delete('cache:social');
    await env.DASH_KV.delete(KV_COMMENTS);
    return page(`${label} is connected`, `The dashboard will show ${label} numbers the next time you press Get fresh numbers.`);
  } catch (err) {
    const msg = err instanceof OAuthError ? err.message : 'The sign-in could not be finished.';
    return page('Not connected', escapeHtml(msg), 400);
  }
}

const FILE_KINDS = ['website', 'etsy', 'freebies', 'social'] as const;
const MAX_FILE = 200_000;

/** The weekly snapshot files a scheduled run wrote straight into KV with the
    Cloudflare API, keyed file:<kind>. Each must be a JSON object with a
    savedAt time; the page checks every field again before using it. */
async function files(env: Env): Promise<Response> {
  const out: Record<string, unknown> = {};
  for (const kind of FILE_KINDS) {
    const raw = await env.DASH_KV.get(`file:${kind}`);
    if (!raw || raw.length > MAX_FILE) continue;
    try {
      const o = JSON.parse(raw) as Record<string, unknown>;
      if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
      const savedAt = typeof o.savedAt === 'string' && !Number.isNaN(Date.parse(o.savedAt)) ? new Date(o.savedAt).toISOString() : null;
      if (!savedAt) continue;
      out[kind] = { ...o, kind, savedAt };
    } catch {
      // A broken file is skipped; the dashboard keeps its last good copy.
    }
  }
  return json({ files: out });
}

/** GET /api/comments and POST /api/comments/reply, for the admin only. */
async function commentsApi(request: Request, env: Env, url: URL): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (url.pathname === '/api/comments') {
    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
    if (origin && origin !== env.ADMIN_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);
    const refused = await admin(request, env);
    if (refused) return refused;
    if (url.searchParams.get('fresh') !== '1') {
      const hit = await env.DASH_KV.get(KV_COMMENTS);
      if (hit) return json(JSON.parse(hit));
    }
    const body = { ...(await comments(env)), fetchedAt: new Date().toISOString() };
    // Kept only briefly: a new comment should show up within minutes.
    await env.DASH_KV.put(KV_COMMENTS, JSON.stringify(body), { expirationTtl: 120 });
    return json(body);
  }
  if (url.pathname === '/api/comments/reply') {
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    // A posting call: it must come from the studio page itself.
    if (origin !== env.ADMIN_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);
    const refused = await admin(request, env);
    if (refused) return refused;
    try {
      const raw = await request.text();
      if (raw.length > 4000) throw new CommentError('The reply is too long.');
      const sent = await sendReply(env, parseReply(raw));
      await env.DASH_KV.delete(KV_COMMENTS);
      return json(sent);
    } catch (err) {
      if (err instanceof CommentError) return json({ error: err.message }, err.status);
      return json({ error: 'Could not post the reply.' }, 502);
    }
  }
  return json({ error: 'Not found.' }, 404);
}

async function api(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/api/comments' || url.pathname.startsWith('/api/comments/')) return commentsApi(request, env, url);
  const c = /^\/api\/connect\/([a-z]+)$/.exec(url.pathname);
  if (c) return connect(request, env, c[1]);
  const m = /^\/api\/dashboard\/([a-z]+)$/.exec(url.pathname);
  if (m?.[1] === 'files') {
    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
    const origin = request.headers.get('Origin');
    if (origin && origin !== env.ADMIN_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);
    return (await admin(request, env)) ?? files(env);
  }
  if (m?.[1] === 'history') {
    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
    const origin = request.headers.get('Origin');
    if (origin && origin !== env.ADMIN_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);
    return (await admin(request, env)) ?? json({ history: await readHistory(env) });
  }
  if (m?.[1] === 'manual') {
    const origin = request.headers.get('Origin');
    if (request.method === 'GET') {
      if (origin && origin !== env.ADMIN_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);
      return (await admin(request, env)) ?? json({ manual: await readManual(env.DASH_KV) });
    }
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    // A saving call: it must come from the studio page itself.
    if (origin !== env.ADMIN_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);
    const refused = await admin(request, env);
    if (refused) return refused;
    try {
      return json({ manual: await saveManual(env.DASH_KV, await request.text()) });
    } catch (err) {
      return json({ error: err instanceof ManualError ? err.message : 'Could not save the numbers.' }, 400);
    }
  }
  if (!m || !(m[1] in SOURCES)) return json({ error: 'Not found.' }, 404);
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== env.ADMIN_ORIGIN) return json({ error: 'Not allowed from this site.' }, 403);

  const refused = await admin(request, env);
  if (refused) return refused;

  const source = m[1] as Source;
  const cacheKey = `cache:${source}`;
  const ttl = Math.max(60, Number(env.CACHE_SECONDS) || 900);
  if (url.searchParams.get('fresh') !== '1') {
    const hit = await env.DASH_KV.get(cacheKey);
    if (hit) return json(JSON.parse(hit));
  }
  try {
    const body = { ...(await SOURCES[source](env, url.searchParams.get('fresh') === '1')), fetchedAt: new Date().toISOString() };
    await env.DASH_KV.put(cacheKey, JSON.stringify(body), { expirationTtl: ttl });
    // The history is a bonus: a failure to save it never costs the numbers.
    await recordHistory(env, source, body).catch(() => undefined);
    return json(body);
  } catch (err) {
    // The message names the source and what failed, never a key.
    return json({ error: (err as Error).message || 'This source failed.' }, 502);
  }
}

export const HOURLY_CRON = '7 * * * *';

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
    const cb = /^\/oauth\/([a-z]+)\/callback$/.exec(url.pathname);
    if (cb && request.method === 'GET') return callback(env, cb[1], url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return withHeaders(new Response('Method not allowed', { status: 405 }));

    // The studio page itself is never cached; hashed scripts and styles may be.
    const res = await env.ASSETS.fetch(request);
    const html = (res.headers.get('Content-Type') ?? '').includes('text/html');
    return withHeaders(res, html ? { 'Cache-Control': 'no-store' } : {});
  },

  /** Daily: reads every source once, so the followers and the history of the
      key totals fill in even on days the dashboard isn't opened. */
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // Hourly: only the posts' counters, so the 48-hour tab can show gains.
    if (event.cron === HOURLY_CRON) {
      ctx.waitUntil(hourlyPulse(env).catch(() => undefined));
      return;
    }
    const ttl = Math.max(60, Number(env.CACHE_SECONDS) || 900);
    for (const source of (Object.keys(SOURCES) as Source[]).filter((s) => s !== 'recent')) {
      ctx.waitUntil(
        SOURCES[source](env)
          .then(async (body) => {
            await env.DASH_KV.put(`cache:${source}`, JSON.stringify({ ...body, fetchedAt: new Date().toISOString() }), { expirationTtl: ttl });
            await recordHistory(env, source, body);
          })
          .catch(() => undefined),
      );
    }
  },
};
