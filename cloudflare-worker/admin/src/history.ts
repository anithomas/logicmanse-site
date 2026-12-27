// A permanent day-by-day record of the key totals, so trends longer than the
// 30 days the live sources look back can be drawn. One KV key per source, so
// the four live calls that run in parallel never overwrite each other.
//
// Website and Etsy give one row per day (the live 30 days are re-saved on every
// read, so later corrections win). Buy clicks and downloads only exist as
// rolling totals, so those are kept once a day as "the last 30 / 14 days
// as of this day".

import { torontoDay } from './social';

export type HistoryRow = {
  date: string;
  visits?: number;
  pageViews?: number;
  orders?: number;
  revenue?: number;
  clicks30?: number;
  downloads14?: number;
};

export type HistoryEnv = { DASH_KV: KVNamespace };

const KEEP_DAYS = 800;
const KEY = (source: string) => `history:${source}`;
export const HISTORY_SOURCES = ['website', 'etsy', 'freebies'] as const;

type Body = Record<string, unknown>;
const rowsOf = (v: unknown): Body[] => (Array.isArray(v) ? v.filter((r): r is Body => !!r && typeof r === 'object') : []);
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The history rows one live answer contributes. Pure, so it can be tested. */
export function rowsFrom(source: string, body: Body, today = torontoDay()): HistoryRow[] {
  if (source === 'website') {
    const out: HistoryRow[] = rowsOf(body.daily).map((r) => ({ date: String(r.date), visits: n(r.visits), pageViews: n(r.pageViews) }));
    const clicks = rowsOf(body.clicks).reduce((s, r) => s + n(r.clicks), 0);
    out.push({ date: today, clicks30: clicks });
    return out;
  }
  if (source === 'etsy') return rowsOf(body.ordersDaily).map((r) => ({ date: String(r.date), orders: n(r.orders), revenue: n(r.revenue) }));
  if (source === 'freebies') {
    const t = rowsOf(body.totals).find((r) => r.metric === 'People downloads');
    return t ? [{ date: today, downloads14: n(t.value) }] : [];
  }
  return [];
}

export async function recordHistory(env: HistoryEnv, source: string, body: Body, today = torontoDay()): Promise<void> {
  if (!(HISTORY_SOURCES as readonly string[]).includes(source)) return;
  const fresh = rowsFrom(source, body, today).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date));
  if (!fresh.length) return;
  let kept: Record<string, HistoryRow> = {};
  try {
    kept = JSON.parse((await env.DASH_KV.get(KEY(source))) ?? '{}');
  } catch {
    kept = {};
  }
  for (const r of fresh) kept[r.date] = { ...kept[r.date], ...r };
  const days = Object.keys(kept).sort().slice(-KEEP_DAYS);
  await env.DASH_KV.put(KEY(source), JSON.stringify(Object.fromEntries(days.map((d) => [d, kept[d]]))));
}

/** Every saved day, oldest first, the sources merged. */
export async function readHistory(env: HistoryEnv): Promise<HistoryRow[]> {
  const merged = new Map<string, HistoryRow>();
  for (const source of HISTORY_SOURCES) {
    let kept: Record<string, HistoryRow> = {};
    try {
      kept = JSON.parse((await env.DASH_KV.get(KEY(source))) ?? '{}');
    } catch {
      continue;
    }
    for (const [date, r] of Object.entries(kept)) merged.set(date, { ...merged.get(date), ...r, date });
  }
  return [...merged.values()].sort((a, b) => a.date.localeCompare(b.date));
}
