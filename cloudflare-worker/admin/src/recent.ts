// The "Last 48 hours" tab: what happened around a new video or post, against
// the 48 hours before it. Everything is read live, one section at a time, so
// a source that fails or lags says so instead of showing a made-up zero.
//
//   website    Cloudflare Web Analytics, visits per hour (the newest hour is still filling in)
//   clicks     Buy-button clicks at Cloudflare's edge, per store and book
//   downloads  Free files taken by people (not crawlers)
//   etsy       Orders from the Etsy API, listing names only (no buyer details).
//              Etsy has no API for shop visits or favourites.
//   posts      Each recent post's own counters, from social.ts. The networks
//              only give totals, so an hourly run saves them in KV (pulse:posts)
//              and a post's gain is its total now minus its total then.

import { buyClicks, freebies, graphql, referrerName, type CfEnv } from './cloudflare';
import { isSale, orderRevenue, receiptTime, receiptsSince, type EtsyEnv } from './etsy';
import { social, torontoDay, type Post, type SocialEnv } from './social';

type Cache = { CACHE_SECONDS?: string };
export type RecentEnv = CfEnv & EtsyEnv & SocialEnv & Cache;

const HOUR = 3_600_000;
export const WINDOW_HOURS = 48;
const KV_PULSE = 'pulse:posts';
const KV_SOCIAL = 'cache:social';
/** Snapshots older than this are dropped. */
const PULSE_KEEP_MS = 72 * HOUR;
/** A post older than this is no longer tracked. */
const PULSE_POST_DAYS = 14;
const MIN_GAP_MS = 20 * 60_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

type Snap = [t: number, views: number, likes: number, comments: number];
type Pulse = Record<string, Snap[]>;

const postKey = (p: Pick<Post, 'network' | 'id'>) => `${p.network}:${p.id}`;

/** Saves each recent post's counters, at most one snapshot every 20 minutes. Pure apart from KV. */
export async function recordPulse(env: { DASH_KV: KVNamespace }, posts: Post[], now = new Date()): Promise<void> {
  let pulse: Pulse = {};
  try {
    pulse = JSON.parse((await env.DASH_KV.get(KV_PULSE)) ?? '{}') as Pulse;
  } catch {
    pulse = {};
  }
  const t = now.getTime();
  const oldest = ymd(new Date(t - PULSE_POST_DAYS * 86_400_000));
  const live = new Set<string>();
  for (const p of posts) {
    if (!p.id || p.date < oldest) continue;
    const key = postKey(p);
    live.add(key);
    const list = (pulse[key] ??= []);
    const last = list[list.length - 1];
    // A counter the network could not read this time is not saved as 0.
    if (p.impressions < 0 && p.interactions < 0) continue;
    if (last && t - last[0] < MIN_GAP_MS) continue;
    list.push([t, Math.max(0, p.impressions), p.likes ?? 0, p.comments ?? 0]);
  }
  for (const key of Object.keys(pulse)) {
    pulse[key] = pulse[key].filter((s) => t - s[0] <= PULSE_KEEP_MS);
    if (!live.has(key) || !pulse[key].length) delete pulse[key];
  }
  await env.DASH_KV.put(KV_PULSE, JSON.stringify(pulse));
}

/** What a post gained since the oldest snapshot kept for it (at most 48 hours back). */
export function gainOf(snaps: Snap[] | undefined, now: { views: number | null; likes: number | null; comments: number | null }, at = new Date()) {
  if (!snaps?.length) return null;
  const base = snaps.find((s) => at.getTime() - s[0] <= WINDOW_HOURS * HOUR);
  if (!base || at.getTime() - base[0] < 30 * 60_000) return null;
  return {
    since: new Date(base[0]).toISOString(),
    views: now.views == null ? null : Math.max(0, now.views - base[1]),
    likes: now.likes == null ? null : Math.max(0, now.likes - base[2]),
    comments: now.comments == null ? null : Math.max(0, now.comments - base[3]),
  };
}

const failure = (err: unknown, what: string) => ({ error: (err as Error)?.message || `${what} could not be read.` });

// ---------------------------------------------------------------- website

const HOURS_QUERY = `
query Recent($account: string!, $site: string!, $from: Time!, $mid: Time!, $to: Time!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      hours: rumPageloadEventsAdaptiveGroups(limit: 120, orderBy: [datetimeHour_ASC], filter: { siteTag: $site, datetime_geq: $from, datetime_leq: $to }) {
        count
        sum { visits }
        dimensions { datetimeHour }
      }
      referrers: rumPageloadEventsAdaptiveGroups(limit: 40, orderBy: [sum_visits_DESC], filter: { siteTag: $site, datetime_geq: $mid, datetime_leq: $to }) {
        sum { visits }
        dimensions { refererHost }
      }
      pages: rumPageloadEventsAdaptiveGroups(limit: 10, orderBy: [sum_visits_DESC], filter: { siteTag: $site, datetime_geq: $mid, datetime_leq: $to }) {
        sum { visits }
        dimensions { requestPath }
      }
    }
  }
}`;

