// Cloudflare Access check. Access stands in front of admin.logicmanse.ca and
// lets through only the Google accounts on its allow list. Every request it
// lets through carries a signed Cf-Access-Jwt-Assertion header; checking that
// here means the Worker refuses anything that did not come through Access,
// even if a route or setting is ever changed by mistake. It fails closed:
// until ACCESS_TEAM_DOMAIN and ACCESS_AUD are set, nothing is served.

export type AccessEnv = { ACCESS_TEAM_DOMAIN: string; ACCESS_AUD: string };

export class AccessError extends Error {
  constructor(message: string, readonly status = 403) {
    super(message);
  }
}

const b64urlBytes = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const b64urlJson = <T>(s: string): T => JSON.parse(new TextDecoder().decode(b64urlBytes(s))) as T;

export async function requireAccess(request: Request, env: AccessEnv, now = Date.now() / 1000): Promise<{ email?: string }> {
  const team = (env.ACCESS_TEAM_DOMAIN || '').trim();
  if (!/^[a-z0-9-]{1,63}$/.test(team) || !/^[a-f0-9]{64}$/.test((env.ACCESS_AUD || '').trim())) {
    throw new AccessError('This site is not open yet: Cloudflare Access is not set up (ACCESS_TEAM_DOMAIN, ACCESS_AUD).', 503);
  }
  const issuer = `https://${team}.cloudflareaccess.com`;
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion') ?? '';
  const parts = jwt.split('.');
  if (parts.length !== 3) throw new AccessError('Sign in through Cloudflare Access first.');
  const [h, p, s] = parts;
  let header: { alg?: string; kid?: string };
  let payload: { aud?: string | string[]; iss?: string; exp?: number; nbf?: number; email?: string };
  try {
    header = b64urlJson(h);
    payload = b64urlJson(p);
  } catch {
    throw new AccessError('Malformed Access token.');
  }
  if (header.alg !== 'RS256' || !header.kid) throw new AccessError('Unexpected Access token type.');

  const res = await fetch(`${issuer}/cdn-cgi/access/certs`, { cf: { cacheTtl: 3600, cacheEverything: true } } as RequestInit);
  if (!res.ok) throw new AccessError('Could not fetch the Access keys.', 503);
  const { keys = [] } = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new AccessError('Access token signed with an unknown key.');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new AccessError('Access token signature is not valid.');

  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (payload.iss !== issuer || !auds.includes(env.ACCESS_AUD.trim())) throw new AccessError('Access token is for another application.');
  if (!payload.exp || payload.exp < now - 60) throw new AccessError('Access sign-in has expired. Reload the page.');
  if (payload.nbf && payload.nbf > now + 60) throw new AccessError('Access token is not valid yet.');
  return { email: payload.email };
}
