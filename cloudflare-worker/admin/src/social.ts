// Live social numbers, straight from each network's own API, in the same
// shape as the weekly social snapshot file (kind "social"). Only networks
// that are set up answer; the page keeps the file's numbers for the rest.
//
//   YouTube    YouTube Data API v3 with a read-only API key (YOUTUBE_API_KEY):
//              subscribers, and each recent video's views, likes and comments.
//              Daily channel views are the difference between one day's
//              all-time total and the next (kept in KV); days before that
//              started come from the file.
//   Pinterest  Pinterest API v5 after "Connect Pinterest" in the studio:
//              followers, daily outbound clicks, and each recent pin's
//              impressions and engagements.
//   Facebook   Graph API with the Page's own token, after "Connect Facebook
//   Instagram  and Instagram": Page followers and each recent post's views
//              (post_media_view), reactions, comments, shares and clicks; the linked Instagram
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

export type Post = {
  date: string;
  network: Network;
  format: string;
  impressions: number;
  interactions: number;
  link: string;
  text: string;
  /** The network's own ID for the post, used to open its comments. */
  id: string;
  /** Likes (reactions on Facebook); null where the network does not say. */
  likes: number | null;
  /** Comments on the post; null where the network does not say. */
  comments: number | null;
  /** Minutes the video was watched, all time; null where the network does not say. */
  watchMinutes?: number | null;
};
type Day = Record<FollowerKey, number | null> & { date: string; pinterestOutboundClicks: number | null };

type Part = {
  network: Network;
  followers: number | null;
  posts: Post[];
  /** Day -> outbound clicks, Pinterest only. */
  outbound?: Map<string, number>;
  /** The channel's views of all time, YouTube only. */
  totalViews?: number;
  /** Something this network could not give, said on the page. */
  note?: string;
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
const KV_YT_VIEWS = 'social:youtube-views';
const KV_LAST_GOOD = 'social:last-good';
const HISTORY_DAYS = 400;
/** A post whose numbers could not be read this time. */
const UNKNOWN = -1;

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
        id: b.id,
        likes: s.likeCount == null ? null : num(s.likeCount),
        comments: s.commentCount == null ? null : num(s.commentCount),
      });
    }
  }
  return { network: 'YouTube', followers, posts, ...(stats.viewCount == null ? {} : { totalViews: num(stats.viewCount) }) };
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
        id: String(p.id),
        likes: null,
        comments: null,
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

/** Posts are read a page at a time, each page with its numbers in the same
    request. Asking once per post ran into the Worker's limit on outside
    requests, and every post after that silently showed 0 views. */
const PAGE_ITEMS = 25;
const MAX_PAGES = 8;
/** Single-post requests one refresh may still make, for a page Meta refuses to answer in one go. */
const SINGLE_READS = 16;
const sinceUnix = () => String(Math.floor(daysAgo(WINDOW_DAYS).getTime() / 1000));

type Stats = Record<string, number> | null;

/** Every post of the window with its insights. A post whose numbers could
    not be read has stats null ("not known"), never 0. */
