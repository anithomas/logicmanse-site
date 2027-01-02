// Comments on the publisher's own posts, and replies to them.
//
//   GET  /api/comments          every recent post that has comments, by network
//   POST /api/comments/reply    { network, commentId, text } -> posts one reply
//
// Read and reply support by network (what each network's own API allows):
//   Facebook   comments and replies, after "Connect Facebook and Instagram"
//              with the comment permissions (pages_read_user_content and
//              pages_manage_engagement).
//   Instagram  comments and replies, with instagram_manage_comments.
//   YouTube    comments are read with the existing API key; replying needs
//              "Connect YouTube" (Google sign-in, youtube.force-ssl).
//   TikTok     No comment API for a normal app: only the count is shown.
//   Pinterest  No comment API in v5: nothing to show.
//
// Tokens stay in KV and are never returned to the page.

import { GRAPH, accessTokenFor, isConnected, OAuthError } from './oauth';
import type { SocialEnv } from './social';

export type Reply = { id: string; author: string; text: string; date: string; likes: number; mine: boolean };
export type Thread = Reply & { replies: Reply[] };
export type CommentPost = { id: string; link: string; text: string; date: string; likes: number | null; commentCount: number; comments: Thread[] };
export type CommentNetwork = {
  network: 'Facebook' | 'Instagram' | 'YouTube';
  connected: boolean;
  canReply: boolean;
  /** Something that stopped the comments being read, in plain words. */
  note?: string;
  posts: CommentPost[];
};

export class CommentError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const YT = 'https://www.googleapis.com/youtube/v3';
const DAYS = 90;
export const MAX_REPLY = 1000;
export const KV_COMMENTS = 'cache:comments';

const num = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v));
const clip = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** Comment text keeps its line breaks; everything is shown as text, never HTML. */
const body = (s: unknown, n = 2000) => String(s ?? '').replace(/\r/g, '').trim().slice(0, n);
const iso = (s: unknown) => {
  const t = Date.parse(String(s ?? ''));
  return Number.isNaN(t) ? '' : new Date(t).toISOString();
};

async function getJson(url: URL | string, label: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let why = '';
    try {
      const b = (await res.json()) as { error?: { message?: string } | string; message?: string };
      why = clip(typeof b?.error === 'object' ? b.error?.message : b?.error ?? b?.message, 200);
    } catch {}
    throw new Error(`${label} answered ${res.status}${why ? `: ${why}` : ''}.`);
  }
  return res.json();
}

const byNewest = <T extends { date: string }>(xs: T[]) => xs.sort((a, b) => b.date.localeCompare(a.date));


/** The permissions the saved Meta token actually holds (null if Meta will not say). */
async function grantedScopes(env: SocialEnv, token: string): Promise<string[] | null> {
  if (!env.META_APP_ID || !env.META_APP_SECRET) return null;
  const u = new URL(`${GRAPH}/debug_token`);
  u.searchParams.set('input_token', token);
  u.searchParams.set('access_token', `${env.META_APP_ID}|${env.META_APP_SECRET}`);
  try {
    const d = (await getJson(u, 'Facebook token check')).data;
    return Array.isArray(d?.scopes) ? d.scopes.map(String) : null;
  } catch {
    return null;
  }
}

/** Why posts that count comments came back with none: the missing permission
    if the token lacks one, else what the direct comments call says. */
async function whyEmpty(env: SocialEnv, token: string, need: string[], direct: string): Promise<string> {
  const scopes = await grantedScopes(env, token);
  const missing = scopes ? need.filter((n) => !scopes.includes(n)) : [];
  if (missing.length) return `The saved sign-in is missing ${missing.join(', ')}. Press Connect Facebook and Instagram again and allow comments.`;
  try {
    const r = await getJson(direct, 'Comments check', { headers: { Authorization: `Bearer ${token}` } });
    return (r.data ?? []).length
      ? 'Comments exist but were left out of the bulk answer; press Get fresh comments.'
      : `Meta returned no comment text although it counts some${scopes ? ` (the sign-in holds ${need.join(', ')})` : ''}. Comments by people who hid their profile, or on reels, can be withheld by Meta.`;
  } catch (err) {
    return `${(err as Error).message} Press Connect Facebook and Instagram again and allow comments.`;
  }
}

