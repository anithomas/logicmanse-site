// Live social numbers, straight from each network's own API, in the same
// shape as the weekly social snapshot file (kind "social"). Only networks
// that are set up answer; the page keeps the file's numbers for the rest.
//
//   YouTube    YouTube Data API v3 with a read-only API key (YOUTUBE_API_KEY):
//              subscribers, and each recent video's views, likes and comments.
//              The channel's daily views chart still comes from the file.
//   Pinterest  Pinterest API v5 after "Connect Pinterest" in the studio:
//              followers, daily outbound clicks, and each recent pin's
//              impressions and engagements.
//   Facebook   Graph API with the Page's own token, after "Connect Facebook
//   Instagram  and Instagram": Page followers and each recent post's views
//              (post_media_view) and reactions; the linked Instagram
//              professional account's followers and each recent post's
//              views and total interactions. Stories aren't listed by the API.
//   TikTok     TikTok API v2 after "Connect TikTok": followers, and each
//              recent video's views, likes, comments and shares.
//
// Follower counts are also kept one row per day in KV, so the followers
// chart fills in by itself from the day a network is connected.

import { GRAPH, accessTokenFor, isConnected, type OAuthEnv } from './oauth';

export type SocialEnv = OAuthEnv & {
  YOUTUBE_API_KEY?: string;
  YOUTUBE_HANDLE?: string;
};

type Network = 'Instagram' | 'Facebook' | 'TikTok' | 'YouTube' | 'Pinterest';
type FollowerKey = 'instagramFollowers' | 'facebookFollowers' | 'tiktokFollowers' | 'youtubeSubscribers' | 'pinterestFollowers';

export type Post = { date: string; network: Network; format: string; impressions: number; interactions: number; link: string; text: string };
type Day = Record<FollowerKey, number | null> & { date: string; pinterestOutboundClicks: number | null };

type Part = {
  network: Network;
  followers: number | null;
  posts: Post[];
  /** Day -> outbound clicks, Pinterest only. */
  outbound?: Map<string, number>;
};

const FOLLOWER_KEY: Record<Network, FollowerKey> = {
  Instagram: 'instagramFollowers',
  Facebook: 'facebookFollowers',
  TikTok: 'tiktokFollowers',
  YouTube: 'youtubeSubscribers',
  Pinterest: 'pinterestFollowers',
};

export const WINDOW_DAYS = 90;
const KV_HISTORY = 'social:followers';
const HISTORY_DAYS = 400;

/** The publisher's own calendar day. */
export const torontoDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number, from = new Date()) => new Date(from.getTime() - n * 86_400_000);
const num = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v));
const clip = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

async function getJson(url: URL | string, label: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) {
    // Never echo the request URL: it can carry a key.
    let why = '';
    try {
      const b = (await res.json()) as { error?: { message?: string }; message?: string };
      why = clip(b?.error?.message ?? b?.message ?? '', 160);
    } catch {}
    throw new Error(`${label} answered ${res.status}${why ? `: ${why}` : ''}.`);
  }
  return res.json();
}

// ---------------------------------------------------------------- YouTube

const YT = 'https://www.googleapis.com/youtube/v3';

