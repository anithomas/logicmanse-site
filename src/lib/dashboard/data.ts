// Business dashboard data: the snapshot shapes, their validation, and the
// numbers worked out from them. Pure functions, no DOM and no Firebase, so
// they can be tested on their own (see data.test.ts).
//
// The snapshots live in Firestore's `dashboard` collection, readable and
// writable only by the admin (firebase/firestore.rules). Nothing in this
// public repository holds a business number.

import type { Manual } from './manual';

export const KINDS = ['website', 'etsy', 'freebies', 'social'] as const;
export type Kind = (typeof KINDS)[number];

export const NETWORKS = ['Instagram', 'Facebook', 'TikTok', 'YouTube', 'Pinterest'] as const;
export type Network = (typeof NETWORKS)[number];

export type Meta = { label: string; value: string };
export type MetricRow = { metric: string; value: number };

export type WebsiteSnap = {
  meta: Meta[];
  totals: MetricRow[];
  referrers: { source: string; visits: number }[];
  pages: { path: string; visits: number }[];
  countries: { country: string; visits: number }[];
  /** Visits and page views per day over the same 30 days (oldest first). */
  daily: { date: string; visits: number; pageViews: number }[];
  /** Buy-button clicks per book and store, last 30 days. */
  clicks: { book: string; store: string; clicks: number }[];
};
export type EtsySnap = {
  meta: Meta[];
  totals: MetricRow[];
  daily: { date: string; visits: number }[];
  listings: { listing: string; views: number; orders: number }[];
  /** Orders per listing, last 30 days, live from the Etsy API. */
  sales: { listingId: number | null; listing: string; orders: number; items: number; revenue: number }[];
  /** Orders and revenue per day, last 30 days, live from the Etsy API. */
  ordersDaily: { date: string; orders: number; revenue: number }[];
};
export type FreebiesSnap = {
  meta: Meta[];
  items: { freebie: string; delivery: string; downloads: number; crawlers: number }[];
  totals: MetricRow[];
};
export type SocialDay = {
  date: string;
  instagramFollowers: number | null;
  facebookFollowers: number | null;
  tiktokFollowers: number | null;
  youtubeSubscribers: number | null;
  pinterestFollowers: number | null;
  pinterestOutboundClicks: number | null;
};
export type Post = {
  date: string;
  network: string;
  format: string;
  impressions: number;
  interactions: number;
  link: string;
  text: string;
  /** The network's own ID for the post; '' in older files. */
  id: string;
  /** null where the network does not say (or the file predates this). */
  likes: number | null;
  comments: number | null;
  /** Minutes watched, all time (Instagram reels, Facebook videos); null where unknown. */
  watchMinutes?: number | null;
};
export type SocialSnap = {
  meta: Meta[];
  daily: SocialDay[];
  posts: Post[];
  youtube: { date: string; views: number }[];
  /** YouTube minutes watched per day (YouTube Analytics); absent in older files. */
  watch?: { date: string; minutes: number }[];
};

export type Snapshots = {
  website?: WebsiteSnap;
  etsy?: EtsySnap;
  freebies?: FreebiesSnap;
  social?: SocialSnap;
};

/** Largest snapshot accepted, in characters of JSON. Matches the rules. */
export const MAX_JSON = 400_000;
const MAX_ROWS = 5000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

class SnapshotError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function str(v: unknown, where: string, max = 500): string {
  if (v == null) return '';
  if (typeof v !== 'string' && typeof v !== 'number') throw new SnapshotError(`${where} should be text.`);
  return String(v).slice(0, max);
}

function num(v: unknown, where: string): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new SnapshotError(`${where} should be a number.`);
  return n;
}

function numOrNull(v: unknown, where: string): number | null {
  return v == null || v === '' ? null : num(v, where);
}

function date(v: unknown, where: string): string {
  const s = str(v, where, 10);
  if (!DATE.test(s)) throw new SnapshotError(`${where} should be a date like 2026-12-20.`);
  return s;
}

function rows<T>(o: Record<string, unknown>, key: string, kind: string, map: (r: Record<string, unknown>, at: string) => T, required = true): T[] {
  const v = o[key];
  if (v == null && !required) return [];
  if (!Array.isArray(v)) throw new SnapshotError(`The ${kind} file has no "${key}" list.`);
  if (v.length > MAX_ROWS) throw new SnapshotError(`The ${kind} file's "${key}" list is too long.`);
  return v.map((r, i) => {
    const at = `${kind} ${key} row ${i + 1}`;
    if (!isObj(r)) throw new SnapshotError(`${at} is not a record.`);
    return map(r, at);
  });
}