// ---------------------------------------------------------------- Facebook

const fbComment = (c: any, pageId: string): Reply => ({
  id: String(c.id),
  author: clip(c.from?.name, 80) || 'Someone on Facebook',
  text: body(c.message),
  date: iso(c.created_time),
  likes: num(c.like_count),
  mine: !!c.from?.id && String(c.from.id) === pageId,
});

export async function facebookComments(env: SocialEnv): Promise<CommentNetwork> {
  const pageId = await env.DASH_KV.get('meta:page_id');
  const connected = !!env.META_APP_ID && (await isConnected(env, 'meta')) && !!pageId;
  const out: CommentNetwork = { network: 'Facebook', connected, canReply: connected, posts: [] };
  if (!connected) return { ...out, note: 'Facebook is not connected yet. Press Connect Facebook and Instagram.' };
  try {
    const token = await accessTokenFor(env, 'meta');
    const since = String(Math.floor((Date.now() - DAYS * 86_400_000) / 1000));
    let res: any;
    // A page of posts with all their comments can be too much data for
    // Facebook in one go: try fewer posts each time it says so.
    for (const limit of ['20', '10', '5']) {
      const u = new URL(`${GRAPH}/${pageId}/posts`);
      u.searchParams.set('since', since);
      u.searchParams.set('limit', limit);
      u.searchParams.set(
        'fields',
        'id,created_time,message,permalink_url,reactions.summary(true).limit(0),' +
          'comments.limit(50).summary(true).order(reverse_chronological){id,message,created_time,from{id,name},like_count,comments.limit(50){id,message,created_time,from{id,name},like_count}}',
      );
      try {
        res = await getJson(u, 'Facebook comments', { headers: { Authorization: `Bearer ${token}` } });
        break;
      } catch (err) {
        if (limit === '5') throw err;
      }
    }
    for (const p of res?.data ?? []) {
      const threads: Thread[] = (p.comments?.data ?? []).map((c: any) => ({
        ...fbComment(c, pageId!),
        replies: byNewest<Reply>((c.comments?.data ?? []).map((r: any) => fbComment(r, pageId!))).reverse(),
      }));
      out.posts.push({
        id: String(p.id),
        link: /^https:\/\/(www\.)?facebook\.com\//.test(p.permalink_url ?? '') ? p.permalink_url : `https://www.facebook.com/${encodeURIComponent(p.id)}`,
        text: clip(p.message, 300),
        date: iso(p.created_time),
        likes: p.reactions?.summary ? num(p.reactions.summary.total_count) : null,
        commentCount: num(p.comments?.summary?.total_count) || threads.length,
        comments: threads,
      });
    }
    const empty = out.posts.find((p) => p.commentCount > 0 && !p.comments.length);
    if (empty) out.note = await whyEmpty(env, token, ['pages_read_user_content', 'pages_manage_engagement'], `${GRAPH}/${encodeURIComponent(empty.id)}/comments?limit=5`);
  } catch (err) {
    out.note = `${(err as Error).message} If this mentions a permission, press Connect Facebook and Instagram again and allow comments.`;
  }
  return out;
}

// ---------------------------------------------------------------- Instagram