export async function youtube(env: SocialEnv): Promise<Part> {
  const key = env.YOUTUBE_API_KEY!;
  const handle = (env.YOUTUBE_HANDLE || '').trim();
  if (!/^@[A-Za-z0-9._-]{3,30}$/.test(handle)) throw new Error('YOUTUBE_HANDLE is not a channel handle such as @name.');
  const ch = new URL(`${YT}/channels`);
  ch.searchParams.set('part', 'statistics,contentDetails');
  ch.searchParams.set('forHandle', handle);
  ch.searchParams.set('key', key);
  const channel = (await getJson(ch, 'YouTube channel')).items?.[0];
  if (!channel) throw new Error(`YouTube found no channel ${handle}.`);
  const stats = channel.statistics ?? {};
  const followers = stats.hiddenSubscriberCount ? null : num(stats.subscriberCount);
  const uploads = channel.contentDetails?.relatedPlaylists?.uploads;

  const since = ymd(daysAgo(WINDOW_DAYS));
  const ids: { id: string; date: string }[] = [];
  let page = '';
  for (let i = 0; uploads && i < 4; i++) {
    const pl = new URL(`${YT}/playlistItems`);
    pl.searchParams.set('part', 'contentDetails');
    pl.searchParams.set('playlistId', uploads);
    pl.searchParams.set('maxResults', '50');
    pl.searchParams.set('key', key);
    if (page) pl.searchParams.set('pageToken', page);
    const res = await getJson(pl, 'YouTube uploads');
    let older = false;
    for (const it of res.items ?? []) {
      const id = it.contentDetails?.videoId;
      const date = String(it.contentDetails?.videoPublishedAt ?? '').slice(0, 10);
      if (!id || !date) continue;
      if (date < since) older = true;
      else ids.push({ id, date });
    }
    page = res.nextPageToken ?? '';
    if (!page || older) break;
  }

  const posts: Post[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const v = new URL(`${YT}/videos`);
    v.searchParams.set('part', 'statistics,snippet');
    v.searchParams.set('id', batch.map((b) => b.id).join(','));
    v.searchParams.set('key', key);
    const res = await getJson(v, 'YouTube videos');
    const byId = new Map<string, any>((res.items ?? []).map((x: any) => [x.id, x]));
    for (const b of batch) {
      const x = byId.get(b.id);
      if (!x) continue;
      const s = x.statistics ?? {};
      posts.push({
        date: b.date,
        network: 'YouTube',
        format: 'Video',
        impressions: num(s.viewCount),
        interactions: num(s.likeCount) + num(s.commentCount),
        link: `https://www.youtube.com/watch?v=${encodeURIComponent(b.id)}`,
        text: clip(x.snippet?.title, 300),
      });
    }
  }
  return { network: 'YouTube', followers, posts };
}

// ---------------------------------------------------------------- Pinterest

const PIN = 'https://api.pinterest.com/v5';

export async function pinterest(env: SocialEnv): Promise<Part> {
  const token = await accessTokenFor(env, 'pinterest');
  const init = { headers: { Authorization: `Bearer ${token}` } };
  // Pinterest's analytics reach back at most 90 days and lag a day or two.
  const end = ymd(new Date());
  const start = ymd(daysAgo(WINDOW_DAYS - 1));

  const account = await getJson(`${PIN}/user_account`, 'Pinterest account', init);
  const followers = account.follower_count == null ? null : num(account.follower_count);

  const a = new URL(`${PIN}/user_account/analytics`);
  a.searchParams.set('start_date', start);
  a.searchParams.set('end_date', end);
  a.searchParams.set('metric_types', 'IMPRESSION,OUTBOUND_CLICK,ENGAGEMENT');
  const analytics = await getJson(a, 'Pinterest analytics', init);
  const outbound = new Map<string, number>();
  for (const d of analytics?.all?.daily_metrics ?? analytics?.ALL?.daily_metrics ?? []) {
    if (d?.date && d.data_status !== 'PROCESSING') outbound.set(String(d.date).slice(0, 10), num(d.metrics?.OUTBOUND_CLICK));
  }

  const t = new URL(`${PIN}/user_account/analytics/top_pins`);
  t.searchParams.set('start_date', start);
  t.searchParams.set('end_date', end);
  t.searchParams.set('sort_by', 'IMPRESSION');
  t.searchParams.set('metric_types', 'IMPRESSION,ENGAGEMENT');
  t.searchParams.set('num_of_pins', '50');
  const top = await getJson(t, 'Pinterest top pins', init);
  const metrics = new Map<string, any>((top.pins ?? []).map((p: any) => [String(p.pin_id), p.metrics ?? {}]));

  const posts: Post[] = [];
  let bookmark = '';
  for (let i = 0; i < 5; i++) {
    const l = new URL(`${PIN}/pins`);
    l.searchParams.set('page_size', '100');
    if (bookmark) l.searchParams.set('bookmark', bookmark);
    const page = await getJson(l, 'Pinterest pins', init);
    let older = false;
    for (const p of page.items ?? []) {
      const date = String(p.created_at ?? '').slice(0, 10);
      if (!p.id || !date) continue;
      if (date < start) {
        older = true;
        continue;
      }
      const m = metrics.get(String(p.id)) ?? {};
      posts.push({
        date,
        network: 'Pinterest',
        format: 'Pin',
        impressions: num(m.IMPRESSION),
        interactions: num(m.ENGAGEMENT),
        link: `https://www.pinterest.com/pin/${encodeURIComponent(String(p.id))}/`,
        text: clip(p.title || p.description, 300),
      });
    }
    bookmark = page.bookmark ?? '';
    if (!bookmark || older) break;
  }
  return { network: 'Pinterest', followers, posts, outbound };
}