const metaOf = (o: Record<string, unknown>, kind: string) =>
  rows(o, 'meta', kind, (r, at) => ({ label: str(r.label, `${at} label`, 80), value: str(r.value, `${at} value`, 1000) }), false);

const totalsOf = (o: Record<string, unknown>, kind: string) =>
  rows(o, 'totals', kind, (r, at) => ({ metric: str(r.metric, `${at} metric`, 80), value: num(r.value, `${at} value`) }));

/** Which snapshot a parsed file is, from an explicit "kind" or its lists. */
export function detectKind(o: unknown): Kind | null {
  if (!isObj(o)) return null;
  if (typeof o.kind === 'string' && (KINDS as readonly string[]).includes(o.kind)) return o.kind as Kind;
  if ('posts' in o && 'daily' in o) return 'social';
  if ('referrers' in o || 'pages' in o) return 'website';
  if ('listings' in o) return 'etsy';
  if ('items' in o) return 'freebies';
  return null;
}

/** Checks a snapshot and returns a clean copy holding only known fields.
    Throws an Error whose message can be shown to the admin. */
export function parseSnapshot(kind: Kind, o: unknown): Snapshots[Kind] {
  if (!isObj(o)) throw new SnapshotError(`The ${kind} file is not a JSON object.`);
  switch (kind) {
    case 'website':
      return {
        meta: metaOf(o, kind),
        totals: totalsOf(o, kind),
        referrers: rows(o, 'referrers', kind, (r, at) => ({ source: str(r.source, `${at} source`, 120), visits: num(r.visits, `${at} visits`) })),
        pages: rows(o, 'pages', kind, (r, at) => ({ path: str(r.path, `${at} path`, 300), visits: num(r.visits, `${at} visits`) })),
        countries: rows(o, 'countries', kind, (r, at) => ({ country: str(r.country, `${at} country`, 80), visits: num(r.visits, `${at} visits`) }), false),
        daily: rows(o, 'daily', kind, (r, at) => ({
          date: date(r.date, `${at} date`),
          visits: num(r.visits, `${at} visits`),
          pageViews: numOrNull(r.pageViews, `${at} pageViews`) ?? 0,
        }), false).sort((a, b) => a.date.localeCompare(b.date)),
        clicks: rows(o, 'clicks', kind, (r, at) => ({ book: str(r.book, `${at} book`, 80), store: str(r.store, `${at} store`, 20), clicks: num(r.clicks, `${at} clicks`) }), false),
      } satisfies WebsiteSnap;
    case 'etsy':
      return {
        meta: metaOf(o, kind),
        totals: totalsOf(o, kind),
        daily: rows(o, 'daily', kind, (r, at) => ({ date: date(r.date, `${at} date`), visits: num(r.visits, `${at} visits`) })),
        listings: rows(o, 'listings', kind, (r, at) => ({
          listing: str(r.listing, `${at} listing`, 200),
          views: num(r.views, `${at} views`),
          orders: numOrNull(r.orders, `${at} orders`) ?? 0,
        })),
        sales: rows(o, 'sales', kind, (r, at) => ({
          listingId: numOrNull(r.listingId, `${at} listingId`),
          listing: str(r.listing, `${at} listing`, 200),
          orders: num(r.orders, `${at} orders`),
          items: numOrNull(r.items, `${at} items`) ?? 0,
          revenue: numOrNull(r.revenue, `${at} revenue`) ?? 0,
        }), false),
        ordersDaily: rows(o, 'ordersDaily', kind, (r, at) => ({
          date: date(r.date, `${at} date`),
          orders: num(r.orders, `${at} orders`),
          revenue: numOrNull(r.revenue, `${at} revenue`) ?? 0,
        }), false).sort((a, b) => a.date.localeCompare(b.date)),
      } satisfies EtsySnap;
    case 'freebies':
      return {
        meta: metaOf(o, kind),
        items: rows(o, 'items', kind, (r, at) => ({
          freebie: str(r.freebie, `${at} freebie`, 200),
          delivery: str(r.delivery, `${at} delivery`, 200),
          downloads: num(r.downloads, `${at} downloads`),
          crawlers: numOrNull(r.crawlers, `${at} crawlers`) ?? 0,
        })),
        totals: totalsOf(o, kind),
      } satisfies FreebiesSnap;
    case 'social':
      return {
        meta: metaOf(o, kind),
        daily: rows(o, 'daily', kind, (r, at) => ({
          date: date(r.date, `${at} date`),
          instagramFollowers: numOrNull(r.instagramFollowers, `${at} instagramFollowers`),
          facebookFollowers: numOrNull(r.facebookFollowers, `${at} facebookFollowers`),
          tiktokFollowers: numOrNull(r.tiktokFollowers, `${at} tiktokFollowers`),
          youtubeSubscribers: numOrNull(r.youtubeSubscribers, `${at} youtubeSubscribers`),
          pinterestFollowers: numOrNull(r.pinterestFollowers, `${at} pinterestFollowers`),
          pinterestOutboundClicks: numOrNull(r.pinterestOutboundClicks, `${at} pinterestOutboundClicks`),
        })).sort((a, b) => a.date.localeCompare(b.date)),
        posts: rows(o, 'posts', kind, (r, at) => ({
          date: date(r.date, `${at} date`),
          network: str(r.network, `${at} network`, 40),
          format: str(r.format, `${at} format`, 40),
          impressions: numOrNull(r.impressions, `${at} impressions`) ?? 0,
          interactions: numOrNull(r.interactions, `${at} interactions`) ?? 0,
          link: str(r.link, `${at} link`, 500),
          text: str(r.text, `${at} text`, 300),
          id: typeof r.id === 'string' && r.id.length <= 200 ? r.id : '',
          likes: numOrNull(r.likes, `${at} likes`),
          comments: numOrNull(r.comments, `${at} comments`),
          watchMinutes: numOrNull(r.watchMinutes, `${at} watchMinutes`),
        })),
        youtube: rows(o, 'youtube', kind, (r, at) => ({ date: date(r.date, `${at} date`), views: numOrNull(r.views, `${at} views`) ?? 0 }), false)
          .sort((a, b) => a.date.localeCompare(b.date)),
        watch: rows(o, 'watch', kind, (r, at) => ({ date: date(r.date, `${at} date`), minutes: numOrNull(r.minutes, `${at} minutes`) ?? 0 }), false)
          .sort((a, b) => a.date.localeCompare(b.date)),
      } satisfies SocialSnap;
  }
}

