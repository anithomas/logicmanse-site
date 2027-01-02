// The "Last 48 hours" tab: one column of cards that reads well on a phone.
// All text from the networks is set with textContent, never as HTML.
import { changeLine, type RecentData, type RecentPost, type Section } from './recent';

const fmtN = (n: number) => n.toLocaleString('en-CA');
const count = (n: number | null, word: string) => (n == null ? `${word}: not shown` : `${fmtN(n)} ${word}`);
const time = (s: string) => {
  const t = Date.parse(s);
  return Number.isNaN(t) ? '' : new Date(t).toLocaleString('en-CA', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' });
};
const day = (s: string) => {
  const t = Date.parse(`${s}T12:00:00Z`);
  return Number.isNaN(t) ? s : new Date(t).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Toronto' });
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, txt?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
}

export type RecentView = { update(data: RecentData | null, error?: string): void; loading(): void };

function card(title: string): HTMLElement {
  const c = el('section', 'lm-card rc-card');
  c.append(el('h3', '', title));
  return c;
}

/** A headline number with its change, or the reason it could not be read. */
function kpi(label: string, s: Section<unknown>, big: (d: any) => string, sub: (d: any) => string): HTMLElement {
  const c = el('div', 'lm-card lm-kpi');
  c.append(el('span', 'lm-label', label));
  if (!s.ok) {
    c.append(el('span', 'rc-unavail', 'Not available'), el('span', 'lm-muted', s.reason));
    return c;
  }
  c.append(el('span', 'lm-big', big(s.data)), el('span', 'lm-muted', sub(s.data)));
  return c;
}

function unavailable(c: HTMLElement, reason: string) {
  c.append(el('p', 'lm-muted', `Not available right now: ${reason}`));
}

function bars(hourly: { t: string; visits: number }[]): HTMLElement {
  const max = Math.max(1, ...hourly.map((h) => h.visits));
  const wrap = el('div', 'rc-bars');
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', `Visits per hour over the last ${hourly.length} hours, busiest hour ${max}.`);
  for (const h of hourly) {
    const b = el('i', h.visits ? 'rc-bar' : 'rc-bar rc-bar-0');
    b.style.height = `${Math.max(h.visits ? 6 : 2, Math.round((h.visits / max) * 100))}%`;
    b.title = `${time(h.t)}: ${h.visits} visit${h.visits === 1 ? '' : 's'}`;
    wrap.append(b);
  }
  return wrap;
}

function postCard(p: RecentPost): HTMLElement {
  const c = el('article', `lm-card rc-post${p.isNew ? ' rc-new' : ''}`);
  const head = el('div', 'rc-post-head');
  head.append(el('b', '', p.network), el('span', 'lm-muted', [p.format, day(p.date)].filter(Boolean).join(' · ')));
  if (p.link) {
    const a = el('a', 'rc-open', 'Open ↗');
    a.href = p.link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    head.append(a);
  }
  c.append(head, el('p', 'rc-post-text', p.text || '(no caption)'));
  c.append(el('p', 'rc-stats', [count(p.views, 'views'), count(p.likes, 'likes'), count(p.comments, 'comments')].join(' · ')));
  if (p.gain) {
    const g = [p.gain.views != null ? `+${fmtN(p.gain.views)} views` : '', p.gain.likes != null ? `+${fmtN(p.gain.likes)} likes` : '', p.gain.comments != null ? `+${fmtN(p.gain.comments)} comments` : ''].filter(Boolean).join(' · ');
    c.append(el('p', 'rc-gain', `Since ${time(p.gain.since)}: ${g || 'no change'}`));
  } else {
    c.append(el('p', 'lm-muted', 'Gains show after two hourly checks have seen this post.'));
  }
  return c;
}

export function mountRecent(root: HTMLElement, env: { onRefresh(): void }): RecentView {
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  $('rc-refresh').addEventListener('click', () => env.onRefresh());
  const body = $('rc-body');

  return {
    loading() {
      $('rc-lede').textContent = 'Loading the last 48 hours…';
      ($('rc-refresh') as HTMLButtonElement).disabled = true;
    },
    update(data, error) {
      ($('rc-refresh') as HTMLButtonElement).disabled = false;
      const err = $('rc-error');
      err.hidden = !error;
      err.textContent = error ?? '';
      body.replaceChildren();
      if (!data) {
        $('rc-lede').textContent = 'No numbers loaded.';
        return;
      }
      $('rc-lede').textContent = `The last 48 hours, each number against the 48 hours before it${data.fetchedAt ? `. Read ${time(data.fetchedAt.toISOString())}` : ''}`;

      const kpis = el('div', 'lm-kpis');
      kpis.append(
        kpi('Site visits', data.website, (d) => fmtN(d.visits), (d) => changeLine(d.visits, d.prevVisits)),
        kpi('Store button clicks', data.clicks, (d) => fmtN(d.total), (d) => changeLine(d.total, d.prevTotal)),
        kpi('Free downloads', data.downloads, (d) => fmtN(d.total), (d) => changeLine(d.total, d.prevTotal)),
        kpi('Etsy orders', data.etsy, (d) => fmtN(d.orders), (d) => `${changeLine(d.orders, d.prevOrders)} · CA$${d.revenue.toFixed(2)} of items`),
      );
      body.append(kpis);

      // Posts: new ones first, then the rest of the week that may still be moving.
      const posts = card('Posts');
      if (!data.posts.ok) unavailable(posts, data.posts.reason);
      else {
        const fresh = data.posts.data.filter((p) => p.isNew);
        const older = data.posts.data.filter((p) => !p.isNew);
        posts.append(el('p', 'lm-muted', fresh.length ? `${fresh.length} posted in the last two or three days.` : 'Nothing new was posted in the last two or three days.'));
        const list = el('div', 'rc-posts');
        for (const p of fresh) list.append(postCard(p));
        if (older.length) {
          list.append(el('h4', 'rc-sub', 'Earlier this week'));
          for (const p of older.slice(0, 8)) list.append(postCard(p));
        }
        posts.append(list);
      }
      body.append(posts);

      const web = card('Visits, hour by hour');
      if (!data.website.ok) unavailable(web, data.website.reason);
      else {
        web.append(el('p', 'lm-muted', 'Oldest hour on the left, now on the right. Tap or hover a bar for its hour. The newest hour is still filling in.'), bars(data.website.data.hourly));
      }
      body.append(web);

      const grid = el('div', 'lm-grid2');
      const where = card('Where visitors came from');
      if (!data.website.ok) unavailable(where, data.website.reason);
      else table(where, ['Source', 'Visits'], data.website.data.referrers.map((r) => [r.source, fmtN(r.visits)]), 'No visits recorded.');
      const pages = card('Pages they opened');
      if (!data.website.ok) unavailable(pages, data.website.reason);
      else table(pages, ['Page', 'Visits'], data.website.data.pages.map((p) => [p.path, fmtN(p.visits)]), 'No visits recorded.');
      const clicks = card('Store button clicks');
      if (!data.clicks.ok) unavailable(clicks, data.clicks.reason);
      else table(clicks, ['Book', 'Store', 'Clicks'], data.clicks.data.rows.map((r) => [r.book, r.store, fmtN(r.clicks)]), 'No store clicks.');
      const dl = card('Free downloads');
      if (!data.downloads.ok) unavailable(dl, data.downloads.reason);
      else table(dl, ['File', 'Downloads'], data.downloads.data.items.map((i) => [i.freebie, fmtN(i.downloads)]), 'No downloads.');
      const etsy = card('Etsy orders');
      if (!data.etsy.ok) unavailable(etsy, data.etsy.reason);
      else table(etsy, ['When', 'Bought'], data.etsy.data.recent.map((r) => [time(r.at), r.items.join(', ')]), 'No orders.');
      grid.append(where, pages, clicks, dl, etsy);
      body.append(grid);

      if (data.limits.length) {
        const lim = card('What this can and cannot show');
        const ul = el('ul', 'rc-limits');
        for (const l of data.limits) ul.append(el('li', 'lm-muted', l));
        lim.append(ul);
        body.append(lim);
      }
    },
  };
}

function table(into: HTMLElement, heads: string[], rows: string[][], empty: string) {
  if (!rows.length) {
    into.append(el('p', 'lm-muted', empty));
    return;
  }
  const wrap = el('div', 'lm-tablewrap');
  const t = el('table', 'lm-table');
  const tr = el('tr');
  heads.forEach((h, i) => tr.append(el('th', i === heads.length - 1 && heads.length > 2 ? 'n' : '', h)));
  t.append(el('thead')).firstElementChild!.append(tr);
  const tb = el('tbody');
  for (const r of rows) {
    const row = el('tr');
    r.forEach((c, i) => row.append(el('td', i === r.length - 1 && heads[i] !== 'Bought' && heads.length === 2 ? 'n' : '', c)));
    tb.append(row);
  }
  t.append(tb);
  wrap.append(t);
  into.append(wrap);
}
