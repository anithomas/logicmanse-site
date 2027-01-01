// The studio's Comments tab: loads each network's comments and the social
// snapshot's posts from the admin Worker, and posts replies through it.
// Loaded on demand, the first time the tab opens.
import type { User } from 'firebase/auth';
import { authed, fetchLive, startConnect } from './studio-dashboard';
import { parseFeed, joinPosts, type Feed } from './comments';
import { mountComments, type CommentsView } from './comments-view';
import type { SocialSnap } from './data';

type Notify = (message: string, bad?: boolean) => void;

export type CommentsTab = { show(hash: string, fresh?: boolean): Promise<void>; wipe(): void };

export function openComments(root: HTMLElement, currentUser: () => User | null, notify: Notify): CommentsTab {
  let view: CommentsView;
  let feed: Feed | null = null;
  let posts: SocialSnap['posts'] = [];
  let at: Date | undefined;
  let error: string | undefined;
  let loaded = false;
  let hash = '#comments';

  const paint = () =>
    view.update(
      {
        rows: joinPosts(feed, posts),
        networks: feed?.networks.map(({ network, connected, canReply, note }) => ({ network, connected, canReply, ...(note ? { note } : {}) })) ?? [],
        ...(at ? { fetchedAt: at } : {}),
        ...(error ? { error } : {}),
      },
      hash,
    );

  async function load(fresh: boolean) {
    const user = currentUser();
    if (!user) return;
    view.loading();
    error = undefined;
    const [social, res] = await Promise.all([
      fetchLive('social', user, fresh),
      fetch(`/api/comments${fresh ? '?fresh=1' : ''}`, { ...(await authed(user)), method: 'GET' })
        .then(async (r) => {
          if (!(r.headers.get('Content-Type') ?? '').includes('application/json')) throw new Error('The admin service is not set up yet.');
          const body = (await r.json()) as { error?: string };
          if (!r.ok) throw new Error(body.error || `answered ${r.status}`);
          return body;
        })
        .catch((err: Error) => ({ failed: err.message })),
    ]);
    if (social.snap) posts = (social.snap as SocialSnap).posts;
    if ('failed' in res) {
      error = `Comments could not be loaded: ${res.failed}`;
    } else {
      feed = parseFeed(res);
      at = new Date();
    }
    loaded = true;
  }

  view = mountComments(root, {
    onRefresh: () => void load(true).then(paint),
    onConnect: (network) => void startConnect(currentUser(), network, notify),
    onReply: async (network, commentId, text) => {
      const user = currentUser();
      if (!user) throw new Error('You are signed out.');
      const res = await fetch('/api/comments/reply', await authed(user, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ network: network.toLowerCase(), commentId, text }) }));
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || `The reply answered ${res.status}.`);
      notify(`Reply posted on ${network}.`);
    },
  });

  return {
    async show(h, fresh = false) {
      hash = h;
      if (!loaded || fresh) await load(fresh);
      paint();
    },
    wipe() {
      feed = null;
      posts = [];
      loaded = false;
      view.update({ rows: [], networks: [] }, '#comments');
    },
  };
}
