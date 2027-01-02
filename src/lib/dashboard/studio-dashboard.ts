// The studio's Dashboard tab: reads the business snapshots from Firestore
// (admin-only, see firebase/firestore.rules), lays live numbers over them
// from the admin Worker where it is set up (cloudflare-worker/
// admin), and loads new snapshot files the admin picks.
// Loaded on demand, the first time the tab opens.
import { doc, getDoc, serverTimestamp, setDoc, type Firestore, type Timestamp } from 'firebase/firestore/lite';
import type { User } from 'firebase/auth';
import {
  KINDS,
  LIVE_KINDS,
  MAX_JSON,
  detectKind,
  mergeLive,
  mergeSocialLive,
  parseSnapshot,
  readStored,
  type HistoryRow,
  type Kind,
  type LiveKind,
  type Snapshots,
  parseSignups,
  type SignupsSnap,
} from './data';
import { mountDashboard, type Dashboard, type SourceNote } from './render';
import { EMPTY_MANUAL, parseManual, type Manual } from './manual';

export const DASHBOARD_COLLECTION = 'dashboard';
const LIVE_PATH = '/api/dashboard/';
/** The only places a Connect button may send the admin. */
export const CONSENT_PAGES = ['https://accounts.google.com/o/oauth2/v2/auth', 'https://www.pinterest.com/oauth/', 'https://www.facebook.com/v25.0/dialog/oauth', 'https://www.tiktok.com/v2/auth/authorize/', 'https://www.etsy.com/oauth/connect'];

type Notify = (message: string, bad?: boolean) => void;

export type DashboardTab = { refresh(fresh?: boolean): Promise<void>; wipe(): void };

type LiveResult = { kind: LiveKind; snap?: Snapshots[LiveKind]; networks?: string[]; at?: Date; error?: string; notSetUp?: boolean };

/** Asks the Worker for one source's live numbers, as the signed-in admin. */
export async function fetchLive(kind: LiveKind, user: User, fresh: boolean): Promise<LiveResult> {
  try {
    const token = await user.getIdToken();
    const res = await fetch(`${LIVE_PATH}${kind}${fresh ? '?fresh=1' : ''}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      credentials: 'same-origin', // carries the Cloudflare Access session cookie
      referrerPolicy: 'no-referrer',
    });
    const type = res.headers.get('Content-Type') ?? '';
    // Until the Worker is deployed, GitHub Pages answers this path with its 404 page.
    if (!type.includes('application/json')) return { kind, notSetUp: true };
    const body = (await res.json()) as { error?: string; fetchedAt?: string; live?: unknown };
    if (!res.ok) return { kind, error: body.error || `answered ${res.status}` };
    const networks = Array.isArray(body.live) ? body.live.filter((n): n is string => typeof n === 'string') : undefined;
    return { kind, snap: parseSnapshot(kind, body) as Snapshots[LiveKind], networks, at: body.fetchedAt ? new Date(body.fetchedAt) : new Date() };
  } catch (err) {
    return { kind, error: (err as Error).message || 'could not be reached' };
  }
}

export const authed = async (user: User, init: RequestInit = {}): Promise<RequestInit> => ({
  ...init,
  headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${await user.getIdToken()}` },
  cache: 'no-store',
  credentials: 'same-origin', // carries the Cloudflare Access session cookie
  referrerPolicy: 'no-referrer',
});

/** The saved day-by-day record of the key totals; empty when the Worker has none yet. */
async function fetchHistory(user: User): Promise<HistoryRow[]> {
  try {
    const res = await fetch(`${LIVE_PATH}history`, await authed(user));
    if (!res.ok || !(res.headers.get('Content-Type') ?? '').includes('application/json')) return [];
    const body = (await res.json()) as { history?: HistoryRow[] };
    return Array.isArray(body.history) ? body.history.filter((r) => r && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) : [];
  } catch {
    return [];
  }
}