/** Reads a stored snapshot; null when it is missing or no longer valid. */
export function readStored(kind: Kind, json: unknown): Snapshots[Kind] | null {
  if (typeof json !== 'string' || json.length > MAX_JSON) return null;
  try {
    return parseSnapshot(kind, JSON.parse(json));
  } catch {
    return null;
  }
}

/** Only http(s) links are ever made clickable. */
export const safeLink = (s: string) => (/^https?:\/\//i.test(s) ? s : '');

// ---------------------------------------------------------------- period

export type Period = { from: string; to: string; days: number };

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The last `days` days of the social snapshot, ending on its newest day
    (not today, so a week-old snapshot never shows a week of empty days). */
export function periodOf(social: SocialSnap | undefined, days: number, today = new Date().toISOString().slice(0, 10)): Period {
  const dates = social ? [...social.daily.map((r) => r.date), ...social.posts.map((r) => r.date), ...social.youtube.map((r) => r.date)] : [];
  const to = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : today;
  return { from: addDays(to, -(days - 1)), to, days };
}

export const dayRange = (p: Period) => Array.from({ length: p.days }, (_, i) => addDays(p.from, i));

const inPeriod = (p: Period) => (r: { date: string }) => r.date >= p.from && r.date <= p.to;

// ---------------------------------------------------------------- calculations

const sum = <T>(xs: T[], f: (x: T) => number | null | undefined) => xs.reduce((a, x) => a + (f(x) || 0), 0);

export const metricOf = (rows: MetricRow[] | undefined, name: string) => rows?.find((r) => r.metric === name)?.value ?? null;

const FOLLOWER_COL: Record<Network, keyof SocialDay> = {
  Instagram: 'instagramFollowers',
  Facebook: 'facebookFollowers',
  TikTok: 'tiktokFollowers',
  YouTube: 'youtubeSubscribers',
  Pinterest: 'pinterestFollowers',
};

export type FollowerRow = { network: Network; followers: number | null; change: number | null };
export type NetworkRow = { network: Network; posts: number | null; impressions: number; interactions: number | null; followers: number | null; likes: number | null; comments: number | null; watchMinutes: number | null };
export type DayRow = { date: string; total: number } & Record<Network, number>;

export type SocialView = {
  period: Period;
  followers: FollowerRow[];
  followersByDay: { date: string; followers: number }[];
  byNetwork: NetworkRow[];
  byDay: DayRow[];
  totals: { impressions: number; interactions: number; followers: number; followerChange: number | null; pinterestOutbound: number | null; likes: number | null; comments: number | null; watchMinutes: number | null };
  topPosts: Post[];
};

/** Everything the social part of the page shows, for one period. Same
    rules as the Claude dashboard it replaces: YouTube impressions are the
    channel's daily video views, follower change is last minus first count. */
export function socialView(s: SocialSnap, period: Period): SocialView {
  const keep = inPeriod(period);
  const daily = s.daily.filter(keep);
  const posts = s.posts.filter(keep);
  const youtube = s.youtube.filter(keep);
  const watch = (s.watch ?? []).filter(keep);

  const followers: FollowerRow[] = NETWORKS.map((network) => {
    const vals = daily.map((r) => r[FOLLOWER_COL[network]] as number | null).filter((v): v is number => v != null);
    return { network, followers: vals.length ? vals[vals.length - 1] : null, change: vals.length ? vals[vals.length - 1] - vals[0] : null };
  });

  const last: Partial<Record<Network, number>> = {};
  const followersByDay = daily.map((r) => {
    for (const n of NETWORKS) {
      const v = r[FOLLOWER_COL[n]] as number | null;
      if (v != null) last[n] = v;
    }
    return { date: r.date, followers: sum([...NETWORKS], (n) => last[n]) };
  });

  const byNetwork: NetworkRow[] = NETWORKS.map((network) => {
    const p = posts.filter((r) => r.network === network);
    const f = followers.find((r) => r.network === network)?.followers ?? null;
    // Unknown stays unknown: a network that gives no like or comment counts shows "—".
    const likes = p.some((r) => r.likes != null) ? sum(p, (r) => r.likes) : null;
    const comments = p.some((r) => r.comments != null) ? sum(p, (r) => r.comments) : null;
    if (network === 'YouTube') {
      // Watch time is the channel's own daily minutes, like its views.
      const watchMinutes = watch.length ? sum(watch, (r) => r.minutes) : null;
      return { network, posts: p.length || null, impressions: sum(youtube, (r) => r.views), interactions: p.length ? sum(p, (r) => r.interactions) : null, followers: f, likes, comments, watchMinutes };
    }
    // Elsewhere: all-time minutes of the videos posted in the period.
    const watchMinutes = p.some((r) => r.watchMinutes != null) ? sum(p, (r) => r.watchMinutes ?? null) : null;
    return { network, posts: p.length, impressions: sum(p, (r) => r.impressions), interactions: sum(p, (r) => r.interactions), followers: f, likes, comments, watchMinutes };
  });

  const days = new Map<string, DayRow>();
  const day = (date: string) => {
    let r = days.get(date);
    if (!r) days.set(date, (r = { date, Instagram: 0, Facebook: 0, TikTok: 0, YouTube: 0, Pinterest: 0, total: 0 }));
    return r;
  };
  for (const p of posts) if (p.network !== 'YouTube' && (NETWORKS as readonly string[]).includes(p.network)) day(p.date)[p.network as Network] += p.impressions;
  for (const y of youtube) day(y.date).YouTube += y.views;
  const byDay = dayRange(period).map((d) => {
    const r = days.get(d) ?? { date: d, Instagram: 0, Facebook: 0, TikTok: 0, YouTube: 0, Pinterest: 0, total: 0 };
    return { ...r, total: sum([...NETWORKS], (n) => r[n]) };
  });

  return {
    period,
    followers,
    followersByDay,
    byNetwork,
    byDay,
    totals: {
      impressions: sum(byNetwork, (r) => r.impressions),
      interactions: sum(byNetwork, (r) => r.interactions),
      followers: sum(followers, (r) => r.followers),
      // Unknown stays unknown: no network with a change, or no Pinterest clicks
      // read at all, is "—" on the page, never a made-up 0.
      followerChange: followers.some((r) => r.change != null) ? sum(followers, (r) => r.change) : null,
      pinterestOutbound: daily.some((r) => r.pinterestOutboundClicks != null) ? sum(daily, (r) => r.pinterestOutboundClicks) : null,
      likes: byNetwork.some((r) => r.likes != null) ? sum(byNetwork, (r) => r.likes) : null,
      comments: byNetwork.some((r) => r.comments != null) ? sum(byNetwork, (r) => r.comments) : null,
      watchMinutes: byNetwork.some((r) => r.watchMinutes != null) ? sum(byNetwork, (r) => r.watchMinutes) : null,
    },
    topPosts: posts
      .slice()
      .sort((a, b) => b.interactions - a.interactions || b.impressions - a.impressions)
      .slice(0, 6),
  };
}

export type WeekCompare = { from: string; to: string; visits: number; pageViews: number; prevVisits: number; prevPageViews: number };

/** The last 7 days of the website's daily numbers against the 7 before,
    ending on the newest day it has. Null when fewer than 14 days are known,
    so a short file never shows a made-up drop. */
export function weekCompare(daily: WebsiteSnap['daily'] | undefined): WeekCompare | null {
  if (!daily?.length) return null;
  const to = daily.reduce((d, r) => (r.date > d ? r.date : d), '');
  const from = addDays(to, -6);
  const prevFrom = addDays(to, -13);
  const known = new Set(daily.map((r) => r.date));
  if (!known.has(prevFrom)) return null;
  const last = daily.filter((r) => r.date >= from && r.date <= to);
  const prev = daily.filter((r) => r.date >= prevFrom && r.date < from);
  return {
    from,
    to,
    visits: sum(last, (r) => r.visits),
    pageViews: sum(last, (r) => r.pageViews),
    prevVisits: sum(prev, (r) => r.visits),
    prevPageViews: sum(prev, (r) => r.pageViews),
  };
}

export type FunnelStep = { step: string; value: number | null };

/** Tracked pages (every book and series page the site lists), as the studio page hands them over. */
export type Tracked = { key?: string; label: string; kind: string; path: string; etsy?: string };

const slashless = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);

