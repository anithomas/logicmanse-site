// Email sign-ups from Hostinger Reach, counted per form. Only numbers leave
// this file: the contacts' names and addresses are never read into the answer.
//
// Hostinger's public API (https://developers.hostinger.com): every Reach form
// tags the contacts it captures with "form:<form name>", and the contacts list
// can be filtered by tag and reports meta.total, so one request per tag with
// per_page=1 gives that form's head count.

export type ReachEnv = {
  /** Secret: a Hostinger API token (`wrangler secret put HOSTINGER_API_TOKEN`). */
  HOSTINGER_API_TOKEN?: string;
  /** Not secret on its own: which Reach profile to count. */
  REACH_PROFILE_ID?: string;
};

export type Signups = {
  total: number;
  /** Counts by Reach's own status names (subscribed, confirmed, pending, unsubscribed). */
  byStatus: Record<string, number>;
  forms: { form: string; people: number }[];
  meta: { label: string; value: string }[];
};

const API = 'https://developers.hostinger.com/api/reach/v1/profiles';
const STATUSES = ['subscribed', 'confirmed', 'pending', 'unsubscribed'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function call(env: ReachEnv, path: string): Promise<unknown> {
  const res = await fetch(`${API}/${env.REACH_PROFILE_ID}/${path}`, {
    headers: { Authorization: `Bearer ${env.HOSTINGER_API_TOKEN}`, Accept: 'application/json' },
  });
  if (res.status === 401 || res.status === 403) throw new Error('Hostinger refused the API token. Make a new one and save it again as HOSTINGER_API_TOKEN.');
  if (!res.ok) throw new Error(`Hostinger Reach answered ${res.status}.`);
  return res.json();
}

/** meta.total of a contacts list filtered by `query`. */
async function count(env: ReachEnv, query: Record<string, string>): Promise<number> {
  const q = new URLSearchParams({ per_page: '1', ...query });
  const body = (await call(env, `contacts?${q}`)) as { meta?: { total?: unknown } };
  const n = body.meta?.total;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error('Hostinger Reach gave no contact total.');
  return n;
}

export async function signups(env: ReachEnv): Promise<Signups> {
  if (!env.HOSTINGER_API_TOKEN) throw new Error('Email sign-ups are not set up: save a Hostinger API token as HOSTINGER_API_TOKEN (docs/ADMIN_SUBDOMAIN.md).');
  if (!env.REACH_PROFILE_ID || !UUID.test(env.REACH_PROFILE_ID)) throw new Error('Email sign-ups are not set up: REACH_PROFILE_ID is missing or not a Reach profile ID.');

  const tagsBody = (await call(env, 'tags')) as unknown;
  const list = Array.isArray(tagsBody) ? tagsBody : ((tagsBody as { data?: unknown })?.data ?? []);
  const tags = (Array.isArray(list) ? list : [])
    .filter((t): t is { uuid: string; value: string } => !!t && typeof t === 'object' && typeof (t as { uuid?: unknown }).uuid === 'string' && typeof (t as { value?: unknown }).value === 'string')
    .filter((t) => UUID.test(t.uuid) && t.value.startsWith('form:'));

  const [total, statuses, forms] = await Promise.all([
    count(env, {}),
    Promise.all(STATUSES.map(async (s) => [s, await count(env, { subscription_status: s })] as const)),
    Promise.all(tags.map(async (t) => ({ form: t.value.slice(5).trim().slice(0, 120) || t.value, people: await count(env, { tag_uuid: t.uuid }) }))),
  ]);

  return {
    total,
    byStatus: Object.fromEntries(statuses),
    forms: forms.sort((a, b) => b.people - a.people || a.form.localeCompare(b.form)),
    meta: [{ label: 'Email sign-ups', value: 'Hostinger Reach API, counts only (no names or addresses are read)' }],
  };
}
