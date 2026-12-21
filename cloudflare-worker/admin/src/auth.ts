// Who may call this Worker: the Publisher's Studio admin, and nobody else.
//
// The studio signs in with Google through Firebase Auth. The page sends the
// Firebase ID token it holds; this Worker checks the token's signature
// against Google's published keys, checks it was issued for this project,
// is current, and comes from a verified Google sign-in. Then it asks
// Firestore, with that same token, for admins/{uid}: the rules let a user
// read only their own entry, so a 200 answer proves the caller is on the
// admin list that only the Firebase Console can edit.

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export type Caller = { uid: string };

export class AuthError extends Error {
  constructor(message: string, readonly status = 401) {
    super(message);
  }
}

const b64urlBytes = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const b64urlJson = <T>(s: string): T => JSON.parse(new TextDecoder().decode(b64urlBytes(s))) as T;

type JwtHeader = { alg?: string; kid?: string };
type JwtPayload = {
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
  email_verified?: boolean;
  firebase?: { sign_in_provider?: string };
};

async function googleKeys(): Promise<Record<string, JsonWebKey>> {
  // Google's keys change every few hours; let Cloudflare's cache keep them
  // for as long as Google's own Cache-Control allows.
  const res = await fetch(JWKS_URL, { cf: { cacheEverything: true } } as RequestInit);
  if (!res.ok) throw new AuthError('Could not fetch Google sign-in keys.', 503);
  const body = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
  return Object.fromEntries((body.keys ?? []).filter((k) => k.kid).map((k) => [k.kid as string, k]));
}

/** Verifies a Firebase ID token and returns its user. Throws AuthError. */
export async function verifyIdToken(token: string, projectId: string, now = Date.now() / 1000): Promise<Caller> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new AuthError('Malformed sign-in token.');
  const [h, p, s] = parts;
  let header: JwtHeader;
  let payload: JwtPayload;
  try {
    header = b64urlJson<JwtHeader>(h);
    payload = b64urlJson<JwtPayload>(p);
  } catch {
    throw new AuthError('Malformed sign-in token.');
  }
  if (header.alg !== 'RS256' || !header.kid) throw new AuthError('Unexpected sign-in token type.');

  const jwk = (await googleKeys())[header.kid];
  if (!jwk) throw new AuthError('Sign-in token signed with an unknown key.');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new AuthError('Sign-in token signature is not valid.');

  const skew = 60;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new AuthError('Sign-in token is for another project.');
  if (payload.aud !== projectId) throw new AuthError('Sign-in token is for another project.');
  if (!payload.sub || payload.sub.length > 128) throw new AuthError('Sign-in token has no user.');
  if (!payload.exp || payload.exp < now - skew) throw new AuthError('Sign-in has expired. Sign in again.');
  if (!payload.iat || payload.iat > now + skew) throw new AuthError('Sign-in token is not valid yet.');
  if (payload.auth_time && payload.auth_time > now + skew) throw new AuthError('Sign-in token is not valid yet.');
  if (payload.email_verified !== true || payload.firebase?.sign_in_provider !== 'google.com') {
    throw new AuthError('Only a verified Google sign-in can open the dashboard.', 403);
  }
  return { uid: payload.sub };
}

/** True only when Firestore says admins/{uid} exists, asked as that user. */
export async function isAdmin(token: string, uid: string, projectId: string): Promise<boolean> {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/admins/${encodeURIComponent(uid)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 200) return true;
  if (res.status === 404 || res.status === 403) return false;
  throw new AuthError(`Could not check admin access (Firestore ${res.status}).`, 503);
}

/** Reads the caller from the request, or throws AuthError. */
export async function requireAdmin(request: Request, projectId: string): Promise<Caller> {
  const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(request.headers.get('Authorization') ?? '');
  if (!m) throw new AuthError('Sign in to the studio first.');
  const caller = await verifyIdToken(m[1], projectId);
  if (!(await isAdmin(m[1], caller.uid, projectId))) throw new AuthError('This dashboard is private to the publisher.', 403);
  return caller;
}