// ---------------------------------------------------------------- Facebook and Instagram

async function graph(path: string, params: Record<string, string>, token: string, label: string): Promise<any> {
  const u = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return getJson(u, label, { headers: { Authorization: `Bearer ${token}` } });
}

const MAX_ITEMS = 60;
const sinceUnix = () => String(Math.floor(daysAgo(WINDOW_DAYS).getTime() / 1000));

/** One insights call per item, a few at a time. A failing item counts 0. */
async function insightsFor<T>(items: T[], fn: (x: T) => Promise<Record<string, number>>): Promise<Record<string, number>[]> {
  const out: Record<string, number>[] = [];
  for (let i = 0; i < items.length; i += 6) {
    const got = await Promise.all(items.slice(i, i + 6).map((x) => fn(x).catch(() => ({}))));
    out.push(...got);
  }
  return out;
}

/** {data:[{name, values:[{value}]}]} -> {name: number}; object values are summed. */
function insightValues(res: any): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of res?.data ?? []) {
    const v = m?.values?.[0]?.value ?? m?.total_value?.value;
    out[m.name] = v && typeof v === 'object' ? Object.values(v).reduce((a: number, b) => a + num(b), 0) : num(v);
  }
  return out;
}

const FB_FORMAT: Record<string, string> = { added_video: 'Video', added_photos: 'Image', shared_story: 'Image', mobile_status_update: 'Image', created_note: 'Image' };

export async function facebook(env: SocialEnv): Promise<Part> {
  const token = await accessTokenFor(env, 'meta');
  const pageId = await env.DASH_KV.get('meta:page_id');
  if (!pageId) throw new Error('Facebook is not connected yet.');
  const page = await graph(pageId, { fields: 'followers_count' }, token, 'Facebook Page');
  const posts = await graph(`${pageId}/posts`, { fields: 'id,created_time,message,permalink_url,status_type', since: sinceUnix(), limit: String(MAX_ITEMS) }, token, 'Facebook posts');
  const items: any[] = (posts.data ?? []).slice(0, MAX_ITEMS);
  const stats = await insightsFor(items, async (p) =>
    insightValues(await graph(`${p.id}/insights`, { metric: 'post_media_view,post_reactions_by_type_total,post_clicks' }, token, 'Facebook post insights')),
  );
  return {
    network: 'Facebook',
    followers: page.followers_count == null ? null : num(page.followers_count),
    posts: items.map((p, i) => ({
      date: String(p.created_time).slice(0, 10),
      network: 'Facebook' as const,
      format: FB_FORMAT[p.status_type] ?? 'Post',
      impressions: stats[i].post_media_view ?? 0,
      interactions: (stats[i].post_reactions_by_type_total ?? 0) + (stats[i].post_clicks ?? 0),
      link: /^https:\/\/(www\.)?facebook\.com\//.test(p.permalink_url ?? '') ? p.permalink_url : `https://www.facebook.com/${encodeURIComponent(p.id)}`,
      text: clip(p.message, 300),
    })),
  };
}