export async function instagramComments(env: SocialEnv): Promise<CommentNetwork> {
  const pageId = await env.DASH_KV.get('meta:page_id');
  const connected = !!env.META_APP_ID && (await isConnected(env, 'meta')) && !!pageId;
  const out: CommentNetwork = { network: 'Instagram', connected, canReply: connected, posts: [] };
  if (!connected) return { ...out, note: 'Instagram is not connected yet. Press Connect Facebook and Instagram.' };
  try {
    const token = await accessTokenFor(env, 'meta');
    const auth = { headers: { Authorization: `Bearer ${token}` } };
    const page = await getJson(`${GRAPH}/${pageId}?fields=instagram_business_account{id,username}`, 'Instagram account', auth);
    const ig = page.instagram_business_account;
    if (!ig?.id) throw new Error('No Instagram professional account is linked to the Facebook Page.');
    const mine = String(ig.username ?? '').toLowerCase();
    const reply = (c: any): Reply => ({
      id: String(c.id),
      author: clip(c.username, 80) || 'Someone on Instagram',
      text: body(c.text),
      date: iso(c.timestamp),
      likes: num(c.like_count),
      mine: !!mine && String(c.username ?? '').toLowerCase() === mine,
    });
    const since = Date.now() - DAYS * 86_400_000;
    let res: any;
    for (const limit of ['25', '10', '5']) {
      const u = new URL(`${GRAPH}/${ig.id}/media`);
      u.searchParams.set('limit', limit);
      u.searchParams.set(
        'fields',
        'id,timestamp,caption,permalink,like_count,comments_count,' +
          'comments.limit(50){id,text,username,timestamp,like_count,replies.limit(50){id,text,username,timestamp,like_count}}',
      );
      try {
        res = await getJson(u, 'Instagram comments', auth);
        break;
      } catch (err) {
        if (limit === '5') throw err;
      }
    }
    for (const m of res?.data ?? []) {
      if (Date.parse(m.timestamp) < since) continue;
      const threads: Thread[] = (m.comments?.data ?? []).map((c: any) => ({
        ...reply(c),
        replies: (c.replies?.data ?? []).map(reply).sort((a: Reply, b: Reply) => a.date.localeCompare(b.date)),
      }));
      out.posts.push({
        id: String(m.id),
        link: /^https:\/\/(www\.)?instagram\.com\//.test(m.permalink ?? '') ? m.permalink : 'https://www.instagram.com/',
        text: clip(m.caption, 300),
        date: iso(m.timestamp),
        likes: m.like_count == null ? null : num(m.like_count),
        commentCount: num(m.comments_count) || threads.length,
        comments: byNewest(threads),
      });
    }
    const empty = out.posts.find((p) => p.commentCount > 0 && !p.comments.length);
    if (empty) out.note = await whyEmpty(env, token, ['instagram_manage_comments'], `${GRAPH}/${encodeURIComponent(empty.id)}/comments?limit=5`);
  } catch (err) {
    out.note = `${(err as Error).message} If this mentions a permission, press Connect Facebook and Instagram again and allow comments.`;
  }
  return out;
}

// ---------------------------------------------------------------- YouTube

export async function youtubeComments(env: SocialEnv): Promise<CommentNetwork> {
  const key = env.YOUTUBE_API_KEY;
  const handle = (env.YOUTUBE_HANDLE || '').trim();
  const canReply = !!env.YOUTUBE_CLIENT_ID && (await isConnected(env, 'youtube'));
  const out: CommentNetwork = { network: 'YouTube', connected: !!key, canReply, posts: [] };
  if (!key || !/^@[A-Za-z0-9._-]{3,30}$/.test(handle)) return { ...out, connected: false, note: 'YouTube is not set up yet.' };
  try {
    const ch = new URL(`${YT}/channels`);
    ch.searchParams.set('part', 'id');
    ch.searchParams.set('forHandle', handle);
    ch.searchParams.set('key', key);
    const channelId: string | undefined = (await getJson(ch, 'YouTube channel')).items?.[0]?.id;
    if (!channelId) throw new Error(`YouTube found no channel ${handle}.`);

    const t = new URL(`${YT}/commentThreads`);
    t.searchParams.set('part', 'snippet,replies');
    t.searchParams.set('allThreadsRelatedToChannelId', channelId);
    t.searchParams.set('maxResults', '100');
    t.searchParams.set('order', 'time');
    t.searchParams.set('textFormat', 'plainText');
    t.searchParams.set('key', key);
    const res = await getJson(t, 'YouTube comments');
    const toReply = (c: any): Reply => ({
      id: String(c.id),
      author: clip(c.snippet?.authorDisplayName, 80) || 'Someone on YouTube',
      text: body(c.snippet?.textDisplay ?? c.snippet?.textOriginal),
      date: iso(c.snippet?.publishedAt),
      likes: num(c.snippet?.likeCount),
      mine: c.snippet?.authorChannelId?.value === channelId,
    });
    const byVideo = new Map<string, Thread[]>();
    for (const th of res.items ?? []) {
      const top = th.snippet?.topLevelComment;
      const video = th.snippet?.videoId;
      if (!top?.id || !video) continue;
      const replies = ((th.replies?.comments ?? []) as any[]).map(toReply).sort((a, b) => a.date.localeCompare(b.date));
      const list = byVideo.get(video) ?? [];
      list.push({ ...toReply(top), replies });
      byVideo.set(video, list);
    }
    const ids = [...byVideo.keys()].slice(0, 50);
    if (ids.length) {
      const v = new URL(`${YT}/videos`);
      v.searchParams.set('part', 'snippet,statistics');
      v.searchParams.set('id', ids.join(','));
      v.searchParams.set('key', key);
      for (const x of (await getJson(v, 'YouTube videos')).items ?? []) {
        const threads = byVideo.get(x.id) ?? [];
        out.posts.push({
          id: String(x.id),
          link: `https://www.youtube.com/watch?v=${encodeURIComponent(x.id)}`,
          text: clip(x.snippet?.title, 300),
          date: iso(x.snippet?.publishedAt),
          likes: x.statistics?.likeCount == null ? null : num(x.statistics.likeCount),
          commentCount: num(x.statistics?.commentCount) || threads.length,
          comments: byNewest(threads),
        });
      }
    }
  } catch (err) {
    out.note = (err as Error).message;
  }
  return out;
}