async function withInsights(path: string, fields: string, metric: string, token: string, label: string, dateOf: (x: any) => string, extra: Record<string, string> = {}, optional: string[] = []): Promise<{ item: any; stats: Stats }[]> {
  const out: { item: any; stats: Stats }[] = [];
  const first = ymd(daysAgo(WINDOW_DAYS));
  let singles = SINGLE_READS / 2; // Facebook and Instagram each get half
  let after = '';
  // Fields the sign-in may not be allowed to read. Tried from the fullest set
  // down; what works for the first page is used for the rest.
  const ask = [...optional.map((o) => `,${o}`), ''];
  for (let i = 0; i < MAX_PAGES; i++) {
    const base = { since: sinceUnix(), limit: String(PAGE_ITEMS), ...(after ? { after } : {}) };
    let res: any;
    let together = true;
    while (!res && ask.length) {
      res = await graph(path, { ...base, fields: `${fields},insights.metric(${metric})${ask[0]}` }, token, label).catch(() => null);
      if (!res) ask.shift();
    }
    if (!res) {
      together = false;
      ask.push(''); // the next page may still answer in one go
      res = await graph(path, { ...base, fields }, token, label);
    }
    const items: any[] = (res.data ?? []).filter((x: any) => dateOf(x) >= first);
    for (const item of items) {
      let stats: Stats = item.insights?.data?.length ? insightValues(item.insights) : null;
      if (!stats && !together && singles > 0) {
        singles--;
        stats = await graph(`${item.id}/insights`, { metric, ...extra }, token, `${label} insights`).then((r) => (r?.data?.length ? insightValues(r) : null)).catch(() => null);
      }
      out.push({ item, stats });
    }
    after = res.paging?.next ? (res.paging?.cursors?.after ?? '') : '';
    if (!after || items.length < (res.data ?? []).length) break;
  }
  return out;
}

/** One insight for up to 50 posts in a single Graph batch request (one of
    the Worker's outside requests, not one per post). Posts Meta refuses to
    answer for are left out, so they read as "not known", never 0. */