type RumOut = {
  viewer: {
    accounts: {
      hours: { count: number; sum: { visits: number }; dimensions: { datetimeHour: string } }[];
      referrers: { sum: { visits: number }; dimensions: { refererHost: string } }[];
      pages: { sum: { visits: number }; dimensions: { requestPath: string } }[];
    }[];
  };
};

export async function recentWebsite(env: CfEnv, now: Date) {
  if (!env.CF_ANALYTICS_API_TOKEN || !env.CF_ACCOUNT_ID || !env.CF_WEB_ANALYTICS_SITE_TAG) throw new Error('Website numbers are not set up yet.');
  const top = new Date(Math.floor(now.getTime() / HOUR) * HOUR);
  const mid = new Date(top.getTime() - (WINDOW_HOURS - 1) * HOUR);
  const from = new Date(mid.getTime() - WINDOW_HOURS * HOUR);
  const data = await graphql<RumOut>(env, HOURS_QUERY, {
    account: env.CF_ACCOUNT_ID,
    site: env.CF_WEB_ANALYTICS_SITE_TAG,
    from: from.toISOString(),
    mid: mid.toISOString(),
    to: now.toISOString(),
  });
  const a = data.viewer.accounts[0];
  if (!a) throw new Error('Cloudflare found no account for the website numbers.');
  const byHour = new Map(a.hours.map((r) => [new Date(r.dimensions.datetimeHour).getTime(), r]));
  const hourly = Array.from({ length: WINDOW_HOURS }, (_, i) => {
    const t = mid.getTime() + i * HOUR;
    return { t: new Date(t).toISOString(), visits: byHour.get(t)?.sum.visits ?? 0 };
  });
  let prevVisits = 0;
  let prevPageViews = 0;
  let pageViews = 0;
  for (const [t, r] of byHour) {
    if (t >= mid.getTime()) pageViews += r.count;
    else {
      prevVisits += r.sum.visits;
      prevPageViews += r.count;
    }
  }
  const refs = new Map<string, number>();
  for (const r of a.referrers) {
    const name = referrerName(r.dimensions.refererHost ?? '', env.SITE_HOST);
    refs.set(name, (refs.get(name) ?? 0) + r.sum.visits);
  }
  return {
    visits: hourly.reduce((s, h) => s + h.visits, 0),
    prevVisits,
    pageViews,
    prevPageViews,
    hourly,
    referrers: [...refs].map(([source, visits]) => ({ source, visits })).sort((x, y) => y.visits - x.visits).slice(0, 8),
    pages: a.pages.map((r) => ({ path: r.dimensions.requestPath || '/', visits: r.sum.visits })),
  };
}

// ---------------------------------------------------------------- clicks, downloads

async function recentClicks(env: CfEnv, now: Date) {
  if (!env.CF_ZONE_ID) throw new Error('Buy-click numbers are not set up yet (Cloudflare zone missing).');
  const mid = new Date(now.getTime() - WINDOW_HOURS * HOUR);
  const prevFrom = new Date(mid.getTime() - WINDOW_HOURS * HOUR);
  const [cur, prev] = await Promise.all([buyClicks(env, { since: mid, until: now }), buyClicks(env, { since: prevFrom, until: mid })]);
  return { total: cur.reduce((s, r) => s + r.clicks, 0), prevTotal: prev.reduce((s, r) => s + r.clicks, 0), rows: cur.slice(0, 10) };
}

async function recentDownloads(env: CfEnv, now: Date) {
  const mid = new Date(now.getTime() - WINDOW_HOURS * HOUR);
  const prevFrom = new Date(mid.getTime() - WINDOW_HOURS * HOUR);
  const [cur, prev] = await Promise.all([freebies(env, 2, { since: mid, until: now }), freebies(env, 2, { since: prevFrom, until: mid })]);
  const people = (f: typeof cur) => f.totals.find((t) => t.metric === 'People downloads')?.value ?? 0;
  return {
    total: people(cur),
    prevTotal: people(prev),
    items: cur.items.filter((i) => i.downloads > 0).map((i) => ({ freebie: i.freebie, downloads: i.downloads })).sort((a, b) => b.downloads - a.downloads),
  };
}