const IG_FORMAT = (m: any) =>
  m.media_product_type === 'REELS' ? 'Reel' : m.media_type === 'CAROUSEL_ALBUM' ? 'Carousel' : m.media_type === 'VIDEO' ? 'Video' : 'Image';

export async function instagram(env: SocialEnv): Promise<Part> {
  const token = await accessTokenFor(env, 'meta');
  const pageId = await env.DASH_KV.get('meta:page_id');
  if (!pageId) throw new Error('Instagram is not connected yet.');
  const page = await graph(pageId, { fields: 'instagram_business_account{id,followers_count}' }, token, 'Instagram account');
  const ig = page.instagram_business_account;
  if (!ig?.id) throw new Error('No Instagram professional account is linked to the Facebook Page.');
  const media = await graph(`${ig.id}/media`, { fields: 'id,timestamp,caption,permalink,media_type,media_product_type', since: sinceUnix(), limit: String(MAX_ITEMS) }, token, 'Instagram posts');
  const items: any[] = (media.data ?? []).filter((m: any) => String(m.timestamp).slice(0, 10) >= ymd(daysAgo(WINDOW_DAYS))).slice(0, MAX_ITEMS);
  const stats = await insightsFor(items, async (m) => insightValues(await graph(`${m.id}/insights`, { metric: 'views,total_interactions', period: 'lifetime' }, token, 'Instagram post insights')));
  return {
    network: 'Instagram',
    followers: ig.followers_count == null ? null : num(ig.followers_count),
    posts: items.map((m, i) => ({
      date: String(m.timestamp).slice(0, 10),
      network: 'Instagram' as const,
      format: IG_FORMAT(m),
      impressions: stats[i].views ?? 0,
      interactions: stats[i].total_interactions ?? 0,
      link: /^https:\/\/(www\.)?instagram\.com\//.test(m.permalink ?? '') ? m.permalink : 'https://www.instagram.com/',
      text: clip(m.caption, 300),
    })),
  };
}

// ---------------------------------------------------------------- TikTok

const TT = 'https://open.tiktokapis.com/v2';

/** TikTok answers 200 with error.code "ok" when all is well. */
function ttCheck(body: any, label: string) {
  const code = body?.error?.code;
  if (code && code !== 'ok') throw new Error(`${label} answered ${clip(code, 60)}${body.error.message ? `: ${clip(body.error.message, 160)}` : ''}.`);
  return body;
}

export async function tiktok(env: SocialEnv): Promise<Part> {
  const token = await accessTokenFor(env, 'tiktok');
  const auth = { Authorization: `Bearer ${token}` };
  const u = new URL(`${TT}/user/info/`);
  u.searchParams.set('fields', 'open_id,display_name,follower_count,video_count');
  const user = ttCheck(await getJson(u, 'TikTok profile', { headers: auth }), 'TikTok profile')?.data?.user ?? {};
  const followers = user.follower_count == null ? null : num(user.follower_count);

  const since = Math.floor(daysAgo(WINDOW_DAYS).getTime() / 1000);
  const posts: Post[] = [];
  let cursor: number | undefined;
  for (let i = 0; i < 10; i++) {
    const l = new URL(`${TT}/video/list/`);
    l.searchParams.set('fields', 'id,create_time,share_url,title,video_description,view_count,like_count,comment_count,share_count');
    const page = ttCheck(
      await getJson(l, 'TikTok videos', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(cursor ? { max_count: 20, cursor } : { max_count: 20 }),
      }),
      'TikTok videos',
    )?.data ?? {};
    let older = false;
    for (const v of page.videos ?? []) {
      const t = num(v.create_time);
      if (!v.id || !t) continue;
      if (t < since) {
        older = true;
        continue;
      }
      const share = String(v.share_url ?? '');
      posts.push({
        date: ymd(new Date(t * 1000)),
        network: 'TikTok',
        format: 'Video',
        impressions: num(v.view_count),
        interactions: num(v.like_count) + num(v.comment_count) + num(v.share_count),
        link: /^https:\/\/(www\.|m\.|vm\.)?tiktok\.com\//.test(share) ? share : 'https://www.tiktok.com/',
        text: clip(v.title || v.video_description, 300),
      });
    }
    if (older || !page.has_more || !page.cursor) break;
    cursor = num(page.cursor);
  }
  return { network: 'TikTok', followers, posts };
}

