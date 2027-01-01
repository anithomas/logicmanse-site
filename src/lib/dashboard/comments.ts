// Comments and replies for the studio's Comments tab: checks what the admin
// Worker sends, and joins it with the social snapshot's posts so every post
// (also those on networks that give no comments) has one row.
import { NETWORKS, type Network, type Post } from './data';

export type Reply = { id: string; author: string; text: string; date: string; likes: number; mine: boolean };
export type Thread = Reply & { replies: Reply[] };
export type CommentNetwork = {
  network: Network;
  connected: boolean;
  canReply: boolean;
  note?: string;
};
export type FeedPost = { id: string; link: string; text: string; date: string; likes: number | null; commentCount: number; comments: Thread[] };
export type Feed = { networks: (CommentNetwork & { posts: FeedPost[] })[]; fetchedAt?: string };

/** What each network lets this studio do, said in words on the page. */
export const NETWORK_SUPPORT: Record<Network, { read: boolean; reply: boolean; why?: string }> = {
  Facebook: { read: true, reply: true },
  Instagram: { read: true, reply: true },
  YouTube: { read: true, reply: true },
  TikTok: { read: false, reply: false, why: "TikTok does not let apps like this read or answer comments. The counts shown come from TikTok; open the video on TikTok to see and reply." },
  Pinterest: { read: false, reply: false, why: 'Pinterest does not let apps read or answer comments. Open the pin on Pinterest to see and reply.' },
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const countOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
const day = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : '');

const reply = (v: unknown): Reply | null => {
  if (!isObj(v) || typeof v.id !== 'string' || !v.id) return null;
  return { id: v.id.slice(0, 120), author: text(v.author, 80) || 'Someone', text: text(v.text, 2000), date: day(v.date), likes: count(v.likes), mine: v.mine === true };
};

/** Reads the Worker's answer; anything that does not fit is dropped, never guessed. */
export function parseFeed(o: unknown): Feed {
  if (!isObj(o) || !Array.isArray(o.networks)) throw new Error('The comments answer was not in the expected form.');
  const networks: Feed['networks'] = [];
  for (const n of o.networks) {
    if (!isObj(n) || !(NETWORKS as readonly string[]).includes(String(n.network))) continue;
    const posts: FeedPost[] = [];
    for (const p of Array.isArray(n.posts) ? n.posts.slice(0, 200) : []) {
      if (!isObj(p) || typeof p.id !== 'string' || !p.id) continue;
      const comments: Thread[] = [];
      for (const c of Array.isArray(p.comments) ? p.comments.slice(0, 200) : []) {
        const top = reply(c);
        if (!top) continue;
        const replies = (isObj(c) && Array.isArray(c.replies) ? c.replies.slice(0, 200) : []).map(reply).filter((r): r is Reply => !!r);
        comments.push({ ...top, replies });
      }
      posts.push({
        id: p.id.slice(0, 200),
        link: text(p.link, 500),
        text: text(p.text, 300),
        date: day(p.date),
        likes: countOrNull(p.likes),
        commentCount: count(p.commentCount),
        comments,
      });
    }
    networks.push({
      network: n.network as Network,
      connected: n.connected === true,
      canReply: n.canReply === true,
      ...(typeof n.note === 'string' && n.note ? { note: n.note.slice(0, 400) } : {}),
      posts,
    });
  }
  return { networks, ...(typeof o.fetchedAt === 'string' ? { fetchedAt: o.fetchedAt } : {}) };
}

export type PostRow = {
  network: Network;
  id: string;
  date: string;
  text: string;
  link: string;
  impressions: number | null;
  interactions: number | null;
  likes: number | null;
  /** The network's count of comments (which can be more than the threads loaded). */
  comments: number | null;
  threads: Thread[];
  /** Whether this network's comments could be read at all. */
  canRead: boolean;
};

/** Every post from the social snapshot and the comments feed, newest first. */
export function joinPosts(feed: Feed | null, posts: readonly Post[]): PostRow[] {
  const rows = new Map<string, PostRow>();
  const key = (n: string, id: string) => `${n}|${id}`;
  for (const p of posts) {
    if (!(NETWORKS as readonly string[]).includes(p.network) || !p.id) continue;
    const network = p.network as Network;
    rows.set(key(network, p.id), {
      network,
      id: p.id,
      date: p.date,
      text: p.text,
      link: p.link,
      impressions: p.impressions,
      interactions: p.interactions,
      likes: p.likes,
      comments: p.comments,
      threads: [],
      canRead: NETWORK_SUPPORT[network].read,
    });
  }
  for (const n of feed?.networks ?? []) {
    for (const p of n.posts) {
      const k = key(n.network, p.id);
      const row = rows.get(k);
      if (row) {
        row.threads = p.comments;
        row.likes = p.likes ?? row.likes;
        row.comments = Math.max(p.commentCount, row.comments ?? 0);
      } else {
        rows.set(k, {
          network: n.network,
          id: p.id,
          date: p.date.slice(0, 10),
          text: p.text,
          link: p.link,
          impressions: null,
          interactions: null,
          likes: p.likes,
          comments: p.commentCount,
          threads: p.comments,
          canRead: true,
        });
      }
    }
  }
  return [...rows.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** Comments no one on the team has answered yet: the newest message in the thread is not ours. */
export function unanswered(row: PostRow): Thread[] {
  return row.threads.filter((t) => !t.mine && !t.replies.some((r) => r.mine));
}

export const routeOf = (hash: string): { network: Network; id: string } | null => {
  const m = /^#comments\/([a-z]+)\/(.+)$/.exec(hash);
  if (!m) return null;
  const network = NETWORKS.find((n) => n.toLowerCase() === m[1]);
  if (!network) return null;
  try {
    return { network, id: decodeURIComponent(m[2]) };
  } catch {
    return null;
  }
};

export const hashFor = (network: string, id: string) => `#comments/${network.toLowerCase()}/${encodeURIComponent(id)}`;