/** Every network's comments. One network failing never hides the others. */
export async function comments(env: SocialEnv): Promise<{ kind: 'comments'; networks: CommentNetwork[] }> {
  const networks = await Promise.all([facebookComments(env), instagramComments(env), youtubeComments(env)]);
  for (const n of networks) n.posts = n.posts.sort((a, b) => b.date.localeCompare(a.date));
  return { kind: 'comments', networks };
}

// ---------------------------------------------------------------- replying

const REPLY_NETWORKS = ['facebook', 'instagram', 'youtube'] as const;
type ReplyNetwork = (typeof REPLY_NETWORKS)[number];
/** Comment IDs are letters, digits and a few separators on every network. */
const ID = /^[A-Za-z0-9_.\-]{2,120}$/;

/** Checks a reply request from the page; throws CommentError with a plain reason. */
export function parseReply(raw: string): { network: ReplyNetwork; commentId: string; text: string } {
  let o: any;
  try {
    o = JSON.parse(raw);
  } catch {
    throw new CommentError('The reply was not valid.');
  }
  const network = String(o?.network ?? '').toLowerCase() as ReplyNetwork;
  if (!REPLY_NETWORKS.includes(network)) throw new CommentError('Replies work on Facebook, Instagram and YouTube.');
  const commentId = String(o?.commentId ?? '');
  if (!ID.test(commentId)) throw new CommentError('That comment could not be found.');
  const text = String(o?.text ?? '').replace(/\r/g, '').trim();
  if (!text) throw new CommentError('Write something first.');
  if (text.length > MAX_REPLY) throw new CommentError(`A reply can be at most ${MAX_REPLY} characters.`);
  return { network, commentId, text };
}

async function post(url: URL | string, init: RequestInit, label: string): Promise<any> {
  return getJson(url, label, init);
}

/** Posts one reply as the LogicManse Page / account. Returns the new reply's ID. */
export async function sendReply(env: SocialEnv, req: { network: ReplyNetwork; commentId: string; text: string }): Promise<{ id: string }> {
  try {
    if (req.network === 'facebook' || req.network === 'instagram') {
      const token = await accessTokenFor(env, 'meta');
      const u = new URL(`${GRAPH}/${encodeURIComponent(req.commentId)}/${req.network === 'facebook' ? 'comments' : 'replies'}`);
      const r = await post(u, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ message: req.text }) }, `${req.network === 'facebook' ? 'Facebook' : 'Instagram'} reply`);
      return { id: String(r.id ?? '') };
    }
    const token = await accessTokenFor(env, 'youtube');
    const r = await post(
      `${YT}/comments?part=snippet`,
      { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ snippet: { parentId: req.commentId, textOriginal: req.text } }) },
      'YouTube reply',
    );
    return { id: String(r.id ?? '') };
  } catch (err) {
    if (err instanceof OAuthError) throw new CommentError(err.message, 400);
    throw new CommentError(`${(err as Error).message}${/permission|\(#?\d+\)|403|scope/i.test((err as Error).message) ? ' The sign-in may need to be redone with comment permission: press the Connect button again.' : ''}`, 502);
  }
}
