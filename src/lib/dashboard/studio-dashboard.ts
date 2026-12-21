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
  parseSnapshot,
  readStored,
  type Kind,
  type LiveKind,
  type Snapshots,
} from './data';
import { mountDashboard, type Dashboard, type SourceNote } from './render';

export const DASHBOARD_COLLECTION = 'dashboard';
const LIVE_PATH = '/api/dashboard/';

type Notify = (message: string, bad?: boolean) => void;

export type DashboardTab = { refresh(fresh?: boolean): Promise<void>; wipe(): void };

type LiveResult = { kind: LiveKind; snap?: Snapshots[LiveKind]; at?: Date; error?: string; notSetUp?: boolean };

/** Asks the Worker for one source's live numbers, as the signed-in admin. */
async function fetchLive(kind: LiveKind, user: User, fresh: boolean): Promise<LiveResult> {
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
    const body = (await res.json()) as { error?: string; fetchedAt?: string };
    if (!res.ok) return { kind, error: body.error || `answered ${res.status}` };
    return { kind, snap: parseSnapshot(kind, body) as Snapshots[LiveKind], at: body.fetchedAt ? new Date(body.fetchedAt) : new Date() };
  } catch (err) {
    return { kind, error: (err as Error).message || 'could not be reached' };
  }
}

export function openDashboard(db: Firestore, currentUser: () => User | null, notify: Notify): DashboardTab {
  let view: Dashboard;

  async function refresh(fresh = false) {
    const user = currentUser();
    const snaps: Snapshots = {};
    const notes: Partial<Record<Kind, SourceNote>> = {};
    const [stored, live] = await Promise.all([
      Promise.allSettled(KINDS.map((k) => getDoc(doc(db, DASHBOARD_COLLECTION, k)))),
      user ? Promise.all(LIVE_KINDS.map((k) => fetchLive(k, user, fresh))) : Promise.resolve([] as LiveResult[]),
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

    const errors: string[] = [];
    for (const r of live) {
      if (r.snap) {
        (snaps as Record<Kind, unknown>)[r.kind] = mergeLive(snaps[r.kind] as never, r.snap as never);
        notes[r.kind] = { live: true, at: r.at };
      } else if (r.error) errors.push(`${r.kind}: ${r.error}`);
    }
    if (errors.length) notify(`Live numbers missing for ${errors.join('; ')}. Showing the last loaded file instead.`, true);
    view.update(snaps, notes);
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

  view = mountDashboard({
    onLoadFiles: (files) => void loadFiles(files),
    onRefresh: () => refresh(true),
  });
  return { refresh, wipe: () => view.update({}, {}) };
}
