// One-time "Connect" sign-ins for networks whose APIs need OAuth, done from
// the studio itself so no command line or local script is needed.
//
//   POST /api/connect/<network>        (studio admin's Firebase sign-in)
//        -> { url }  the network's own consent page, with a one-use state
//   GET  /oauth/<network>/callback     (behind Cloudflare Access like the
//        rest of the subdomain) checks and spends the state, trades the code
//        for tokens and keeps them in KV. Tokens are never shown or logged.

export type OAuthEnv = {
  DASH_KV: KVNamespace;
  ADMIN_ORIGIN: string;
  PINTEREST_APP_ID?: string;
  PINTEREST_APP_SECRET?: string;
  META_APP_ID?: string;
  META_APP_SECRET?: string;
  /** Facebook Login for Business configuration, if the app uses one. */
  META_CONFIG_ID?: string;
  /** Which Facebook Page to read when the sign-in can see several. */
  FACEBOOK_PAGE_ID?: string;
  /** Google OAuth client for YouTube replies (separate from the read-only API key). */
  YOUTUBE_CLIENT_ID?: string;
  YOUTUBE_CLIENT_SECRET?: string;
  TIKTOK_CLIENT_KEY?: string;
  TIKTOK_CLIENT_SECRET?: string;
  ETSY_API_KEY?: string;
  ETSY_SHARED_SECRET?: string;
};

type Provider = {
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  clientId(env: OAuthEnv): string | undefined;
  clientSecret(env: OAuthEnv): string | undefined;
  /** The consent page's name for the app ID (TikTok calls it client_key). */
  clientIdParam?: string;
  /** TikTok wants the app ID and secret in the form body, not a Basic header. */
  credentialsInBody?: boolean;
  /** Extra consent-page parameters, if any. */
  extra?(env: OAuthEnv, url: URL): void;
  /** A network-specific code exchange that keeps what it needs itself. */
  finish?(env: OAuthEnv, code: string, verifier?: string): Promise<void>;
  /** Etsy requires PKCE: a one-use verifier kept with the state. */
  pkce?: boolean;
};

export const PROVIDERS: Record<string, Provider> = {
  pinterest: {
    label: 'Pinterest',
    authorizeUrl: 'https://www.pinterest.com/oauth/',
    tokenUrl: 'https://api.pinterest.com/v5/oauth/token',
    scope: 'user_accounts:read,pins:read,boards:read',
    clientId: (e) => e.PINTEREST_APP_ID,
    clientSecret: (e) => e.PINTEREST_APP_SECRET,
  },
  meta: {
    label: 'Facebook and Instagram',
    authorizeUrl: 'https://www.facebook.com/v25.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v25.0/oauth/access_token',
    scope: 'pages_show_list,pages_read_engagement,pages_read_user_content,pages_manage_engagement,read_insights,instagram_basic,instagram_manage_insights,instagram_manage_comments,business_management',
    clientId: (e) => e.META_APP_ID,
    clientSecret: (e) => e.META_APP_SECRET,
    extra: (e, url) => {
      // Facebook Login for Business names its permissions in a configuration.
      if (e.META_CONFIG_ID) {
        url.searchParams.delete('scope');
        url.searchParams.set('config_id', e.META_CONFIG_ID);
      }
    },
    finish: metaFinish,
  },
  youtube: {
    label: 'YouTube',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    // To read and reply to comments on the channel's own videos, and to read
    // the channel's own watch time (YouTube Analytics, read-only).
    scope: 'https://www.googleapis.com/auth/youtube.force-ssl https://www.googleapis.com/auth/yt-analytics.readonly',
    clientId: (e) => e.YOUTUBE_CLIENT_ID,
    clientSecret: (e) => e.YOUTUBE_CLIENT_SECRET,
    extra: (_e, url) => {
      // Google hands out a refresh token only for an offline consent.
      url.searchParams.set('access_type', 'offline');
      url.searchParams.set('prompt', 'consent');
      url.searchParams.set('include_granted_scopes', 'true');
    },
  },
  tiktok: {
    label: 'TikTok',
    authorizeUrl: 'https://www.tiktok.com/v2/auth/authorize/',
    tokenUrl: 'https://open.tiktokapis.com/v2/oauth/token/',
    scope: 'user.info.basic,user.info.stats,video.list',
    clientId: (e) => e.TIKTOK_CLIENT_KEY,
    clientSecret: (e) => e.TIKTOK_CLIENT_SECRET,
    clientIdParam: 'client_key',
    credentialsInBody: true,
  },
  etsy: {
    label: 'Etsy',
    authorizeUrl: 'https://www.etsy.com/oauth/connect',
    tokenUrl: 'https://api.etsy.com/v3/public/oauth/token',
    scope: 'transactions_r shops_r',
    clientId: (e) => e.ETSY_API_KEY,
    clientSecret: (e) => e.ETSY_SHARED_SECRET,
    pkce: true,
    finish: etsyFinish,
  },
};

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Etsy's sign-in: the code and the PKCE verifier become an hour-long access
    token and a 90-day refresh token (kept under the keys etsy.ts reads), and
    the shop's ID is looked up and kept so nothing has to be typed in. */