/** The numbers typed in by the publisher (KDP, ads, costs, email list, reviews, targets). */
async function fetchManual(user: User): Promise<Manual | null> {
  try {
    const res = await fetch(`${LIVE_PATH}manual`, await authed(user));
    if (!res.ok || !(res.headers.get('Content-Type') ?? '').includes('application/json')) return null;
    return parseManual(((await res.json()) as { manual?: unknown }).manual);
  } catch {
    return null;
  }
}

/** Email sign-up counts from Reach; the note says why there are none. */
async function fetchSignups(user: User, fresh: boolean): Promise<{ snap: SignupsSnap | null; note?: string }> {
  try {
    const res = await fetch(`${LIVE_PATH}signups${fresh ? '?fresh=1' : ''}`, await authed(user));
    if (!(res.headers.get('Content-Type') ?? '').includes('application/json')) return { snap: null };
    const body = (await res.json()) as { error?: string };
    if (!res.ok) return { snap: null, note: body.error || `answered ${res.status}` };
    const snap = parseSignups(body);
    return snap ? { snap } : { snap: null, note: 'gave an answer in an unexpected shape' };
  } catch (err) {
    return { snap: null, note: (err as Error).message || 'could not be reached' };
  }
}

/** Weekly files the Monday run saved on the admin service (KV), by kind. */
async function fetchFiles(user: User): Promise<Partial<Record<Kind, { snap: Snapshots[Kind]; at: Date }>>> {
  try {
    const token = await user.getIdToken();
    const res = await fetch(`${LIVE_PATH}files`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      credentials: 'same-origin',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok || !(res.headers.get('Content-Type') ?? '').includes('application/json')) return {};
    const body = (await res.json()) as { files?: Record<string, { savedAt?: string }> };
    const out: Partial<Record<Kind, { snap: Snapshots[Kind]; at: Date }>> = {};
    for (const kind of KINDS) {
      const f = body.files?.[kind];
      if (!f?.savedAt) continue;
      try {
        out[kind] = { snap: parseSnapshot(kind, f) as Snapshots[Kind], at: new Date(f.savedAt) };
      } catch {
        // A file that fails the checks is ignored; Firestore's copy stays.
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Sends the admin to a network's own consent page (see oauth.ts in the Worker). */
export async function startConnect(user: User | null, network: string, notify: Notify) {
  if (!user) return;
  try {
    const res = await fetch(`/api/connect/${encodeURIComponent(network)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      cache: 'no-store',
      credentials: 'same-origin',
      referrerPolicy: 'no-referrer',
    });
    const body = (await res.json()) as { url?: string; error?: string };
    const url = body.url ?? '';
    if (!res.ok || !CONSENT_PAGES.some((p) => url.startsWith(p))) throw new Error(body.error || `answered ${res.status}`);
    window.location.assign(url);
  } catch (err) {
    notify(`Could not start the ${network} sign-in: ${(err as Error).message}`, true);
  }
}

export function openDashboard(db: Firestore, currentUser: () => User | null, notify: Notify): DashboardTab {
  let view: Dashboard;

  async function refresh(fresh = false) {
    const user = currentUser();
    const snaps: Snapshots = {};
    const notes: Partial<Record<Kind, SourceNote>> = {};
    const [stored, live, saved, history, manual, signups] = await Promise.all([
      Promise.allSettled(KINDS.map((k) => getDoc(doc(db, DASHBOARD_COLLECTION, k)))),
      user ? Promise.all(LIVE_KINDS.map((k) => fetchLive(k, user, fresh))) : Promise.resolve([] as LiveResult[]),
      user ? fetchFiles(user) : Promise.resolve({} as Awaited<ReturnType<typeof fetchFiles>>),
      user ? fetchHistory(user) : Promise.resolve([] as HistoryRow[]),
      user ? fetchManual(user) : Promise.resolve(null),
      user ? fetchSignups(user, fresh) : Promise.resolve({ snap: null } as Awaited<ReturnType<typeof fetchSignups>>),
    ]);

    let failed = 0;
    stored.forEach((res, i) => {
      const kind = KINDS[i];
      if (res.status === 'rejected') {
        failed++;
        return;
      }
      if (!res.value.exists()) return;
      const snap = readStored(kind, res.value.get('json'));
      if (snap) (snaps as Record<Kind, unknown>)[kind] = snap;
      const at = res.value.get('updatedAt') as Timestamp | undefined;
      notes[kind] = { live: false, at: at?.toDate?.() };
    });
    if (failed) notify('Could not read some of the saved dashboard numbers. Are the latest security rules published?', true);

    // The Monday run's copy on the admin service wins when it is newer.
    for (const kind of KINDS) {
      const f = saved[kind];
      if (!f) continue;
      const at = notes[kind]?.at;
      if (snaps[kind] && at && at >= f.at) continue;
      (snaps as Record<Kind, unknown>)[kind] = f.snap;
      notes[kind] = { live: false, at: f.at };
    }

    const errors: string[] = [];
    for (const r of live) {
      if (r.snap) {
        (snaps as Record<Kind, unknown>)[r.kind] =
          r.kind === 'social' ? mergeSocialLive(snaps.social, r.snap as never, r.networks ?? []) : mergeLive(snaps[r.kind] as never, r.snap as never);
        notes[r.kind] = { live: true, at: r.at };
      } else if (r.error && !(r.kind === 'social' && /not connected yet/.test(r.error))) errors.push(`${r.kind}: ${r.error}`);
    }
    if (errors.length) notify(`Live numbers missing for ${errors.join('; ')}. Showing the last loaded file instead.`, true);
    if (signups.note) notify(`Email sign-ups missing: ${signups.note}`, true);
    view.update(snaps, notes, { history, signups: signups.snap, ...(manual ? { manual } : {}) });
  }

  async function loadFiles(files: File[]) {
    const user = currentUser();
    if (!user) return;
    const ready: [Kind, string][] = [];
    for (const f of files) {
      try {
        if (f.size > MAX_JSON * 2) throw new Error(`${f.name} is too large.`);
        const parsed: unknown = JSON.parse(await f.text());
        const kind = detectKind(parsed);
        if (!kind) throw new Error(`${f.name} is not one of the dashboard's snapshot files.`);
        const json = JSON.stringify({ kind, ...parseSnapshot(kind, parsed) });
        if (json.length > MAX_JSON) throw new Error(`${f.name} is too large to store.`);
        ready.push([kind, json]);
      } catch (err) {
        notify(err instanceof SyntaxError ? `${f.name} is not valid JSON.` : (err as Error).message, true);
        return;
      }
    }
    try {
      for (const [kind, json] of ready) {
        await setDoc(doc(db, DASHBOARD_COLLECTION, kind), { json, updatedAt: serverTimestamp(), updatedBy: user.uid });
      }
      notify(`Loaded ${ready.map(([k]) => k).join(', ')}.`);
    } catch {
      notify('Firestore refused the new numbers. Are you signed in as the admin, and are the latest rules published?', true);
    }
    await refresh();
  }

  const connect = (network: string) => startConnect(currentUser(), network, notify);

  view = mountDashboard({
    onLoadFiles: (files) => void loadFiles(files),
    onRefresh: () => refresh(true),
    onConnect: (network) => void connect(network),
    onSaveManual: async (next) => {
      const user = currentUser();
      if (!user) throw new Error('You are signed out.');
      const res = await fetch(`${LIVE_PATH}manual`, await authed(user, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }));
      const body = (await res.json().catch(() => ({}))) as { manual?: unknown; error?: string };
      if (!res.ok) throw new Error(body.error || `The save answered ${res.status}.`);
      return parseManual(body.manual);
    },
  });
  return { refresh, wipe: () => view.update({}, {}, { history: [], manual: EMPTY_MANUAL, signups: null }) };
}
