// The "Last 48 hours" tab's data: the Worker's answer checked field by field
// before the page uses it. A section that failed or is missing stays
// "unavailable" with its reason; it is never turned into a zero.

export type Gain = { since: string; views: number | null; likes: number | null; comments: number | null };
export type RecentPost = {
  network: string;
  format: string;
  date: string;
  text: string;
  link: string;
  isNew: boolean;
  views: number | null;
  likes: number | null;
  comments: number | null;
  gain: Gain | null;
};

export type Section<T> = { ok: true; data: T } | { ok: false; reason: string };

export type RecentData = {
  website: Section<{ visits: number; prevVisits: number; pageViews: number; hourly: { t: string; visits: number }[]; referrers: { source: string; visits: number }[]; pages: { path: string; visits: number }[] }>;
  clicks: Section<{ total: number; prevTotal: number; rows: { store: string; book: string; clicks: number }[] }>;
  downloads: Section<{ total: number; prevTotal: number; items: { freebie: string; downloads: number }[] }>;
  etsy: Section<{ orders: number; prevOrders: number; revenue: number; recent: { at: string; items: string[] }[] }>;
  posts: Section<RecentPost[]>;
  limits: string[];
  fetchedAt?: Date;
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const int = (v: unknown) => num(v) ?? 0;
const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Only links to the networks' own sites, never a script or other address. */
export const safeHttps = (s: string) => (/^https:\/\/[^\s"'<>]+$/.test(s) ? s : '');

function section<T>(raw: unknown, read: (o: Obj) => T): Section<T> {
  if (!isObj(raw)) return { ok: false, reason: 'No answer came back for this part.' };
  if (typeof raw.error === 'string') return { ok: false, reason: raw.error.slice(0, 240) };
  try {
    return { ok: true, data: read(raw) };
  } catch {
    return { ok: false, reason: 'This part came back in a shape the page does not recognise.' };
  }
}

export function parseRecent(raw: unknown): RecentData {
  const o = isObj(raw) ? raw : {};
  const posts = isObj(o.posts) && Array.isArray(o.posts.list) ? { list: o.posts.list } : o.posts;
  return {
    website: section(o.website, (w) => ({
      visits: int(w.visits),
      prevVisits: int(w.prevVisits),
      pageViews: int(w.pageViews),
      hourly: arr(w.hourly).map((h) => ({ t: str(h.t, 40), visits: int(h.visits) })).filter((h) => !Number.isNaN(Date.parse(h.t))),
      referrers: arr(w.referrers).map((r) => ({ source: str(r.source, 80), visits: int(r.visits) })),
      pages: arr(w.pages).map((p) => ({ path: str(p.path, 120), visits: int(p.visits) })),
    })),
    clicks: section(o.clicks, (c) => ({
      total: int(c.total),
      prevTotal: int(c.prevTotal),
      rows: arr(c.rows).map((r) => ({ store: str(r.store, 20), book: str(r.book, 60), clicks: int(r.clicks) })),
    })),
    downloads: section(o.downloads, (d) => ({
      total: int(d.total),
      prevTotal: int(d.prevTotal),
      items: arr(d.items).map((i) => ({ freebie: str(i.freebie, 120), downloads: int(i.downloads) })),
    })),
    etsy: section(o.etsy, (e) => ({
      orders: int(e.orders),
      prevOrders: int(e.prevOrders),
      revenue: int(e.revenue),
      recent: arr(e.recent).map((r) => ({ at: str(r.at, 40), items: Array.isArray(r.items) ? r.items.map((t) => str(t, 120)).slice(0, 4) : [] })),
    })),
    posts: section(posts, (p) =>
      arr(p.list).map((x) => {
        const g = isObj(x.gain) ? x.gain : null;
        return {
          network: str(x.network, 20),
          format: str(x.format, 30),
          date: str(x.date, 10),
          text: str(x.text),
          link: safeHttps(str(x.link, 500)),
          isNew: x.isNew === true,
          views: num(x.views),
          likes: num(x.likes),
          comments: num(x.comments),
          gain: g ? { since: str(g.since, 40), views: num(g.views), likes: num(g.likes), comments: num(g.comments) } : null,
        };
      }),
    ),
    limits: Array.isArray((o as Obj).limits) ? ((o as Obj).limits as unknown[]).map((l) => str(l, 400)).filter(Boolean).slice(0, 8) : [],
  };
}

/** "+12 (up from 8)" / "same as the 48 hours before" / "down 3 from 9". */
export function changeLine(now: number, before: number, unit = ''): string {
  const u = unit ? ` ${unit}` : '';
  if (now === before) return `same as the 48 hours before (${before}${u})`;
  if (before === 0) return `up from none in the 48 hours before`;
  const diff = now - before;
  const pct = Math.round((Math.abs(diff) / before) * 100);
  return `${diff > 0 ? 'up' : 'down'} ${Math.abs(diff)}${u} (${pct}%) from ${before}`;
}
