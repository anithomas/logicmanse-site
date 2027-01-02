// The studio's "Last 48 hours" tab. Loaded on demand, the first time it opens.
import type { User } from 'firebase/auth';
import { authed } from './studio-dashboard';
import { parseRecent, type RecentData } from './recent';
import { mountRecent, type RecentView } from './recent-view';

export type RecentTab = { show(fresh?: boolean): Promise<void>; wipe(): void };

export function openRecent(root: HTMLElement, currentUser: () => User | null): RecentTab {
  let view: RecentView;
  let loaded = false;

  async function load(fresh: boolean) {
    const user = currentUser();
    if (!user) return;
    view.loading();
    try {
      const res = await fetch(`/api/dashboard/recent${fresh ? '?fresh=1' : ''}`, { ...(await authed(user)), method: 'GET' });
      if (!(res.headers.get('Content-Type') ?? '').includes('application/json')) throw new Error('The admin service is not set up yet.');
      const body = (await res.json()) as { error?: string; fetchedAt?: string };
      if (!res.ok) throw new Error(body.error || `answered ${res.status}`);
      const data: RecentData = parseRecent(body);
      data.fetchedAt = body.fetchedAt ? new Date(body.fetchedAt) : new Date();
      view.update(data);
    } catch (err) {
      view.update(null, `The last 48 hours could not be loaded: ${(err as Error).message}`);
    }
    loaded = true;
  }

  view = mountRecent(root, { onRefresh: () => void load(true) });
  return {
    async show(fresh = false) {
      // Opening the tab always asks again: it is used minutes after posting.
      await load(fresh || loaded);
    },
    wipe() {
      loaded = false;
      view.update(null);
    },
  };
}