async function batchInsight(ids: string[], metric: string, token: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const list = ids.filter((id) => /^[A-Za-z0-9_]+$/.test(id)).slice(0, 50);
  if (!list.length) return out;
  const body = new URLSearchParams({
    include_headers: 'false',
    batch: JSON.stringify(list.map((id) => ({ method: 'GET', relative_url: `${id}/insights?metric=${metric}` }))),
  });
  const res = await fetch(`${GRAPH}/`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body }).catch(() => null);
  if (!res?.ok) return out;
  const answers = (await res.json().catch(() => [])) as ({ code?: number; body?: string } | null)[];
  answers.forEach((a, i) => {
    if (a?.code !== 200 || !a.body) return;
    try {
      const v = insightValues(JSON.parse(a.body))[metric];
      if (v != null && Number.isFinite(v)) out.set(list[i], v);
    } catch {}
  });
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
  const posts = await withInsights(`${pageId}/posts`, 'id,created_time,message,permalink_url,status_type', 'post_media_view,post_reactions_by_type_total,post_clicks', token, 'Facebook posts', (p) => String(p.created_time).slice(0, 10), {}, ['shares,comments.limit(0).summary(true)', 'shares']);
  // Whether Facebook let us count comments; if not, the page says so.
  const noComments = posts.length > 0 && !posts.some(({ item }) => item.comments?.summary);
  // Video posts only: Facebook gives total watch time (in milliseconds) per post.
  const videos = posts.filter(({ item }) => item.status_type === 'added_video').map(({ item }) => String(item.id));
  const videoMs = await batchInsight(videos, 'post_video_view_time', token);
  return {
    network: 'Facebook',
    followers: page.followers_count == null ? null : num(page.followers_count),
    ...(noComments ? { note: 'Facebook interactions count reactions, clicks and shares, not comments.' } : {}),
    posts: posts.map(({ item: p, stats }) => ({
      date: String(p.created_time).slice(0, 10),
      network: 'Facebook' as const,
      format: FB_FORMAT[p.status_type] ?? 'Post',
      impressions: stats ? (stats.post_media_view ?? 0) : UNKNOWN,
      interactions: stats ? (stats.post_reactions_by_type_total ?? 0) + (stats.post_clicks ?? 0) + num(p.comments?.summary?.total_count) + num(p.shares?.count) : UNKNOWN,
      link: /^https:\/\/(www\.)?facebook\.com\//.test(p.permalink_url ?? '') ? p.permalink_url : `https://www.facebook.com/${encodeURIComponent(p.id)}`,
      text: clip(p.message, 300),
      id: String(p.id),
      likes: stats ? (stats.post_reactions_by_type_total ?? 0) : null,
      comments: p.comments?.summary ? num(p.comments.summary.total_count) : null,
      watchMinutes: videoMs.has(String(p.id)) ? Math.round(videoMs.get(String(p.id))! / 600) / 100 : null,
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
  const media = await withInsights(`${ig.id}/media`, 'id,timestamp,caption,permalink,media_type,media_product_type,like_count,comments_count', 'views,total_interactions', token, 'Instagram posts', (m) => String(m.timestamp).slice(0, 10), { period: 'lifetime' });
  // Reels only: Instagram gives total watch time (in milliseconds) per reel.
  const reels = media.filter(({ item: m }) => m.media_product_type === 'REELS').map(({ item: m }) => String(m.id));
  const reelMs = await batchInsight(reels, 'ig_reels_video_view_total_time', token);
  return {
    network: 'Instagram',
    followers: ig.followers_count == null ? null : num(ig.followers_count),
    posts: media.map(({ item: m, stats }) => ({
      date: String(m.timestamp).slice(0, 10),
      network: 'Instagram' as const,
      format: IG_FORMAT(m),
      impressions: stats ? (stats.views ?? 0) : UNKNOWN,
      interactions: stats ? (stats.total_interactions ?? 0) : UNKNOWN,
      link: /^https:\/\/(www\.)?instagram\.com\//.test(m.permalink ?? '') ? m.permalink : `https://www.instagram.com/#${encodeURIComponent(String(m.id))}`,
      text: clip(m.caption, 300),
      id: String(m.id),
      // Instagram hides the like count on a post the owner has hidden it on.
      likes: m.like_count == null ? null : num(m.like_count),
      comments: m.comments_count == null ? null : num(m.comments_count),
      watchMinutes: reelMs.has(String(m.id)) ? Math.round(reelMs.get(String(m.id))! / 600) / 100 : null,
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
        id: String(v.id),
        likes: num(v.like_count),
        comments: num(v.comment_count),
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

/** Fills posts that could not be read with their last known numbers, leaves
    out the ones never read, and says so. Nothing is ever shown as a made-up 0. */
async function fillGaps(env: SocialEnv, parts: Part[]): Promise<string[]> {
  const meta = parts.filter((p) => p.network === 'Facebook' || p.network === 'Instagram');
  if (!meta.length) return [];
  let good: Record<string, [number, number]> = {};
  try {
    good = JSON.parse((await env.DASH_KV.get(KV_LAST_GOOD)) ?? '{}');
  } catch {}
  const next: typeof good = {};
  const notes: string[] = [];
  for (const p of meta) {
    let old = 0;
    let missing = 0;
    p.posts = p.posts.filter((x) => {
      if (x.impressions === UNKNOWN) {
        const g = good[x.link];
        if (!g) {
          missing++;
          return false;
        }
        old++;
        [x.impressions, x.interactions] = g;
      }
      next[x.link] = [x.impressions, x.interactions];
      return true;
    });
    if (old) notes.push(`${p.network}: ${old} post${old === 1 ? '' : 's'} shown with the last known numbers.`);
    if (missing) notes.push(`${p.network}: ${missing} post${missing === 1 ? '' : 's'} could not be read and ${missing === 1 ? 'is' : 'are'} left out.`);
  }
  // A network that failed today keeps its last known numbers.
  const answered = new Set<string>(meta.map((p) => p.network.toLowerCase()));
  for (const [link, v] of Object.entries(good)) if (!(link in next) && ![...answered].some((n) => link.includes(`${n}.com`))) next[link] = v;
  await env.DASH_KV.put(KV_LAST_GOOD, JSON.stringify(next));
  return notes;
}

/** Views per day from the all-time totals kept once a day. */
async function dailyViews(env: SocialEnv, today: string, total: number | undefined): Promise<{ date: string; views: number }[]> {
  let kept: Record<string, number> = {};
  try {
    kept = JSON.parse((await env.DASH_KV.get(KV_YT_VIEWS)) ?? '{}');
  } catch {}
  if (total != null) {
    kept[today] = total;
    const days = Object.keys(kept).sort().slice(-HISTORY_DAYS);
    kept = Object.fromEntries(days.map((d) => [d, kept[d]]));
    await env.DASH_KV.put(KV_YT_VIEWS, JSON.stringify(kept));
  }
  const days = Object.keys(kept).sort();
  // YouTube sometimes takes back a few views: never a negative day.
  return days.slice(1).map((date, i) => ({ date, views: Math.max(0, kept[date] - kept[days[i]]) }));
}

/** YouTube watch time per day from the YouTube Analytics API, with the
    channel's own sign-in ("Connect YouTube"), which needs the
    yt-analytics.readonly permission. Without it, a note says what to do. */
async function youtubeWatch(env: SocialEnv, now: Date): Promise<{ rows: { date: string; minutes: number }[]; note?: string }> {
  if (!(await isConnected(env, 'youtube'))) return { rows: [], note: 'YouTube watch time needs Connect YouTube.' };
  let token: string;
  try {
    token = await accessTokenFor(env, 'youtube');
  } catch {
    return { rows: [], note: 'YouTube watch time needs Connect YouTube again.' };
  }
  const u = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
  u.searchParams.set('ids', 'channel==MINE');
  u.searchParams.set('startDate', ymd(daysAgo(WINDOW_DAYS, now)));
  u.searchParams.set('endDate', ymd(now));
  u.searchParams.set('metrics', 'estimatedMinutesWatched');
  u.searchParams.set('dimensions', 'day');
  u.searchParams.set('sort', 'day');
  const res = await fetch(u, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!res) return { rows: [], note: 'YouTube watch time could not be reached this time.' };
  if (res.status === 401 || res.status === 403) {
    return { rows: [], note: 'YouTube watch time needs one more YouTube permission: press Connect YouTube again and allow YouTube Analytics.' };
  }
  if (!res.ok) return { rows: [], note: `YouTube watch time answered ${res.status}.` };
  const body = (await res.json().catch(() => ({}))) as { rows?: unknown[][] };
  const rows = (body.rows ?? [])
    .filter((r) => Array.isArray(r) && /^\d{4}-\d{2}-\d{2}$/.test(String(r[0])))
    .map((r) => ({ date: String(r[0]), minutes: num(r[1]) }));
  return { rows };
}

const emptyDay = (date: string): Day => ({
  date,
  instagramFollowers: null,
  facebookFollowers: null,
  tiktokFollowers: null,
  youtubeSubscribers: null,
  pinterestFollowers: null,
  pinterestOutboundClicks: null,
});

const live_has = (parts: Part[], n: Network) => parts.some((p) => p.network === n);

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

  const gaps = await fillGaps(env, parts);
  // Known and accepted limits: listed with the sources, not as a warning.
  const limits = parts.flatMap((p) => (p.note ? [p.note] : []));
  const youtubeViews = await dailyViews(env, today, parts.find((p) => p.totalViews != null)?.totalViews);
  const watch = live_has(parts, 'YouTube') ? await youtubeWatch(env, now) : { rows: [] as { date: string; minutes: number }[] };
  if (watch.note) limits.push(watch.note);

  const live = parts.map((p) => p.network);
  return {
    kind: 'social',
    live,
    meta: [
      { label: 'Live', value: `${live.join(' and ')} from their own APIs, last ${WINDOW_DAYS} days to ${today}.` },
      ...(failed.length ? [{ label: 'Not live this time', value: failed.join(' ') }] : []),
      ...(gaps.length ? [{ label: 'Not complete this time', value: gaps.join(' ') }] : []),
      ...(limits.length ? [{ label: 'Note', value: limits.join(' ') }] : []),
    ],
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    posts: parts.flatMap((p) => p.posts),
    youtube: youtubeViews,
    watch: watch.rows,
  };
}
