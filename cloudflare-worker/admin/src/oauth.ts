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
};

type Provider = {
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  clientId(env: OAuthEnv): string | undefined;
  clientSecret(env: OAuthEnv): string | undefined;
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
};

export const kvRefresh = (network: string) => `${network}:refresh_token`;
export const kvAccess = (network: string) => `${network}:access_token`;
const kvState = (state: string) => `oauth:state:${state}`;
const STATE_SECONDS = 600;

export const redirectUri = (env: OAuthEnv, network: string) => `${env.ADMIN_ORIGIN}/oauth/${network}/callback`;

export class OAuthError extends Error {}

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
  await env.DASH_KV.put(kvState(state), network, { expirationTtl: STATE_SECONDS });
  const url = new URL(p.authorizeUrl);
  url.searchParams.set('client_id', p.clientId(env)!);
  url.searchParams.set('redirect_uri', redirectUri(env, network));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', p.scope);
  url.searchParams.set('state', state);
  return url.toString();
}

type TokenAnswer = { access_token?: string; refresh_token?: string; expires_in?: number };

async function tokenCall(p: Provider, env: OAuthEnv, form: Record<string, string>): Promise<TokenAnswer> {
  const basic = btoa(`${p.clientId(env)}:${p.clientSecret(env)}`);
  const res = await fetch(p.tokenUrl, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
  if (!res.ok) throw new OAuthError(`${p.label} sign-in answered ${res.status}.`);
  return (await res.json()) as TokenAnswer;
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
  const owner = await env.DASH_KV.get(kvState(state));
  if (owner !== network) throw new OAuthError('This sign-in has expired or was already used. Start it again from the studio.');
  await env.DASH_KV.delete(kvState(state));
  if (!code) throw new OAuthError(`${p.label} sign-in was cancelled.`);
  await keep(env, network, await tokenCall(p, env, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(env, network) }));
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
