// The Comments tab: every post with its comments and replies always shown,
// a detail page for one post, and a reply box under each comment. All text
// from a network is set with textContent, never as HTML.
import { safeLink, type Network } from './data';
import { NETWORK_SUPPORT, hashFor, routeOf, unanswered, type PostRow, type Reply, type Thread } from './comments';

const COLOR: Record<Network, string> = { Instagram: '#ff4d8d', Facebook: '#38bdf8', TikTok: '#12d6b0', YouTube: '#ffb020', Pinterest: '#7c5cff' };
const ORDER: readonly Network[] = ['Facebook', 'Instagram', 'YouTube', 'TikTok', 'Pinterest'];
const fmtN = (n: number) => n.toLocaleString('en-CA');
const n2 = (n: number | null) => (n == null ? '—' : fmtN(n));
const fmtDate = (s: string) => {
  // A plain day (from the snapshot) is read at noon so Toronto shows the same day.
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s);
  return Number.isNaN(t) ? '' : new Date(t).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Toronto' });
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, txt?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
}

export type CommentsEnv = {
  /** Posts one reply; resolves to the new reply, or throws with a plain reason. */
  onReply(network: Network, commentId: string, text: string): Promise<void>;
  onRefresh(): void;
  onConnect(network: string): void;
};

export type NetworkState = { network: Network; connected: boolean; canReply: boolean; note?: string };

export type CommentsData = { rows: PostRow[]; networks: NetworkState[]; fetchedAt?: Date; error?: string };

export type CommentsView = { update(data: CommentsData, hash: string): void; loading(): void };

const CONNECT_FOR: Partial<Record<Network, { key: string; label: string }>> = {
  Facebook: { key: 'meta', label: 'Connect Facebook and Instagram' },
  Instagram: { key: 'meta', label: 'Connect Facebook and Instagram' },
  YouTube: { key: 'youtube', label: 'Connect YouTube to reply' },
};