// ---------------------------------------------------------------- all

const SOURCES: { network: Network; ready(env: SocialEnv): Promise<boolean>; run(env: SocialEnv): Promise<Part> }[] = [
  { network: 'YouTube', ready: async (e) => !!e.YOUTUBE_API_KEY, run: youtube },
  { network: 'Pinterest', ready: async (e) => !!e.PINTEREST_APP_ID && (await isConnected(e, 'pinterest')), run: pinterest },
  { network: 'Facebook', ready: async (e) => !!e.META_APP_ID && (await isConnected(e, 'meta')), run: facebook },
  { network: 'Instagram', ready: async (e) => !!e.META_APP_ID && (await isConnected(e, 'meta')), run: instagram },
  { network: 'TikTok', ready: async (e) => !!e.TIKTOK_CLIENT_KEY && (await isConnected(e, 'tiktok')), run: tiktok },
];

const emptyDay = (date: string): Day => ({
  date,
  instagramFollowers: null,
  facebookFollowers: null,
  tiktokFollowers: null,
  youtubeSubscribers: null,
  pinterestFollowers: null,
  pinterestOutboundClicks: null,
});

export async function social(env: SocialEnv, now = new Date()) {
  const ready: typeof SOURCES = [];
  for (const s of SOURCES) if (await s.ready(env)) ready.push(s);
  if (!ready.length) throw new Error('No social network is connected yet.');

  const results = await Promise.allSettled(ready.map((s) => s.run(env)));
  const parts: Part[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => (r.status === 'fulfilled' ? parts.push(r.value) : failed.push(`${ready[i].network}: ${(r.reason as Error)?.message ?? 'failed'}`)));
  if (!parts.length) throw new Error(failed.join(' '));

  // Today's follower counts join the kept history, one row per day.
  const today = torontoDay(now);
  const history = JSON.parse((await env.DASH_KV.get(KV_HISTORY)) ?? '{}') as Record<string, Partial<Record<FollowerKey, number>>>;
  const row = (history[today] ??= {});
  for (const p of parts) if (p.followers != null) row[FOLLOWER_KEY[p.network]] = p.followers;
  const cutoff = ymd(daysAgo(HISTORY_DAYS, now));
  for (const d of Object.keys(history)) if (d < cutoff) delete history[d];
  await env.DASH_KV.put(KV_HISTORY, JSON.stringify(history));

  const days = new Map<string, Day>();
  const day = (d: string) => days.get(d) ?? (days.set(d, emptyDay(d)), days.get(d)!);
  for (const [d, counts] of Object.entries(history)) Object.assign(day(d), counts);
  for (const p of parts) for (const [d, clicks] of p.outbound ?? []) day(d).pinterestOutboundClicks = clicks;

  const live = parts.map((p) => p.network);
  return {
    kind: 'social',
    live,
    meta: [
      { label: 'Live', value: `${live.join(' and ')} from their own APIs, last ${WINDOW_DAYS} days to ${today}.` },
      ...(failed.length ? [{ label: 'Not live this time', value: failed.join(' ') }] : []),
    ],
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    posts: parts.flatMap((p) => p.posts),
    youtube: [] as { date: string; views: number }[],
  };
}
