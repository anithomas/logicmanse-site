// The studio's Dashboard tab: reads the business snapshots from Firestore
// (admin-only, see firebase/firestore.rules) and loads new ones from files
// the admin picks. Loaded on demand, the first time the tab opens.
import { doc, getDoc, serverTimestamp, setDoc, type Firestore, type Timestamp } from 'firebase/firestore/lite';
import { KINDS, MAX_JSON, detectKind, parseSnapshot, readStored, type Kind, type Snapshots } from './data';
import { mountDashboard, type Dashboard } from './render';

export const DASHBOARD_COLLECTION = 'dashboard';

type Notify = (message: string, bad?: boolean) => void;

export type DashboardTab = { refresh(): Promise<void>; wipe(): void };

export function openDashboard(db: Firestore, uid: () => string | null, notify: Notify): DashboardTab {
  let view: Dashboard;

  async function refresh() {
    const snaps: Snapshots = {};
    const updated: Partial<Record<Kind, Date>> = {};
    const results = await Promise.allSettled(KINDS.map((k) => getDoc(doc(db, DASHBOARD_COLLECTION, k))));
    let failed = 0;
    results.forEach((res, i) => {
      const kind = KINDS[i];
      if (res.status === 'rejected') {
        failed++;
        return;
      }
      if (!res.value.exists()) return;
      const snap = readStored(kind, res.value.get('json'));
      if (snap) (snaps as Record<Kind, unknown>)[kind] = snap;
      const at = res.value.get('updatedAt') as Timestamp | undefined;
      if (at?.toDate) updated[kind] = at.toDate();
    });
    if (failed) notify('Could not read some of the dashboard numbers. Are the latest security rules published?', true);
    view.update(snaps, updated);
  }

  async function loadFiles(files: File[]) {
    const user = uid();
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
        await setDoc(doc(db, DASHBOARD_COLLECTION, kind), { json, updatedAt: serverTimestamp(), updatedBy: user });
      }
      notify(`Loaded ${ready.map(([k]) => k).join(', ')}.`);
    } catch {
      notify('Firestore refused the new numbers. Are you signed in as the admin, and are the latest rules published?', true);
    }
    await refresh();
  }

  view = mountDashboard((files) => void loadFiles(files));
  return { refresh, wipe: () => view.update({}, {}) };
}