export function mountComments(root: HTMLElement, env: CommentsEnv): CommentsView {
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const state = { filter: 'All' as 'All' | Network, open: false, data: { rows: [], networks: [] } as CommentsData, hash: '#comments' };

  $('cm-refresh').addEventListener('click', () => env.onRefresh());
  root.querySelectorAll<HTMLButtonElement>('button[data-cm-filter]').forEach((b) => {
    b.addEventListener('click', () => {
      state.filter = (b.dataset.cmFilter as typeof state.filter) ?? 'All';
      draw();
    });
  });
  $<HTMLInputElement>('cm-only').addEventListener('change', () => draw());

  function avatar(name: string, mine: boolean) {
    const a = el('span', 'cm-avatar', (name.trim()[0] ?? '?').toUpperCase());
    if (mine) a.classList.add('cm-mine');
    a.setAttribute('aria-hidden', 'true');
    return a;
  }

  function message(r: Reply) {
    const box = el('div', `cm-msg${r.mine ? ' cm-msg-mine' : ''}`);
    const head = el('div', 'cm-msg-head');
    head.append(el('b', '', r.mine ? `${r.author} (you)` : r.author), el('span', 'lm-muted', [fmtDate(r.date), r.likes ? `${fmtN(r.likes)} like${r.likes === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')));
    const body = el('p', 'cm-text', r.text || '(no text)');
    box.append(avatar(r.author, r.mine), el('div', 'cm-msg-body'));
    box.lastElementChild!.append(head, body);
    return box;
  }

  function replyForm(row: PostRow, t: Thread, rerender: () => void) {
    const ns = state.data.networks.find((n) => n.network === row.network);
    const wrap = el('div', 'cm-reply');
    if (!ns?.canReply) {
      const c = CONNECT_FOR[row.network];
      if (c) {
        const b = el('button', 'ghost-btn', c.label);
        b.type = 'button';
        b.addEventListener('click', () => env.onConnect(c.key));
        wrap.append(el('span', 'lm-muted', 'Replies are off until you connect. '), b);
      }
      return wrap;
    }
    const area = el('textarea', 'cm-area');
    area.rows = 2;
    area.maxLength = 1000;
    area.placeholder = `Reply to ${t.author}…`;
    area.setAttribute('aria-label', `Reply to ${t.author}`);
    const send = el('button', 'ghost-btn', 'Send reply');
    send.type = 'button';
    const status = el('span', 'lm-muted cm-status');
    status.setAttribute('role', 'status');
    send.addEventListener('click', async () => {
      const text = area.value.trim();
      if (!text) {
        status.textContent = 'Write something first.';
        return;
      }
      send.disabled = true;
      area.disabled = true;
      status.textContent = 'Sending…';
      try {
        await env.onReply(row.network, t.id, text);
        t.replies.push({ id: `sent-${Date.now()}`, author: 'LogicManse', text, date: new Date().toISOString(), likes: 0, mine: true });
        rerender();
      } catch (err) {
        status.textContent = (err as Error).message || 'Could not send. Try again.';
        status.classList.add('cm-bad');
        send.disabled = false;
        area.disabled = false;
      }
    });
    const row2 = el('div', 'cm-reply-row');
    row2.append(send, status);
    wrap.append(area, row2);
    return wrap;
  }

  function threadsBlock(row: PostRow, rerender: () => void) {
    const list = el('div', 'cm-threads');
    if (!row.canRead) {
      list.append(el('p', 'lm-muted', NETWORK_SUPPORT[row.network].why ?? ''));
      return list;
    }
    if (!row.threads.length) {
      list.append(el('p', 'lm-muted', row.comments ? `${fmtN(row.comments)} comment${row.comments === 1 ? '' : 's'} counted, but none could be loaded. See the note above.` : 'No comments yet.'));
      return list;
    }
    for (const t of row.threads) {
      const th = el('div', 'cm-thread');
      th.append(message(t));
      if (t.replies.length) {
        const rs = el('div', 'cm-replies');
        for (const r of t.replies) rs.append(message(r));
        th.append(rs);
      }
      th.append(replyForm(row, t, rerender));
      list.append(th);
    }
    return list;
  }

  function statLine(row: PostRow) {
    const s = el('p', 'cm-stats lm-muted');
    const bits = [`${n2(row.likes)} likes`, `${n2(row.comments)} comments`];
    if (row.impressions != null) bits.push(`${fmtN(row.impressions)} views`);
    if (row.interactions != null) bits.push(`${fmtN(row.interactions)} interactions`);
    s.textContent = bits.join(' · ');
    return s;
  }

  function postCard(row: PostRow, detail: boolean) {
    const card = el('article', 'lm-card cm-post');
    const head = el('div', 'cm-post-head');
    const pill = el('span', 'lm-pill');
    const dot = el('i');
    dot.style.background = COLOR[row.network];
    pill.append(dot, row.network);
    head.append(pill, el('span', 'lm-muted', fmtDate(row.date)));
    const links = el('span', 'cm-links');
    if (!detail) {
      const d = el('a', '', 'Details');
      d.href = hashFor(row.network, row.id);
      links.append(d);
    }
    const href = safeLink(row.link);
    if (href) {
      const a = el('a', '', `Open on ${row.network}`);
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      links.append(a);
    }
    head.append(links);
    card.append(head, el(detail ? 'h3' : 'p', 'cm-post-text', row.text || '(no caption)'), statLine(row));
    const holder = el('div');
    const paint = () => holder.replaceChildren(threadsBlock(row, paint));
    paint();
    card.append(holder);
    return card;
  }

  function summaryCards() {
    const box = $('cm-networks');
    box.replaceChildren();
    for (const n of ORDER) {
      const st = state.data.networks.find((x) => x.network === n);
      const rows = state.data.rows.filter((r) => r.network === n);
      const sup = NETWORK_SUPPORT[n];
      const card = el('div', 'lm-card cm-net');
      card.style.setProperty('--lm-accent', COLOR[n]);
      const sumOf = (f: (r: PostRow) => number | null) => (rows.some((r) => f(r) != null) ? rows.reduce((a, r) => a + (f(r) ?? 0), 0) : null);
      card.append(el('span', 'lm-label', n), el('span', 'lm-big', n2(sumOf((r) => r.comments))), el('span', 'lm-muted', `comments · ${n2(sumOf((r) => r.likes))} likes · ${rows.length} posts`));
      let status = '';
      if (!sup.read) status = 'Counts only (no comment access from this network).';
      else if (!st?.connected) status = 'Not connected.';
      else if (st.note) status = st.note;
      else status = st.canReply ? 'Reading and replying are on.' : 'Read only. Connect to reply.';
      const p = el('span', `lm-muted cm-status-line${st?.note ? ' cm-bad' : ''}`, status);
      card.append(p);
      const c = CONNECT_FOR[n];
      if (c && sup.read && (!st?.connected || !st.canReply)) {
        const b = el('button', 'ghost-btn', c.label);
        b.type = 'button';
        b.addEventListener('click', () => env.onConnect(c.key));
        card.append(b);
      }
      box.append(card);
    }
  }

  function draw() {
    const route = routeOf(state.hash);
    const list = $('cm-list');
    const detail = $('cm-detail');
    const { rows } = state.data;
    $('cm-error').textContent = state.data.error ?? '';
    $('cm-error').hidden = !state.data.error;
    $('cm-fresh').textContent = state.data.fetchedAt ? `Loaded ${state.data.fetchedAt.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' })} Toronto time. Comments show up within a few minutes of being posted.` : '';

    if (route) {
      list.hidden = true;
      detail.hidden = false;
      detail.replaceChildren();
      const back = el('a', 'ghost-btn', '← All comments');
      back.href = '#comments';
      detail.append(back);
      const row = rows.find((r) => r.network === route.network && r.id === route.id);
      if (!row) detail.append(el('p', 'lm-muted', 'This post is not in the last 90 days of posts, or has not loaded yet.'));
      else {
        detail.append(postCard(row, true));
        const wait = unanswered(row).length;
        if (row.canRead) detail.append(el('p', 'lm-muted', wait ? `${wait} comment${wait === 1 ? '' : 's'} waiting for your reply.` : 'Every comment here has been answered.'));
      }
      return;
    }

    detail.hidden = true;
    list.hidden = false;
    summaryCards();
    root.querySelectorAll<HTMLButtonElement>('button[data-cm-filter]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.cmFilter ?? 'All') === state.filter)));
    const only = $<HTMLInputElement>('cm-only').checked;
    const shown = rows.filter((r) => (state.filter === 'All' || r.network === state.filter) && (!only || r.threads.length || (r.comments ?? 0) > 0));
    list.replaceChildren();
    const waiting = rows.reduce((a, r) => a + unanswered(r).length, 0);
    $('cm-lede').textContent = `${fmtN(rows.reduce((a, r) => a + (r.comments ?? 0), 0))} comments on ${fmtN(rows.length)} posts in the last 90 days. ${waiting ? `${fmtN(waiting)} waiting for your reply.` : 'Nothing is waiting for your reply.'}`;
    if (!shown.length) list.append(el('p', 'lm-muted', rows.length ? 'No posts match this filter.' : 'Nothing has loaded yet.'));
    for (const r of shown) list.append(postCard(r, false));
  }

  return {
    update(data, hash) {
      state.data = data;
      state.hash = hash;
      draw();
    },
    loading() {
      $('cm-fresh').textContent = 'Loading comments…';
    },
  };
}