async function etsyFinish(env: OAuthEnv, code: string, verifier?: string): Promise<void> {
  if (!verifier) throw new OAuthError('This Etsy sign-in is missing its check code. Start it again from the studio.');
  const res = await fetch('https://api.etsy.com/v3/public/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: env.ETSY_API_KEY!, redirect_uri: redirectUri(env, 'etsy'), code, code_verifier: verifier }),
  });
  if (!res.ok) throw new OAuthError(`Etsy sign-in answered ${res.status}${await why(res)}.`);
  const t = (await res.json()) as TokenAnswer;
  if (!t.access_token || !t.refresh_token) throw new OAuthError('The Etsy sign-in gave no access.');
  const userId = t.access_token.split('.')[0];
  if (!/^\d+$/.test(userId)) throw new OAuthError('Etsy gave an access token in an unexpected form.');
  const shopRes = await fetch(`https://openapi.etsy.com/v3/application/users/${userId}/shops`, {
    headers: { 'x-api-key': `${env.ETSY_API_KEY}:${env.ETSY_SHARED_SECRET}`, Authorization: `Bearer ${t.access_token}` },
  });
  if (!shopRes.ok) throw new OAuthError(`Etsy shop lookup answered ${shopRes.status}${await why(shopRes)}.`);
  const shop = (await shopRes.json()) as { shop_id?: number; results?: { shop_id?: number }[] };
  const shopId = shop.shop_id ?? shop.results?.[0]?.shop_id;
  if (!shopId) throw new OAuthError('This Etsy account has no shop.');
  await env.DASH_KV.put('etsy:shop_id', String(shopId));
  await env.DASH_KV.put(kvRefresh('etsy'), t.refresh_token);
  await env.DASH_KV.put(kvAccess('etsy'), t.access_token, { expirationTtl: Math.max(60, (t.expires_in ?? 3600) - 300) });
}

export const GRAPH = 'https://graph.facebook.com/v25.0';

/** Facebook's sign-in: the code becomes a short user token, then a 60-day
    one, and from that the Page's own token, which does not expire. Only the
    Page token and the Page's ID are kept. */