// ---------------------------------------------------------------- Etsy

async function recentEtsy(env: EtsyEnv, now: Date) {
  const cut = now.getTime() - WINDOW_HOURS * HOUR;
  const prevCut = cut - WINDOW_HOURS * HOUR;
  const receipts = (await receiptsSince(env, Math.floor(prevCut / 1000))).filter(isSale);
  const inWindow = receipts.filter((r) => receiptTime(r) * 1000 >= cut);
  let revenue = 0;
  for (const r of inWindow) revenue += orderRevenue(r)?.revenue ?? 0;
  return {
    orders: inWindow.length,
    prevOrders: receipts.length - inWindow.length,
    revenue: Math.round(revenue * 100) / 100,
    // Listing names and times only; nothing about the buyer.
    recent: inWindow
      .sort((a, b) => receiptTime(b) - receiptTime(a))
      .slice(0, 10)
      .map((r) => ({
        at: new Date(receiptTime(r) * 1000).toISOString(),
        items: (r.transactions ?? []).map((t) => String(t.title ?? 'Item').slice(0, 120)).slice(0, 4),
      })),
  };
}

// ---------------------------------------------------------------- posts

async function recentPosts(env: SocialEnv & Cache, now: Date, fresh: boolean) {
  let posts: Post[] | null = null;
  if (!fresh) {
    const hit = await env.DASH_KV.get(KV_SOCIAL);
    if (hit) posts = (JSON.parse(hit) as { posts?: Post[] }).posts ?? null;
  }
  if (!posts) {
    const body = { ...(await social(env, now)), fetchedAt: now.toISOString() };
    await env.DASH_KV.put(KV_SOCIAL, JSON.stringify(body), { expirationTtl: Math.max(60, Number(env.CACHE_SECONDS) || 900) });
    posts = body.posts;
  }
  await recordPulse(env, posts, now).catch(() => undefined);
  let pulse: Pulse = {};
  try {
    pulse = JSON.parse((await env.DASH_KV.get(KV_PULSE)) ?? '{}') as Pulse;
  } catch {
    pulse = {};
  }
  const since = ymd(new Date(now.getTime() - WINDOW_HOURS * HOUR));
  const week = ymd(new Date(now.getTime() - 7 * 86_400_000));
  const read = (v: number) => (v < 0 ? null : v);
  return posts
    .filter((p) => p.date >= week)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 30)
    .map((p) => {
      const views = read(p.impressions);
      return {
        network: p.network,
        format: p.format,
        date: p.date,
        text: p.text,
        link: p.link,
        isNew: p.date >= since,
        views,
        likes: p.likes,
        comments: p.comments,
        gain: gainOf(pulse[postKey(p)], { views, likes: p.likes, comments: p.comments }, now),
      };
    });
}

// ---------------------------------------------------------------- the whole tab

export async function recent(env: RecentEnv, fresh = false, now = new Date()) {
  const [website, clicks, downloads, etsy, posts] = await Promise.all([
    recentWebsite(env, now).catch((e) => failure(e, 'The website numbers')),
    recentClicks(env, now).catch((e) => failure(e, 'The buy-click numbers')),
    recentDownloads(env, now).catch((e) => failure(e, 'The download numbers')),
    recentEtsy(env, now).catch((e) => failure(e, 'The Etsy orders')),
    recentPosts(env, now, fresh).then((list) => ({ list })).catch((e) => failure(e, 'The social posts')),
  ]);
  return {
    kind: 'recent',
    windowHours: WINDOW_HOURS,
    today: torontoDay(now),
    website,
    clicks,
    downloads,
    etsy,
    posts,
    limits: [
      'Posts are dated by day, so "new" means posted in the last two or three days. A post\'s gain starts counting from the first hourly check after it goes live.',
      'Instagram, Facebook and Pinterest can be hours behind, and Pinterest often a day or two. YouTube and TikTok views are usually within the hour.',
      'The website\'s newest hour is still filling in. Cloudflare counts about 1 page load in 10 and multiplies by 10, so small numbers jump.',
      'Etsy does not share shop visits or favourites with apps, so only orders show here. Amazon sales are not available to us at all.',
    ],
  };
}

/** The hourly run: keeps the posts' counters so the tab can show what they gained. */
export async function hourlyPulse(env: SocialEnv & Cache, now = new Date()): Promise<void> {
  const body = { ...(await social(env, now)), fetchedAt: now.toISOString() };
  await env.DASH_KV.put(KV_SOCIAL, JSON.stringify(body), { expirationTtl: Math.max(60, Number(env.CACHE_SECONDS) || 900) });
  await recordPulse(env, body.posts, now);
}