/** Visits per page, with and without a trailing slash treated as the same page. */
export function visitsByPath(w: WebsiteSnap | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of w?.pages ?? []) out.set(slashless(r.path), (out.get(slashless(r.path)) ?? 0) + r.visits);
  return out;
}

/** The funnel, in one unit: people on the website, then on a book or series
    page, then pressing a Buy button, then Etsy orders. Social reach is a
    different kind of number and has its own tile. Etsy orders can also come
    from people who found the shop on Etsy itself, so the last step can exceed
    the one before it. */
export function funnel(tracked: Tracked[], snaps: Snapshots): FunnelStep[] {
  const w = snaps.website;
  const byPath = visitsByPath(w);
  return [
    { step: 'Website visits', value: metricOf(w?.totals, 'Visits') },
    { step: 'On a book or series page', value: w ? sum(tracked, (t) => byPath.get(slashless(t.path))) : null },
    { step: 'Pressed a Buy button', value: w ? sum(w.clicks, (c) => c.clicks) : null },
    { step: 'Etsy orders', value: metricOf(snaps.etsy?.totals, 'Orders') },
  ];
}

// ---------------------------------------------------------------- per-title scorecard

export type ScoreRow = {
  key: string;
  label: string;
  kind: string;
  visits: number | null;
  etsyClicks: number | null;
  amazonClicks: number | null;
  /** Buy clicks per page visit; null when there are no visits to divide by. */
  clickRate: number | null;
  orders: number | null;
  items: number | null;
  revenue: number | null;
  /** From the monthly KDP numbers typed in: the newest month entered. */
  kdpUnits: number | null;
  kdpRoyalties: string;
  reviews: string;
};