async function metaFinish(env: OAuthEnv, code: string): Promise<void> {
  const q = (params: Record<string, string>) => {
    const u = new URL(`${GRAPH}/oauth/access_token`);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return u;
  };
  const call = async (u: URL, what: string) => {
    const res = await fetch(u);
    if (!res.ok) throw new OAuthError(`Facebook ${what} answered ${res.status}${await why(res)}.`);
    return (await res.json()) as Record<string, any>;
  };
  const short = await call(q({ client_id: env.META_APP_ID!, client_secret: env.META_APP_SECRET!, redirect_uri: redirectUri(env, 'meta'), code }), 'sign-in');
  const long = await call(q({ grant_type: 'fb_exchange_token', client_id: env.META_APP_ID!, client_secret: env.META_APP_SECRET!, fb_exchange_token: short.access_token }), 'long sign-in');
  const user = { headers: { Authorization: `Bearer ${long.access_token}` } };
  type PageRow = { id: string; name?: string; access_token?: string };

  // 1. Pages the person manages directly.
  const pagesUrl = new URL(`${GRAPH}/me/accounts`);
  pagesUrl.searchParams.set('fields', 'id,name,access_token');
  pagesUrl.searchParams.set('limit', '100');
  const res = await fetch(pagesUrl, user);
  if (!res.ok) throw new OAuthError(`Facebook Pages list answered ${res.status}${await why(res)}.`);
  const list: PageRow[] = (((await res.json()) as { data?: PageRow[] }).data ?? []).filter((p) => p.access_token);

  // 2. Facebook Login for Business can grant a Page held through a business
  //    portfolio without listing it above; the grant names it by ID.
  const ids = new Set<string>(env.FACEBOOK_PAGE_ID ? [env.FACEBOOK_PAGE_ID] : []);
  let granted: string[] = [];
  let pageError = '';
  if (!list.length || (env.FACEBOOK_PAGE_ID && !list.some((p) => p.id === env.FACEBOOK_PAGE_ID))) {
    const dbg = new URL(`${GRAPH}/debug_token`);
    dbg.searchParams.set('input_token', long.access_token);
    dbg.searchParams.set('access_token', `${env.META_APP_ID}|${env.META_APP_SECRET}`);
    const d = await fetch(dbg).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { data?: { granular_scopes?: { scope: string; target_ids?: string[] }[] } } | null;
    granted = (d?.data?.granular_scopes ?? []).map((g) => g.scope);
    for (const g of d?.data?.granular_scopes ?? []) {
      if (['pages_show_list', 'pages_read_engagement', 'read_insights'].includes(g.scope)) for (const id of g.target_ids ?? []) ids.add(String(id));
    }
    for (const id of ids) {
      if (list.some((p) => p.id === id) || !/^\d{5,25}$/.test(id)) continue;
      const r = await fetch(`${GRAPH}/${id}?fields=id,name,access_token`, user).catch(() => null);
      if (!r) continue;
      if (!r.ok) {
        pageError = `${r.status}${await why(r)}`;
        continue;
      }
      const one = (await r.json()) as PageRow;
      if (one?.access_token) list.push({ id: String(one.id), name: one.name, access_token: one.access_token });
      else pageError = 'Facebook gave the Page without a token for it';
    }
    const me = await fetch(`${GRAPH}/me?fields=id`, user).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { id?: string } | null;
    if (me?.id && env.FACEBOOK_PAGE_ID && me.id === env.FACEBOOK_PAGE_ID) {
      throw new OAuthError("You were signed in to Facebook as the LogicManse Page itself. On facebook.com, switch back to your own profile (your picture at the top right, then your name), then press Connect again.");
    }
  }

  // FACEBOOK_PAGE_ID may hold the Page's profile number from its web address,
  // which differs from its API ID; when the sign-in grants exactly one Page,
  // that Page is the one.
  const page = (env.FACEBOOK_PAGE_ID ? list.find((p) => p.id === env.FACEBOOK_PAGE_ID) : undefined) ?? (list.length === 1 ? list[0] : undefined);
  if (!page) {
    throw new OAuthError(
      list.length
        ? `The sign-in can see ${list.length} Facebook Pages (${list.map((p) => p.name || p.id).join(', ')}); connect again and tick only the LogicManse Page on Facebook's screen.`
        : `The sign-in gave no Facebook Page${ids.size ? ` (tried Page ${[...ids].join(', ')})` : ''}. ${pageError ? ` Asking for that Page answered ${pageError}.` : ''} Permissions Facebook granted: ${granted.length ? granted.join(', ') : 'none listed'}. Connect again and tick your LogicManse Page on Facebook's screen.`,
    );
  }
  await env.DASH_KV.put('meta:page_id', page.id);
  await env.DASH_KV.put(kvAccess('meta'), page.access_token!);
}

export const kvRefresh = (network: string) => `${network}:refresh_token`;
export const kvAccess = (network: string) => `${network}:access_token`;
const kvState = (state: string) => `oauth:state:${state}`;
const STATE_SECONDS = 600;

export const redirectUri = (env: OAuthEnv, network: string) => `${env.ADMIN_ORIGIN}/oauth/${network}/callback`;

export class OAuthError extends Error {}

/** The network's own short reason for a refusal (never a token: these
    answers carry only an error message), as ": reason", or "". */
const clip = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);

async function why(res: Response): Promise<string> {
  try {
    const b = (await res.json()) as { error?: { message?: string } | string; error_description?: string; message?: string };
    const msg = typeof b.error === 'object' ? b.error?.message : b.error_description ?? b.message ?? (typeof b.error === 'string' ? b.error : '');
    const clean = String(msg ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    return clean ? `: ${clean}` : '';
  } catch {
    return '';
  }
}

function configured(env: OAuthEnv, network: string): Provider {
  const p = PROVIDERS[network];
  if (!p) throw new OAuthError('Unknown network.');
  if (!p.clientId(env) || !p.clientSecret(env)) throw new OAuthError(`${p.label} is not set up yet: its app ID and secret are missing.`);
  return p;
}

/** Starts a sign-in: a random one-use state, kept ten minutes. */
export async function startConnect(env: OAuthEnv, network: string): Promise<string> {
  const p = configured(env, network);
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const state = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  const verifier = p.pkce ? b64url(crypto.getRandomValues(new Uint8Array(32))) : '';
  await env.DASH_KV.put(kvState(state), verifier ? `${network}|${verifier}` : network, { expirationTtl: STATE_SECONDS });
  const url = new URL(p.authorizeUrl);
  url.searchParams.set(p.clientIdParam ?? 'client_id', p.clientId(env)!);
  url.searchParams.set('redirect_uri', redirectUri(env, network));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', p.scope);
  url.searchParams.set('state', state);
  if (verifier) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    url.searchParams.set('code_challenge', b64url(digest));
    url.searchParams.set('code_challenge_method', 'S256');
  }
  p.extra?.(env, url);
  return url.toString();
}

type TokenAnswer = { access_token?: string; refresh_token?: string; expires_in?: number };

async function tokenCall(p: Provider, env: OAuthEnv, form: Record<string, string>): Promise<TokenAnswer> {
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const body = new URLSearchParams(form);
  if (p.credentialsInBody) {
    body.set('client_key', p.clientId(env)!);
    body.set('client_secret', p.clientSecret(env)!);
  } else {
    headers.Authorization = `Basic ${btoa(`${p.clientId(env)}:${p.clientSecret(env)}`)}`;
  }
  const res = await fetch(p.tokenUrl, { method: 'POST', headers, body });
  if (!res.ok) throw new OAuthError(`${p.label} sign-in answered ${res.status}${await why(res)}.`);
  const t = (await res.json()) as TokenAnswer & { error?: unknown; error_description?: string };
  // TikTok can refuse with a 200 and an error in the body.
  if (!t.access_token && t.error) {
    const msg = clip(t.error_description || (typeof t.error === 'string' ? t.error : ''));
    throw new OAuthError(`${p.label} sign-in was refused${msg ? `: ${msg}` : ''}.`);
  }
  return t;
}

async function keep(env: OAuthEnv, network: string, t: TokenAnswer) {
  if (!t.access_token) throw new OAuthError('The sign-in gave no access.');
  if (t.refresh_token) await env.DASH_KV.put(kvRefresh(network), t.refresh_token);
  // Keep the access token a few minutes less than it lasts.
  await env.DASH_KV.put(kvAccess(network), t.access_token, { expirationTtl: Math.max(60, (t.expires_in ?? 3600) - 300) });
}

/** Finishes a sign-in from the network's redirect back to this subdomain. */
export async function finishConnect(env: OAuthEnv, network: string, url: URL): Promise<string> {
  const p = configured(env, network);
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  if (!/^[a-f0-9]{64}$/.test(state)) throw new OAuthError('This sign-in link is not valid.');
  const [owner, verifier] = ((await env.DASH_KV.get(kvState(state))) ?? '').split('|');
  if (owner !== network) throw new OAuthError('This sign-in has expired or was already used. Start it again from the studio.');
  await env.DASH_KV.delete(kvState(state));
  if (!code) throw new OAuthError(`${p.label} sign-in was cancelled.`);
  if (p.finish) await p.finish(env, code, verifier);
  else await keep(env, network, await tokenCall(p, env, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(env, network) }));
  return p.label;
}

/** A working access token, renewed from the kept refresh token when needed. */
export async function accessTokenFor(env: OAuthEnv, network: string): Promise<string> {
  const cached = await env.DASH_KV.get(kvAccess(network));
  if (cached) return cached;
  const p = configured(env, network);
  const refresh = await env.DASH_KV.get(kvRefresh(network));
  if (!refresh) throw new OAuthError(`${p.label} is not connected yet. Press Connect ${p.label} in the studio.`);
  try {
    await keep(env, network, await tokenCall(p, env, { grant_type: 'refresh_token', refresh_token: refresh }));
  } catch (err) {
    throw new OAuthError(`${p.label} refused the saved sign-in; press Connect ${p.label} in the studio again. (${(err as Error).message})`);
  }
  return (await env.DASH_KV.get(kvAccess(network)))!;
}

export async function isConnected(env: OAuthEnv, network: string): Promise<boolean> {
  return !!(await env.DASH_KV.get(kvRefresh(network))) || !!(await env.DASH_KV.get(kvAccess(network)));
}