const MONEY: Record<string, string> = { CAD: 'CA$', USD: 'US$', GBP: '£', EUR: '€', AUD: 'A$' };
export const money = (n: number, cur: string) => `${n < 0 ? '\u2212' : ''}${MONEY[cur] ?? `${cur} `}${Math.abs(n).toFixed(2)}`;

/** One row per book and series: its page visits, Buy clicks, Etsy orders
    and revenue, KDP royalties and reviews, joined by the book's key (clicks,
    KDP, reviews) or Etsy listing number (orders). Etsy sales on a listing
    that matches no title are gathered in one "Other Etsy listings" row. */
export function scorecard(tracked: Tracked[], snaps: Snapshots, manual: Manual): ScoreRow[] {
  const w = snaps.website;
  const byPath = visitsByPath(w);
  const clicks = new Map<string, { etsy: number; amazon: number }>();
  for (const c of w?.clicks ?? []) {
    const r = clicks.get(c.book) ?? { etsy: 0, amazon: 0 };
    if (c.store === 'etsy' || c.store === 'amazon') r[c.store] += c.clicks;
    clicks.set(c.book, r);
  }
  const sales = snaps.etsy?.sales;
  const kdpMonth = manual.kdp.reduce((m, r) => (r.month > m ? r.month : m), '');
  const used = new Set<number>();
  const rows: ScoreRow[] = tracked.map((t) => {
    const key = t.key ?? t.label;
    const c = clicks.get(key);
    const visits = w ? (byPath.get(slashless(t.path)) ?? 0) : null;
    const mine = t.etsy && sales ? sales.filter((x) => String(x.listingId) === t.etsy) : [];
    for (const x of mine) if (x.listingId != null) used.add(x.listingId);
    const kdp = manual.kdp.filter((r) => r.book === key && r.month === kdpMonth);
    const royalties = new Map<string, number>();
    for (const r of kdp) royalties.set(r.currency, (royalties.get(r.currency) ?? 0) + r.royalties);
    const rev = new Map<string, ScoreRow['reviews']>();
    for (const channel of ['Amazon', 'Etsy']) {
      const latestRow = manual.reviews.filter((r) => r.book === key && r.channel === channel).sort((a, b) => b.date.localeCompare(a.date))[0];
      if (latestRow) rev.set(channel, `${channel} ${latestRow.rating.toFixed(1)}★ (${latestRow.count})`);
    }
    const total = c ? c.etsy + c.amazon : 0;
    return {
      key,
      label: t.label,
      kind: t.kind,
      visits,
      etsyClicks: w ? (c?.etsy ?? 0) : null,
      amazonClicks: w ? (c?.amazon ?? 0) : null,
      clickRate: visits ? total / visits : null,
      orders: t.etsy && sales ? sum(mine, (x) => x.orders) : null,
      items: t.etsy && sales ? sum(mine, (x) => x.items) : null,
      revenue: t.etsy && sales ? Math.round(sum(mine, (x) => x.revenue) * 100) / 100 : null,
      kdpUnits: kdp.length ? sum(kdp, (r) => r.units) : null,
      kdpRoyalties: [...royalties].map(([cur, v]) => money(v, cur)).join(' + '),
      reviews: [...rev.values()].join(' · '),
    };
  });
  const rest = (sales ?? []).filter((x) => x.listingId == null || !used.has(x.listingId));
  if (rest.length) {
    rows.push({
      key: 'other-etsy', label: 'Other Etsy listings', kind: 'Etsy', visits: null, etsyClicks: null, amazonClicks: null, clickRate: null,
      orders: sum(rest, (x) => x.orders), items: sum(rest, (x) => x.items), revenue: Math.round(sum(rest, (x) => x.revenue) * 100) / 100,
      kdpUnits: null, kdpRoyalties: '', reviews: '',
    });
  }
  return rows;
}

// ---------------------------------------------------------------- history and comparisons

export type HistoryRow = {
  date: string;
  visits?: number;
  pageViews?: number;
  orders?: number;
  revenue?: number;
  clicks30?: number;
  downloads14?: number;
};

export type Compare = { now: number; before: number; days: number };

/** The last `days` days of one history column against the `days` before,
    ending on the newest day that column has. Null until the history covers
    both periods, so a short record never shows a made-up change. */
export function compareHistory(history: HistoryRow[], key: 'visits' | 'pageViews' | 'orders' | 'revenue', days: number): Compare | null {
  const have = history.filter((r) => r[key] != null);
  if (!have.length) return null;
  const to = have.reduce((d, r) => (r.date > d ? r.date : d), '');
  const first = have.reduce((d, r) => (r.date < d ? r.date : d), to);
  if (first > addDays(to, -(2 * days - 1))) return null;
  const from = addDays(to, -(days - 1));
  const prevFrom = addDays(to, -(2 * days - 1));
  const now = sum(have.filter((r) => r.date >= from), (r) => r[key]);
  const before = sum(have.filter((r) => r.date >= prevFrom && r.date < from), (r) => r[key]);
  return { now, before, days };
}

/** Etsy revenue per calendar month in the history, and the first day it covers
    (a month the record only partly covers is flagged by the caller). */
export function etsyByMonth(history: HistoryRow[]): { months: Map<string, number>; firstDay: string | null } {
  const months = new Map<string, number>();
  let firstDay: string | null = null;
  for (const r of history) {
    if (r.revenue == null) continue;
    months.set(r.date.slice(0, 7), (months.get(r.date.slice(0, 7)) ?? 0) + r.revenue);
    if (!firstDay || r.date < firstDay) firstDay = r.date;
  }
  for (const [k, v] of months) months.set(k, Math.round(v * 100) / 100);
  return { months, firstDay };
}

/** Previous social period of the same length, ending the day before this one starts. */
export function previousPeriod(p: Period): Period {
  return { from: addDays(p.from, -p.days), to: addDays(p.from, -1), days: p.days };
}

/** A person-readable change: "+12%", "−8%", "new" (from nothing) or "" when both are zero. */
export function changeText(now: number, before: number): string {
  if (!before && !now) return '';
  if (!before) return 'new';
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? 'no change' : `${pct > 0 ? '+' : '\u2212'}${Math.abs(pct)}%`;
}

// ---------------------------------------------------------------- live numbers

/** Sources the live-numbers Worker can answer (cloudflare-worker/admin). */
export const LIVE_KINDS = ['website', 'freebies', 'etsy', 'social'] as const;
export type LiveKind = (typeof LIVE_KINDS)[number];

/** Lays live numbers over a loaded snapshot: a live total replaces the one
    with the same name, a live list replaces the stored list only when it
    has rows, and anything the live source can't give (Etsy shop visits,
    favourites, the daily chart) stays from the file. */
export function mergeLive<T extends { meta: Meta[]; totals: MetricRow[] }>(stored: T | undefined, live: T): T {
  if (!stored) return live;
  const out = { ...stored } as Record<string, unknown>;
  for (const [k, v] of Object.entries(live)) {
    if (k === 'meta' || k === 'totals') continue;
    if (Array.isArray(v) && v.length) out[k] = v;
  }
  const liveNames = new Set(live.totals.map((t) => t.metric));
  out.totals = [...live.totals, ...stored.totals.filter((t) => !liveNames.has(t.metric))];
  out.meta = [...live.meta, ...stored.meta.map((m) => ({ ...m, label: `${m.label} (file)` }))];
  return out as T;
}

/** Lays live social numbers over the loaded file, one network at a time:
    for each network that answered live, its posts replace the file's posts
    and its follower counts fill in the days they cover; every other
    network stays from the file. */
export function mergeSocialLive(stored: SocialSnap | undefined, live: SocialSnap, liveNetworks: readonly string[]): SocialSnap {
  const nets = new Set(liveNetworks.filter((n) => (NETWORKS as readonly string[]).includes(n)));
  const base: SocialSnap = stored ?? { meta: [], daily: [], posts: [], youtube: [] };
  const days = new Map(base.daily.map((r) => [r.date, { ...r }]));
  for (const r of live.daily) {
    const d = days.get(r.date) ?? { ...r, instagramFollowers: null, facebookFollowers: null, tiktokFollowers: null, youtubeSubscribers: null, pinterestFollowers: null, pinterestOutboundClicks: null };
    for (const [k, v] of Object.entries(r)) if (k !== 'date' && v != null) (d as Record<string, unknown>)[k] = v;
    days.set(r.date, d);
  }
  // The live source counts YouTube views per day only since it was set up;
  // it carries on from the file's last day.
  const lastFileDay = base.youtube.reduce((d, r) => (r.date > d ? r.date : d), '');
  return {
    meta: [...live.meta, ...base.meta.map((m) => ({ ...m, label: `${m.label} (file)` }))],
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    posts: [...base.posts.filter((p) => !nets.has(p.network)), ...live.posts.filter((p) => nets.has(p.network))],
    youtube: [...base.youtube, ...live.youtube.filter((r) => r.date > lastFileDay)].sort((a, b) => a.date.localeCompare(b.date)),
    watch: live.watch?.length ? live.watch : (base.watch ?? []),
  };
}
