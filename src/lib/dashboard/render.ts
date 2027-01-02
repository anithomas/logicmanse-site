// Draws the business dashboard (src/components/StudioDashboard.astro) from
// the snapshots. Every value from a snapshot goes in through textContent or
// an SVG attribute, never as HTML, and only http(s) links are clickable.
import * as d3 from 'd3';
import {
  NETWORKS,
  changeText,
  compareHistory,
  etsyByMonth,
  funnel,
  metricOf,
  money,
  periodOf,
  previousPeriod,
  safeLink,
  scorecard,
  socialView,
  visitsByPath,
  weekCompare,
  type Compare,
  type HistoryRow,
  type Meta,
  type Network,
  type Snapshots,
  type SignupsSnap,
  type SocialView,
  type Tracked,
} from './data';
import { summarize, type Summary } from './summary';
import { latest, moneyByMonth, parseManual, EMPTY_MANUAL, type Manual } from './manual';

const COLORS = { pink: '#ff4d8d', sky: '#38bdf8', mint: '#12d6b0', sun: '#ffb020', violet: '#7c5cff' };
const SERIES = [COLORS.pink, COLORS.sky, COLORS.mint, COLORS.sun, COLORS.violet];
const NET_COLOR: Record<Network, string> = {
  Instagram: COLORS.pink,
  Facebook: COLORS.sky,
  TikTok: COLORS.mint,
  YouTube: COLORS.sun,
  Pinterest: COLORS.violet,
};
const netColor = (n: string) => NET_COLOR[n as Network] ?? COLORS.sky;

const fmtN = d3.format(',');
const fmtS = (v: number) => (Math.abs(v) >= 10000 ? d3.format('.3~s')(v).replace('G', 'B') : fmtN(v));
const fmtMoney = d3.format(',.2f');
const fmtPct = (v: number) => (v >= 0.1 ? d3.format('.0%')(v) : v >= 0.001 ? d3.format('.1%')(v) : d3.format('.2%')(v));
const parseDay = d3.timeParse('%Y-%m-%d');
const fmtDay = (s: string) => d3.timeFormat('%b %-d')(parseDay(s)!);
const nOr = (v: number | null | undefined) => (v == null ? '—' : fmtN(v));

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const setText = (id: string, text: string) => {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
};

type Tip = { show(ev: PointerEvent, lines: [string, string | null][]): void; hide(): void };

function makeTip(el: HTMLElement): Tip {
  const tip = document.createElement('div');
  tip.className = 'lm-tip';
  tip.hidden = true;
  el.append(tip);
  return {
    show(ev, lines) {
      tip.replaceChildren();
      lines.forEach(([label, value], i) => {
        const line = document.createElement('div');
        const b = document.createElement('b');
        if (i === 0 && value == null) b.textContent = label;
        else {
          line.append(`${label}: `);
          b.textContent = value ?? '';
        }
        line.append(b);
        tip.append(line);
      });
      tip.hidden = false;
      const box = el.getBoundingClientRect();
      const x = ev.clientX - box.left;
      const y = ev.clientY - box.top;
      tip.style.left = `${Math.max(0, Math.min(box.width - tip.offsetWidth, x + 12))}px`;
      tip.style.top = `${Math.max(0, y - tip.offsetHeight - 10)}px`;
    },
    hide() {
      tip.hidden = true;
    },
  };
}

function note(el: HTMLElement, text: string) {
  el.replaceChildren();
  const p = document.createElement('p');
  p.className = 'lm-muted';
  p.textContent = text;
  el.append(p);
}

const NO_DATA = 'No numbers loaded for this part yet.';

// ---------------------------------------------------------------- charts

function spark(el: HTMLElement, rows: { date: string; v: number }[], color: string) {
  el.replaceChildren();
  const pts = rows.map((r) => ({ date: parseDay(r.date)!, v: r.v })).filter((r) => r.date);
  if (pts.length < 2) return;
  const w = el.clientWidth || 160;
  const h = 38;
  const x = d3.scaleTime().domain(d3.extent(pts, (r) => r.date) as [Date, Date]).range([1, w - 1]);
  const y = d3.scaleLinear().domain([(d3.min(pts, (r) => r.v) ?? 0) * 0.95, Math.max(1, d3.max(pts, (r) => r.v) ?? 1)]).range([h - 2, 3]);
  const id = `lmg-${el.id}`;
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('preserveAspectRatio', 'none');
  const grad = svg.append('defs').append('linearGradient').attr('id', id).attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
  grad.append('stop').attr('offset', '0%').style('stop-color', color).style('stop-opacity', 0.4);
  grad.append('stop').attr('offset', '100%').style('stop-color', color).style('stop-opacity', 0);
  svg.append('path').datum(pts).attr('fill', `url(#${id})`)
    .attr('d', d3.area<{ date: Date; v: number }>().x((r) => x(r.date)).y0(h).y1((r) => y(r.v)));
  svg.append('path').datum(pts).attr('fill', 'none').style('stroke', color).attr('stroke-width', 1.8)
    .attr('d', d3.line<{ date: Date; v: number }>().x((r) => x(r.date)).y((r) => y(r.v)));
  const last = pts[pts.length - 1];
  svg.append('circle').attr('cx', x(last.date)).attr('cy', y(last.v)).attr('r', 2.8).style('fill', color);
  const tip = makeTip(el);
  svg.append('rect').attr('width', w).attr('height', h).attr('fill', 'transparent')
    .on('pointermove', (ev: PointerEvent) => {
      const [px] = d3.pointer(ev);
      const r = pts[d3.bisector((q: { date: Date }) => q.date).center(pts, x.invert(px))];
      tip.show(ev, [[d3.timeFormat('%b %-d')(r.date), fmtN(r.v)]]);
    })
    .on('pointerleave', () => tip.hide());
}

function hbars(el: HTMLElement, rows: { label: string; v: number }[], color: string, what: string) {
  if (!rows.length) return note(el, NO_DATA);
  el.replaceChildren();
  const sorted = rows.slice().sort((a, b) => b.v - a.v);
  const total = d3.sum(sorted, (r) => r.v) || 1;
  const w = el.clientWidth || 300;
  const rowH = 30;
  const h = sorted.length * (rowH + 14);
  const x = d3.scaleLinear().domain([0, d3.max(sorted, (r) => r.v) || 1]).range([0, Math.max(20, w - 56)]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img')
    .attr('aria-label', sorted.map((r) => `${r.label} ${fmtN(r.v)}`).join(', '));
  const tip = makeTip(el);
  sorted.forEach((r, i) => {
    const y = i * (rowH + 14);
    const t = svg.append('text').attr('x', 0).attr('y', y + 11).text(r.label);
    let s = r.label;
    while ((t.node()?.getComputedTextLength() ?? 0) > w - 4 && s.length > 4) {
      s = s.slice(0, -2);
      t.text(`${s}…`);
    }
    const bw = Math.max(2, x(r.v));
    svg.append('rect').attr('class', 'lm-grow').attr('x', 0).attr('y', y + 17).attr('width', bw).attr('height', rowH - 14).attr('rx', 4)
      .style('fill', color).style('opacity', 1 - Math.min(0.5, i * 0.08)).style('animation-delay', `${i * 60}ms`)
      .on('pointermove', (ev: PointerEvent) => tip.show(ev, [[r.label, null], [what, fmtN(r.v)], ['Share', fmtPct(r.v / total)]]))
      .on('pointerleave', () => tip.hide());
    svg.append('text').attr('class', 'lm-val').attr('x', bw + 6).attr('y', y + 17 + (rowH - 14) / 2).attr('dy', '0.35em').text(fmtN(r.v));
  });
}

function drawFunnel(el: HTMLElement, rows: { step: string; value: number | null }[]) {
  el.replaceChildren();
  const w = el.clientWidth || 600;
  const rowH = 52;
  const h = rows.length * rowH + 4;
  const tmp = d3.select(el).append('svg');
  const measure = (s: string, cls?: string) => {
    const t = tmp.append('text').text(s);
    if (cls) t.attr('class', cls);
    return t.node()?.getComputedTextLength() ?? 0;
  };
  const lw = d3.max(rows, (r) => measure(r.step)) || 120;
  const vw = d3.max(rows, (r) => measure(nOr(r.value), 'lm-val')) || 40;
  tmp.remove();
  const left = lw + 14;
  const x = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.value || 0) || 1]).range([0, Math.max(40, w - left - vw - 14)]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img')
    .attr('aria-label', `Funnel: ${rows.map((r) => `${r.step} ${r.value == null ? 'unknown' : fmtN(r.value)}`).join(', ')}`);
  const tip = makeTip(el);
  rows.forEach((r, i) => {
    const y = i * rowH + 4;
    const prev = i ? rows[i - 1].value : null;
    svg.append('text').attr('x', lw).attr('y', y + 13).attr('dy', '0.35em').attr('text-anchor', 'end').text(r.step);
    const bw = r.value ? Math.max(3, x(r.value)) : 3;
    svg.append('rect').attr('class', 'lm-grow').attr('x', left).attr('y', y + 3).attr('width', bw).attr('height', 20).attr('rx', 5)
      .style('fill', SERIES[i % SERIES.length]).style('animation-delay', `${i * 90}ms`)
      .on('pointermove', (ev: PointerEvent) => tip.show(ev, [
        [r.step, null],
        ['Count', r.value == null ? 'unknown' : fmtN(r.value)],
        ...(i ? ([['Share of the step before', prev ? fmtPct((r.value || 0) / prev) : '—']] as [string, string][]) : []),
      ]))
      .on('pointerleave', () => tip.hide());
    svg.append('text').attr('class', 'lm-val').attr('x', left + bw + 8).attr('y', y + 13).attr('dy', '0.35em').text(nOr(r.value));
    if (i > 0 && prev) {
      svg.append('text').attr('x', left).attr('y', y + 37).attr('dy', '0.35em').text(`→ ${fmtPct((r.value || 0) / prev)} of the step before`);
    }
  });
}

/** A per-day area chart with a hover readout; used for Etsy and the website. */
function dailyArea(el: HTMLElement, data: { date: string; v: number }[], o: { color: string; id: string; what: string; aria: string }) {
  if (!data.length) return note(el, NO_DATA);
  el.replaceChildren();
  const rows = data.map((r) => ({ date: parseDay(r.date)!, v: r.v })).filter((r) => r.date);
  const { color } = o;
  const w = el.clientWidth || 360;
  const h = 210;
  const m = { t: 12, r: 26, b: 24, l: 34 };
  const x = d3.scaleTime().domain(d3.extent(rows, (r) => r.date) as [Date, Date]).range([m.l, w - m.r]);
  const y = d3.scaleLinear().domain([0, Math.max(1, d3.max(rows, (r) => r.v) ?? 1)]).nice().range([h - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', o.aria);
  const grad = svg.append('defs').append('linearGradient').attr('id', o.id).attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
  grad.append('stop').attr('offset', '0%').style('stop-color', color).style('stop-opacity', 0.4);
  grad.append('stop').attr('offset', '100%').style('stop-color', color).style('stop-opacity', 0);
  svg.append('g').attr('class', 'lm-axis').attr('transform', `translate(0,${h - m.b})`)
    .call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(w / 90))).tickFormat((d) => d3.timeFormat('%b %-d')(d as Date)).tickSizeOuter(0))
    .call((g) => g.selectAll('line').remove());
  svg.append('g').attr('class', 'lm-grid').attr('transform', `translate(${m.l},0)`)
    .call(d3.axisLeft(y).ticks(4).tickFormat(d3.format('d')).tickSize(-(w - m.l - m.r)))
    .call((g) => g.select('.domain').remove());
  svg.append('path').datum(rows).attr('fill', `url(#${o.id})`)
    .attr('d', d3.area<{ date: Date; v: number }>().x((r) => x(r.date)).y0(h - m.b).y1((r) => y(r.v)));
  svg.append('path').datum(rows).attr('fill', 'none').style('stroke', color).attr('stroke-width', 2)
    .attr('d', d3.line<{ date: Date; v: number }>().x((r) => x(r.date)).y((r) => y(r.v)));
  svg.selectAll('circle.p').data(rows.filter((r) => r.v > 0)).join('circle').attr('class', 'p')
    .attr('cx', (r) => x(r.date)).attr('cy', (r) => y(r.v)).attr('r', 2.5).style('fill', color);
  const tip = makeTip(el);
  const dot = svg.append('circle').attr('r', 5).style('fill', color).style('stroke', '#120d2b').attr('stroke-width', 2).style('display', 'none');
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', w - m.l - m.r).attr('height', h - m.t - m.b).attr('fill', 'transparent')
    .on('pointermove', (ev: PointerEvent) => {
      const [px] = d3.pointer(ev);
      const r = rows[d3.bisector((q: { date: Date }) => q.date).center(rows, x.invert(px))];
      if (!r) return;
      dot.style('display', null).attr('cx', x(r.date)).attr('cy', y(r.v));
      tip.show(ev, [[d3.timeFormat('%a %b %-d')(r.date), null], [o.what, fmtN(r.v)]]);
    })
    .on('pointerleave', () => {
      tip.hide();
      dot.style('display', 'none');
    });
}

/** "12 visits, up from 8 the week before (+50%)", or the plain count when there is nothing to compare. */
function weekLine(now: number, before: number, what: string): string {
  if (before === 0 && now === 0) return `No ${what} recorded, same as the week before`;
  if (before === 0) return `${fmtN(now)} ${what}, up from none the week before`;
  const pct = (now - before) / before;
  const dir = now > before ? 'up from' : now < before ? 'down from' : 'same as';
  return `${fmtN(now)} ${what}, ${dir} ${fmtN(before)} the week before${now === before ? '' : ` (${pct > 0 ? '+' : ''}${d3.format('.0%')(pct)})`}`;
}

function td(text: string, cls?: string) {
  const c = document.createElement('td');
  if (cls) c.className = cls;
  c.textContent = text;
  return c;
}

function readTracked(): Tracked[] {
  try {
    const v = JSON.parse(document.getElementById('tracked-pages')?.textContent ?? '[]');
    return Array.isArray(v) ? v.filter((t) => t && typeof t.path === 'string') : [];
  } catch {
    return [];
  }
}

function emptyRow(body: HTMLElement, cols: number) {
  const tr = document.createElement('tr');
  const c = td(NO_DATA, 'lm-muted');
  c.colSpan = cols;
  tr.append(c);
  body.append(tr);
}

// ---------------------------------------------------------------- the page

/** Where a part's numbers came from: live from its source, or a loaded file. */
export type SourceNote = { live: boolean; at?: Date };
type State = {
  snaps: Snapshots;
  notes: Partial<Record<keyof Snapshots, SourceNote>>;
  days: number;
  focus: Network | null;
  history: HistoryRow[];
  manual: Manual;
  signups: SignupsSnap | null;
};

export type Extra = { history?: HistoryRow[]; manual?: Manual; signups?: SignupsSnap | null };
export type Dashboard = { update(snaps: Snapshots, notes: State['notes'], extra?: Extra): void };

type Handlers = {
  onLoadFiles(files: File[]): void;
  onRefresh(): Promise<void>;
  onConnect(network: string): void;
  /** Saves the whole set of typed-in numbers and gives back the checked copy. */
  onSaveManual(next: Manual): Promise<Manual>;
};

/** Wires the dashboard's controls and draws it. Call once; then update(). */
export function mountDashboard({ onLoadFiles, onRefresh, onConnect, onSaveManual }: Handlers): Dashboard {
  const state: State = { snaps: {}, notes: {}, days: 28, focus: null, history: [], manual: EMPTY_MANUAL, signups: null };
  const root = $('dash-view');
  let lastCsv: () => string = () => '';

  root.querySelectorAll<HTMLButtonElement>('.lm-seg button[data-days]').forEach((b) => {
    b.addEventListener('click', () => {
      root.querySelectorAll('.lm-seg button[data-days]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      state.days = Number(b.dataset.days) || 28;
      draw();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('button[data-connect]').forEach((b) => {
    b.addEventListener('click', () => onConnect(b.dataset.connect ?? ''));
  });

  const fileInput = $('dash-file') as HTMLInputElement;
  $('dash-load').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    if (files.length) onLoadFiles(files);
  });
  const refreshBtn = $('dash-refresh') as HTMLButtonElement;
  refreshBtn.addEventListener('click', async () => {
    refreshBtn.disabled = true;
    try {
      await onRefresh();
    } finally {
      refreshBtn.disabled = false;
    }
  });

  $('dash-csv').addEventListener('click', () => {
    const blob = new Blob(['\ufeff', lastCsv()], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `logicmanse-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });

  // ---- "Add my numbers": the numbers only the publisher has
  const dialog = $('manual-dialog') as HTMLDialogElement;
  const form = $('manual-form') as HTMLFormElement;
  const typeSel = $('manual-type') as HTMLSelectElement;
  const errors = $('manual-errors');
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const showType = () => {
    form.querySelectorAll<HTMLElement>('[data-for]').forEach((l) => (l.hidden = !(l.dataset.for ?? '').split(' ').includes(typeSel.value)));
    errors.textContent = '';
  };
  typeSel.addEventListener('change', showType);
  const saveManual = async (next: Manual): Promise<boolean> => {
    try {
      state.manual = await onSaveManual(next);
      errors.textContent = '';
      draw();
      renderSaved();
      return true;
    } catch (err) {
      errors.textContent = (err as Error).message || 'Could not save.';
      return false;
    }
  };
  function renderSaved() {
    const list = $('manual-list');
    list.replaceChildren();
    const m = state.manual;
    type Kind = 'kdp' | 'ads' | 'costs' | 'email' | 'reviews';
    const rows: { text: string; kind: Kind; index: number }[] = [
      ...m.kdp.map((r, index) => ({ kind: 'kdp' as Kind, index, text: `KDP ${r.month} · ${r.book} · ${r.units} units · ${money(r.royalties, r.currency)}` })),
      ...m.ads.map((r, index) => ({ kind: 'ads' as Kind, index, text: `Ads ${r.month} · ${r.channel} · spent ${money(r.spend, r.currency)} · sold ${money(r.sales, r.currency)} · ${r.orders} orders` })),
      ...m.costs.map((r, index) => ({ kind: 'costs' as Kind, index, text: `Cost ${r.month} · ${r.category} · ${money(r.amount, r.currency)}` })),
      ...m.email.map((r, index) => ({ kind: 'email' as Kind, index, text: `Email list ${r.date} · ${r.subscribers} people` })),
      ...m.reviews.map((r, index) => ({ kind: 'reviews' as Kind, index, text: `Reviews ${r.date} · ${r.book} · ${r.channel} · ${r.count} at ${r.rating.toFixed(1)}` })),
    ];
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'lm-muted';
      li.textContent = 'Nothing saved yet.';
      list.append(li);
    }
    for (const row of rows) {
      const li = document.createElement('li');
      const span = document.createElement('span');
      span.textContent = row.text;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'danger-btn';
      b.textContent = 'Remove';
      b.addEventListener('click', () => {
        const copy = structuredClone(state.manual);
        copy[row.kind].splice(row.index, 1);
        void saveManual(copy);
      });
      li.append(span, b);
      list.append(li);
    }
  }
  $('dash-manual').addEventListener('click', () => {
    const sel = field('book') as unknown as HTMLSelectElement;
    sel.replaceChildren(...readTracked().map((t) => Object.assign(document.createElement('option'), { value: t.key ?? t.label, textContent: t.label })));
    const t = state.manual.targets;
    field('tVisits').value = t.visits ? String(t.visits) : '';
    field('tOrders').value = t.orders ? String(t.orders) : '';
    field('tRevenue').value = t.revenue ? String(t.revenue) : '';
    field('tSubscribers').value = t.subscribers ? String(t.subscribers) : '';
    showType();
    renderSaved();
    dialog.showModal();
  });
  $('manual-close').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const next = structuredClone(state.manual);
    const v = (n: string) => field(n).value.trim();
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
    try {
      switch (typeSel.value) {
        case 'kdp': next.kdp.push({ month: v('month'), book: v('book'), units: v('units') as never, royalties: v('royalties') as never, currency: v('currency') as never }); break;
        case 'ads': next.ads.push({ month: v('month'), channel: v('adChannel'), spend: v('spend') as never, sales: v('adSales') as never, orders: v('adOrders') as never, currency: v('currency') as never }); break;
        case 'costs': next.costs.push({ month: v('month'), category: v('category'), amount: v('amount') as never, currency: v('currency') as never }); break;
        case 'email': next.email.push({ date: v('date') || today, subscribers: v('subscribers') as never }); break;
        case 'reviews': next.reviews.push({ date: v('date') || today, book: v('book'), channel: v('reviewChannel'), count: v('count') as never, rating: v('rating') as never }); break;
        case 'targets': next.targets = { visits: (v('tVisits') || 0) as never, orders: (v('tOrders') || 0) as never, revenue: (v('tRevenue') || 0) as never, subscribers: (v('tSubscribers') || 0) as never }; break;
      }
      const clean = parseManual(next);
      if (await saveManual(clean)) {
        for (const n of ['units', 'royalties', 'spend', 'adSales', 'adOrders', 'amount', 'subscribers', 'count', 'rating']) field(n).value = '';
      }
    } catch (err) {
      errors.textContent = (err as Error).message;
    }
  });

  const setFocus = (n: Network) => {
    state.focus = state.focus === n ? null : n;
    draw();
  };

  // Redraw on resize, since every chart sizes itself from its box.
  let resizeTimer = 0;
  new ResizeObserver(() => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => !root.hidden && draw(), 150);
  }).observe(root);

  function draw() {
    if (root.hidden) return;
    const { snaps } = state;
    const social: SocialView | null = snaps.social ? socialView(snaps.social, periodOf(snaps.social, state.days)) : null;

    // ----- the day-by-day record: kept history, with this load's own days laid over it
    const days = mergeDays(state.history, snaps);
    const manual = state.manual;
    const tracked = readTracked();
    const prevSocial: SocialView | null = social && snaps.social && hasDataBefore(snaps.social, previousPeriod(social.period).from) ? socialView(snaps.social, previousPeriod(social.period)) : null;

    // ----- lede and headline numbers
    const lede = $('dash-lede');
    lede.replaceChildren();
    if (!snaps.social && !snaps.website && !snaps.etsy) {
      lede.textContent = 'No numbers are loaded yet. Press "Load new numbers" and pick the snapshot files.';
    } else {
      const b = (v: string) => Object.assign(document.createElement('b'), { textContent: v });
      lede.append(
        'In the social period picked below, your posts were seen ', b(social ? fmtN(social.totals.impressions) : '—'),
        ' times. Over the last 30 days that turned into ', b(nOr(metricOf(snaps.website?.totals, 'Visits'))),
        ' website visits, ', b(nOr(metricOf(snaps.etsy?.totals, 'Shop visits'))),
        ' Etsy shop visits and ', b(nOr(metricOf(snaps.etsy?.totals, 'Orders'))), ' Etsy orders.',
      );
    }

    const fresh: string[] = [];
    if (social) {
      const n = state.notes.social;
      const how = n?.live ? `live${n.at ? `, ${d3.timeFormat('%-I:%M %p')(n.at)}` : ''}` : n?.at ? `file from ${d3.timeFormat('%b %-d')(n.at)}` : 'from file';
      fresh.push(`Social: ${fmtDay(social.period.from)} to ${fmtDay(social.period.to)}, ${how}`);
      for (const m of snaps.social?.meta ?? []) if (/^Not (live|complete) this time$/.test(m.label)) fresh.push(`⚠ ${m.label}: ${m.value}`);
    }
    for (const [k, label] of [['website', 'Website'], ['etsy', 'Etsy'], ['freebies', 'Downloads']] as const) {
      const n = state.notes[k];
      if (!n) continue;
      if (n.live) fresh.push(`${label}: live${n.at ? `, ${d3.timeFormat('%-I:%M %p')(n.at)}` : ''}${k === 'etsy' ? ' (orders and revenue)' : ''}`);
      else if (n.at) fresh.push(`${label}: file from ${d3.timeFormat('%b %-d')(n.at)}`);
    }
    // Etsy gives shop visits no live source, so say how old they are.
    const etsyDay = (snaps.etsy?.daily ?? []).reduce((d, r) => (r.date > d ? r.date : d), '');
    const etsyDate = etsyDay ? parseDay(etsyDay) : null;
    const etsyOld = etsyDate ? Math.floor((Date.now() - etsyDate.getTime()) / 86_400_000) : 0;
    if (etsyDate) fresh.push(`${etsyOld > 8 ? '⚠ ' : ''}Etsy shop visits: read ${d3.timeFormat('%b %-d')(etsyDate)}${etsyOld > 8 ? `, ${etsyOld} days ago` : ''}`);
    setText('dash-fresh', fresh.join(' · '));
    drawAlerts($('dash-alerts'), alertsFor(snaps, social, etsyOld, manual, days));
    drawSummary($, summarize({ snaps, social, prevSocial, manual, tracked, etsyOld }));

    const vs = (id: string, now: number | null, before: number | null, label: string) => {
      setText(id, now == null || before == null ? '' : `${label}: ${changeText(now, before) || 'none either time'} (was ${fmtN(before)})`);
    };
    const goal = (id: string, value: number | null, target: number, what: string, cash = false) => {
      setText(id, target > 0 && value != null ? `Goal: ${cash ? 'CA$' : ''}${fmtN(target)} ${what} · ${Math.round((value / target) * 100)}% there` : '');
    };

    setText('kpi-impressions', social ? fmtN(social.totals.impressions) : '—');
    setText('kpi-interactions', social ? fmtN(social.totals.interactions) : '—');
    setText('kpi-comments', social?.totals.comments != null ? fmtN(social.totals.comments) : '—');
    setText('kpi-likes', social?.totals.likes != null ? fmtN(social.totals.likes) : '—');
    setText('kpi-comments-by', social ? social.byNetwork.filter((r) => r.comments != null).map((r) => `${r.network} ${fmtN(r.comments!)}`).join(' · ') : '');
    vs('kpi-impressions-vs', social?.totals.impressions ?? null, prevSocial ? prevSocial.totals.impressions : null, `Against the ${social?.period.days ?? ''} days before`);
    setText('kpi-followers', social ? fmtN(social.totals.followers) : '—');
    const ch = $('kpi-follower-change');
    ch.classList.remove('lm-good', 'lm-bad');
    const fc = social?.totals.followerChange ?? null;
    if (fc != null) {
      ch.textContent = `${fc > 0 ? '+' : ''}${fmtN(fc)}`;
      if (fc > 0) ch.classList.add('lm-good');
      if (fc < 0) ch.classList.add('lm-bad');
    } else ch.textContent = '—';
    const pins = social?.totals.pinterestOutbound ?? null;
    setText('kpi-pins', pins == null ? '—' : fmtN(pins));
    setText('kpi-pins-note', pins == null ? 'Pinterest is not connected yet, so there is nothing to count' : 'Pin clicks to your site or shop, in the period');
    const visits = metricOf(snaps.website?.totals, 'Visits');
    setText('kpi-site', nOr(visits));
    setText('kpi-pageviews', nOr(metricOf(snaps.website?.totals, 'Page views')));
    const siteWeek = weekCompare(snaps.website?.daily);
    setText('kpi-site-week', siteWeek ? `Last 7 days ${fmtN(siteWeek.visits)} · week before ${fmtN(siteWeek.prevVisits)}` : '');
    const v30 = compareHistory(days, 'visits', 30);
    vs('kpi-site-vs', v30?.now ?? null, v30?.before ?? null, 'Last 30 days against the 30 before');
    goal('kpi-site-goal', visits, manual.targets.visits, 'visits');
    setText('kpi-etsy', nOr(metricOf(snaps.etsy?.totals, 'Shop visits')));
    setText('kpi-favorites', nOr(metricOf(snaps.etsy?.totals, 'Favorites')));
    setText('kpi-etsy-age', etsyDate ? `${etsyOld > 8 ? '⚠ ' : ''}From the file read ${d3.timeFormat('%b %-d')(etsyDate)}${etsyOld > 8 ? ` (${etsyOld} days old)` : ''}` : '');
    const rev = metricOf(snaps.etsy?.totals, 'Revenue (CA$)');
    setText('kpi-revenue', rev == null ? '—' : fmtMoney(rev));
    const orders = metricOf(snaps.etsy?.totals, 'Orders');
    setText('kpi-orders', nOr(orders));
    setText('kpi-items', nOr(metricOf(snaps.etsy?.totals, 'Items sold')));
    const r7 = compareHistory(days, 'revenue', 7);
    const o7 = compareHistory(days, 'orders', 7);
    vs('kpi-revenue-vs', r7?.now ?? null, r7?.before ?? null, 'Last 7 days against the 7 before (CA$)');
    vs('kpi-orders-vs', o7?.now ?? null, o7?.before ?? null, 'Last 7 days against the 7 before');
    goal('kpi-revenue-goal', rev, manual.targets.revenue, 'revenue', true);
    goal('kpi-orders-goal', orders, manual.targets.orders, 'orders');
    const clickTotal = snaps.website ? snaps.website.clicks.reduce((a, c) => a + c.clicks, 0) : null;
    setText('kpi-clicks', nOr(clickTotal));
    const byPath = visitsByPath(snaps.website);
    const bookVisits = tracked.reduce((a, t) => a + (byPath.get(t.path.length > 1 ? t.path.replace(/\/+$/, '') : t.path) ?? 0), 0);
    setText('kpi-click-rate', clickTotal != null && bookVisits ? fmtPct(clickTotal / bookVisits) : '—');
    const em = latest(manual.email);
    // Live from Reach when the Worker has a token; otherwise the typed-in size.
    const su = state.signups;
    const listSize = su ? Math.max(0, su.total - (su.byStatus.unsubscribed ?? 0)) : (em?.subscribers ?? null);
    setText('kpi-email', listSize != null ? fmtN(listSize) : '—');
    setText('kpi-email-note', su ? 'Live from Hostinger Reach, not counting people who unsubscribed' : em ? `As typed in on ${fmtDay(em.date)}` : 'Not connected to Reach yet; type the size in ("Add my numbers")');
    goal('kpi-email-goal', listSize, manual.targets.subscribers, 'subscribers');

    const sb = $('table-signups');
    sb.replaceChildren();
    if (su?.forms.length) {
      for (const r of su.forms) {
        const tr = document.createElement('tr');
        tr.append(td(r.form), td(fmtN(r.people), 'n'));
        sb.append(tr);
      }
    } else emptyRow(sb, 2);
    const st = su?.byStatus ?? {};
    setText('signups-total', su ? fmtN(su.total) : '—');
    setText('signups-detail', su ? `${fmtN(st.subscribed ?? 0)} subscribed, ${fmtN(st.confirmed ?? 0)} confirmed, ${fmtN(st.pending ?? 0)} waiting to confirm, ${fmtN(st.unsubscribed ?? 0)} unsubscribed` : 'Not connected to Reach yet.');

    spark($('spark-impressions'), social ? social.byDay.map((r) => ({ date: r.date, v: r.total })) : [], COLORS.pink);
    spark($('spark-followers'), social ? social.followersByDay.map((r) => ({ date: r.date, v: r.followers })) : [], COLORS.sky);
    spark($('spark-site'), (snaps.website?.daily ?? []).map((r) => ({ date: r.date, v: r.visits })), COLORS.mint);
    spark($('spark-etsy'), (snaps.etsy?.daily ?? []).map((r) => ({ date: r.date, v: r.visits })), COLORS.sun);

    drawFunnel($('chart-funnel'), funnel(tracked, snaps));
    scoreTable($('table-score'), $('score-kdp-head'), scorecard(tracked, snaps, manual), manual);
    moneyTables($('table-money'), $('table-ads'), $('money-note'), days, manual);
    trends($('chart-trend-visits'), $('chart-trend-revenue'), $('trend-note'), days);
    lastCsv = () => csvOf(scorecard(tracked, snaps, manual), days, manual);

    // ----- social
    const filter = $('net-filter');
    filter.replaceChildren();
    if (state.focus) {
      filter.append(`Focused on ${state.focus} `);
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Show all';
      b.addEventListener('click', () => setFocus(state.focus!));
      filter.append(b);
    }
    if (social) {
      donut($('chart-donut'), social, state.focus, setFocus);
      dailyStack($('chart-daily'), social, state.focus);
      followerBars($('chart-followers'), social, state.focus, setFocus);
      topPosts($('table-posts'), social, state.focus);
    } else {
      for (const id of ['chart-donut', 'chart-daily', 'chart-followers']) note($(id), NO_DATA);
      $('table-posts').replaceChildren();
      emptyRow($('table-posts'), 6);
    }

    // ----- website, Etsy, downloads
    const w = snaps.website;
    dailyArea($('chart-site-daily'), (w?.daily ?? []).map((r) => ({ date: r.date, v: r.visits })), {
      color: COLORS.mint, id: 'lm-site-grad', what: 'Visits (estimate)', aria: 'Website visits per day over the last 30 days',
    });
    const wk = weekCompare(w?.daily);
    const wkEl = $('site-week');
    wkEl.classList.remove('lm-good', 'lm-bad');
    if (wk) {
      wkEl.textContent = `${fmtDay(wk.from)} to ${fmtDay(wk.to)}: ${weekLine(wk.visits, wk.prevVisits, 'visits')}; ${weekLine(wk.pageViews, wk.prevPageViews, 'page views')}.`;
      if (wk.visits > wk.prevVisits) wkEl.classList.add('lm-good');
      if (wk.visits < wk.prevVisits) wkEl.classList.add('lm-bad');
    } else wkEl.textContent = w ? 'The day-by-day numbers arrive with the next live read.' : NO_DATA;
    hbars($('chart-refs'), (w?.referrers ?? []).map((r) => ({ label: r.source, v: r.visits })), COLORS.mint, 'Visits');
    hbars($('chart-pages'), (w?.pages ?? []).slice(0, 8).map((r) => ({ label: r.path, v: r.visits })), COLORS.mint, 'Visits');
    // Every book and series page, in shelf order, with its 30-day visits
    // (0 when Cloudflare lists none, so a page nobody found still shows).
    const bookBody = $('table-bookpages');
    bookBody.replaceChildren();
    if (tracked.length) {
      const seen = new Map((w?.pages ?? []).map((r) => [r.path, r.visits]));
      for (const t of tracked) {
        const tr = document.createElement('tr');
        tr.append(td(t.label), td(t.kind), td(t.path), td(w ? fmtN(seen.get(t.path) ?? 0) : NO_DATA, 'n'));
        bookBody.append(tr);
      }
    } else emptyRow(bookBody, 4);
    // Buy-button clicks by book and store; titles added in the studio
    // (not in the tracked list) show under their own id.
    const clickBody = $('table-clicks');
    clickBody.replaceChildren();
    const clicks = w?.clicks ?? [];
    if (w && clicks.length) {
      const names = new Map(tracked.map((t) => [t.key ?? '', t.label]));
      const byBook = new Map<string, { etsy: number; amazon: number }>();
      for (const c of clicks) {
        const row = byBook.get(c.book) ?? { etsy: 0, amazon: 0 };
        if (c.store === 'etsy' || c.store === 'amazon') row[c.store] += c.clicks;
        byBook.set(c.book, row);
      }
      [...byBook].sort((a, b) => b[1].etsy + b[1].amazon - (a[1].etsy + a[1].amazon)).forEach(([book, n]) => {
        const tr = document.createElement('tr');
        tr.append(td(names.get(book) ?? book), td(fmtN(n.etsy), 'n'), td(fmtN(n.amazon), 'n'), td(fmtN(n.etsy + n.amazon), 'n'));
        clickBody.append(tr);
      });
    } else emptyRow(clickBody, 4);
    hbars($('chart-countries'), (w?.countries ?? []).map((r) => ({ label: r.country, v: r.visits })), COLORS.mint, 'Visits');
    dailyArea($('chart-etsy'), (snaps.etsy?.daily ?? []).map((r) => ({ date: r.date, v: r.visits })), {
      color: COLORS.sun, id: 'lm-etsy-grad', what: 'Shop visits', aria: 'Etsy shop visits per day over the last 30 days',
    });
    hbars($('chart-listings'), (snaps.etsy?.listings ?? []).map((r) => ({ label: r.listing, v: r.views })), COLORS.sun, 'Views');

    const fb = $('table-freebies');
    fb.replaceChildren();
    if (snaps.freebies?.items.length) {
      for (const r of snaps.freebies.items) {
        const tr = document.createElement('tr');
        tr.append(td(r.freebie), td(r.delivery), td(fmtN(r.downloads), 'n'), td(fmtN(r.crawlers), 'n'));
        fb.append(tr);
      }
    } else emptyRow(fb, 4);
    setText('fb-scanners', nOr(metricOf(snaps.freebies?.totals, 'Scanner requests')));
    setText('fb-all', nOr(metricOf(snaps.freebies?.totals, 'All requests')));
    setText('fb-people', nOr(metricOf(snaps.freebies?.totals, 'People downloads')));

    // ----- sources
    const src = $('dash-sources');
    src.replaceChildren();
    const groups: [string, Meta[] | undefined][] = [
      ['Social media', snaps.social?.meta],
      ['Website', snaps.website?.meta],
      ['Etsy', snaps.etsy?.meta],
      ['Free downloads', snaps.freebies?.meta],
      ['Email sign-ups', state.signups ? [{ label: 'Hostinger Reach', value: 'live counts only, no names or addresses.' }] : undefined],
    ];
    for (const [label, meta] of groups) {
      const li = document.createElement('li');
      const b = document.createElement('b');
      b.textContent = `${label}: `;
      li.append(b, meta?.length ? meta.map((m) => `${m.label}: ${m.value}`).join(' ') : 'not loaded yet.');
      src.append(li);
    }
  }

  return {
    update(snaps, notes, extra) {
      state.snaps = snaps;
      state.notes = notes;
      if (extra?.history) state.history = extra.history;
      if (extra?.manual) state.manual = extra.manual;
      if (extra && 'signups' in extra) state.signups = extra.signups ?? null;
      draw();
    },
  };
}

// ---------------------------------------------------------------- new sections

/** The saved day-by-day record, with the days of this load laid over it. */
function mergeDays(history: HistoryRow[], snaps: Snapshots): HistoryRow[] {
  const byDate = new Map<string, HistoryRow>(history.map((r) => [r.date, { ...r }]));
  const at = (date: string) => {
    let r = byDate.get(date);
    if (!r) byDate.set(date, (r = { date }));
    return r;
  };
  for (const r of snaps.website?.daily ?? []) Object.assign(at(r.date), { visits: r.visits, pageViews: r.pageViews });
  for (const r of snaps.etsy?.ordersDaily ?? []) Object.assign(at(r.date), { orders: r.orders, revenue: r.revenue });
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Whether the social numbers reach back to `from`, so a comparison is not made against missing days. */
function hasDataBefore(s: NonNullable<Snapshots['social']>, from: string): boolean {
  const dates = [...s.daily.map((r) => r.date), ...s.posts.map((r) => r.date), ...s.youtube.map((r) => r.date)];
  return dates.length > 0 && dates.reduce((a, b) => (a < b ? a : b)) <= from;
}

function alertsFor(snaps: Snapshots, social: SocialView | null, etsyOld: number, manual: Manual, days: HistoryRow[]): string[] {
  const out: string[] = [];
  if (snaps.etsy && etsyOld > 8) out.push(`Etsy shop visits, favourites and listing views are ${etsyOld} days old (Etsy gives no live source). Load the new weekly file.`);
  if (snaps.etsy?.ordersDaily.length) {
    const last14 = days.filter((r) => r.orders != null).slice(-14);
    if (last14.length >= 14 && last14.every((r) => !r.orders)) out.push('No Etsy orders in the last 14 days.');
  }
  if (social && social.totals.pinterestOutbound == null) out.push('Pinterest is not connected, so its clicks and followers are not counted anywhere on this page.');
  const month = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' }).slice(0, 7);
  const prev = (() => {
    const d = new Date(`${month}-15T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 1);
    return d.toISOString().slice(0, 7);
  })();
  const kdp = manual.kdp.reduce((m, r) => (r.month > m ? r.month : m), '');
  if (!kdp) out.push('No Amazon KDP numbers have been typed in yet ("Add my numbers"), so Amazon sales are missing.');
  else if (kdp < prev) out.push(`KDP numbers stop at ${kdp}; add the latest month.`);
  const em = latest(manual.email);
  if (!em) out.push('The email list size has not been typed in yet.');
  else if (Date.now() - new Date(`${em.date}T12:00:00Z`).getTime() > 35 * 86_400_000) out.push(`The email list size was last typed in on ${em.date}.`);
  return out;
}

/** The executive summary card, rewritten on every draw. Text only, never HTML. */
function drawSummary($: (id: string) => HTMLElement, s: Summary | null) {
  $('dash-summary').hidden = !s;
  if (!s) return;
  const el = (tag: string, text: string, cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
  const badge = $('sum-status');
  badge.textContent = s.status.label;
  badge.className = `lm-badge lm-tone-${s.status.tone}`;
  $('sum-conclusion').textContent = s.conclusion;
  $('sum-points').replaceChildren(...s.points.map((p) => {
    const li = el('li', '', `lm-tone-${p.tone}`);
    li.append(el('b', p.title), el('span', p.text));
    return li;
  }));
  $('sum-actions').replaceChildren(...s.actions.map((a) => {
    const li = el('li', '');
    li.append(el('b', a.what), el('span', a.why, 'lm-muted'));
    return li;
  }));
  $('sum-note').textContent = `Written from the numbers on this page each time it opens.${s.unseen.length ? ` Not included: ${s.unseen.join('; ')}.` : ''}`;
}

function drawAlerts(ul: HTMLElement, items: string[]) {
  ul.replaceChildren(...items.map((t) => Object.assign(document.createElement('li'), { textContent: `⚠ ${t}` })));
  ul.hidden = !items.length;
}

function scoreTable(body: HTMLElement, kdpHead: HTMLElement, rows: ReturnType<typeof scorecard>, manual: Manual) {
  body.replaceChildren();
  const month = manual.kdp.reduce((m, r) => (r.month > m ? r.month : m), '');
  kdpHead.textContent = month ? `KDP units (${month})` : 'KDP units';
  if (!rows.length) return emptyRow(body, 10);
  const dash = (v: number | null, f: (n: number) => string = fmtN) => (v == null ? '—' : f(v));
  for (const r of rows) {
    const tr = document.createElement('tr');
    tr.append(
      td(r.label), td(dash(r.visits), 'n'), td(dash(r.etsyClicks), 'n'), td(dash(r.amazonClicks), 'n'), td(dash(r.clickRate, fmtPct), 'n'),
      td(dash(r.orders), 'n'), td(dash(r.revenue, (n) => `CA$${fmtMoney(n)}`), 'n'), td(dash(r.kdpUnits), 'n'), td(r.kdpRoyalties || '—'), td(r.reviews || '—'),
    );
    body.append(tr);
  }
}

function moneyTables(moneyBody: HTMLElement, adsBody: HTMLElement, noteEl: HTMLElement, days: HistoryRow[], manual: Manual) {
  moneyBody.replaceChildren();
  const { months, firstDay } = etsyByMonth(days);
  const rows = moneyByMonth(manual, months);
  if (!rows.length) emptyRow(moneyBody, 7);
  for (const r of rows) {
    const partial = firstDay && r.month === firstDay.slice(0, 7) && firstDay.slice(8) !== '01';
    const tr = document.createElement('tr');
    tr.append(
      td(partial ? `${r.month} (Etsy from ${fmtDay(firstDay!)})` : r.month), td(r.currency),
      td(r.etsy ? money(r.etsy, r.currency) : '—', 'n'), td(r.kdp ? money(r.kdp, r.currency) : '—', 'n'),
      td(r.ads ? money(r.ads, r.currency) : '—', 'n'), td(r.costs ? money(r.costs, r.currency) : '—', 'n'), td(money(r.net, r.currency), 'n'),
    );
    moneyBody.append(tr);
  }
  noteEl.textContent = `Worked out only from what is on this page: Etsy revenue (saved day by day${firstDay ? ` since ${fmtDay(firstDay)}` : ''}), and the KDP royalties, ad spend and costs you typed in. Currencies are never added together. "Left over" does not include print costs or Etsy fees unless you typed them in. It is not a tax or accounting statement.`;
  adsBody.replaceChildren();
  if (!manual.ads.length) emptyRow(adsBody, 6);
  for (const a of manual.ads.slice().sort((x, y) => y.month.localeCompare(x.month))) {
    const tr = document.createElement('tr');
    tr.append(td(a.month), td(a.channel), td(money(a.spend, a.currency), 'n'), td(money(a.sales, a.currency), 'n'), td(fmtN(a.orders), 'n'), td(a.sales ? fmtPct(a.spend / a.sales) : '—', 'n'));
    adsBody.append(tr);
  }
}

/** Weeks (Monday to Sunday) for which every one of the 7 days is saved. */
function weekly(days: HistoryRow[], key: 'visits' | 'revenue'): { date: string; v: number }[] {
  const weeks = new Map<string, { sum: number; n: number }>();
  for (const r of days) {
    const val = r[key];
    if (val == null) continue;
    const d = new Date(`${r.date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const wk = d.toISOString().slice(0, 10);
    const w = weeks.get(wk) ?? { sum: 0, n: 0 };
    w.sum += val;
    w.n += 1;
    weeks.set(wk, w);
  }
  return [...weeks].filter(([, w]) => w.n === 7).map(([date, w]) => ({ date, v: Math.round(w.sum) })).sort((a, b) => a.date.localeCompare(b.date));
}

function trends(visitsEl: HTMLElement, revenueEl: HTMLElement, noteEl: HTMLElement, days: HistoryRow[]) {
  const first = days[0]?.date;
  noteEl.textContent = first
    ? `Saved day by day since ${fmtDay(first)} (${days.length} days). Only whole weeks (Monday to Sunday) are drawn. The record grows by itself every day, so these charts get longer over time.`
    : 'No days saved yet. The record starts the first time live numbers load.';
  const draw = (el: HTMLElement, key: 'visits' | 'revenue', o: { color: string; id: string; what: string; aria: string }) => {
    const rows = weekly(days, key);
    if (rows.length < 2) return note(el, 'Needs two whole saved weeks. It fills in by itself.');
    dailyArea(el, rows, o);
  };
  draw(visitsEl, 'visits', { color: COLORS.mint, id: 'lm-trend-visits', what: 'Visits that week (estimate)', aria: 'Website visits per week' });
  draw(revenueEl, 'revenue', { color: COLORS.violet, id: 'lm-trend-revenue', what: 'CA$ that week', aria: 'Etsy revenue per week' });
}

/** Cells that a spreadsheet could read as a formula get a quote in front. */
const csvCell = (v: unknown) => {
  let t = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

function csvOf(rows: ReturnType<typeof scorecard>, days: HistoryRow[], manual: Manual): string {
  const line = (...c: unknown[]) => c.map(csvCell).join(',');
  const out: string[] = [line('EACH BOOK (last 30 days)'), line('Book', 'Type', 'Visits', 'Etsy clicks', 'Amazon clicks', 'Clicks per visit', 'Etsy orders', 'Etsy items', 'Etsy revenue CAD', 'KDP units (newest month)', 'KDP royalties', 'Reviews')];
  for (const r of rows) out.push(line(r.label, r.kind, r.visits, r.etsyClicks, r.amazonClicks, r.clickRate == null ? '' : r.clickRate.toFixed(4), r.orders, r.items, r.revenue, r.kdpUnits, r.kdpRoyalties, r.reviews));
  out.push('', line('DAY BY DAY'), line('Date', 'Visits (estimate)', 'Page views', 'Etsy orders', 'Etsy revenue CAD', 'Buy clicks, last 30 days as of this day', 'Downloads, last 14 days as of this day'));
  for (const r of days) out.push(line(r.date, r.visits, r.pageViews, r.orders, r.revenue, r.clicks30, r.downloads14));
  out.push('', line('KDP'), line('Month', 'Book', 'Units', 'Royalties', 'Currency'));
  for (const r of manual.kdp) out.push(line(r.month, r.book, r.units, r.royalties, r.currency));
  out.push('', line('ADS'), line('Month', 'Channel', 'Spend', 'Sales', 'Orders', 'Currency'));
  for (const r of manual.ads) out.push(line(r.month, r.channel, r.spend, r.sales, r.orders, r.currency));
  out.push('', line('OTHER COSTS'), line('Month', 'Category', 'Amount', 'Currency'));
  for (const r of manual.costs) out.push(line(r.month, r.category, r.amount, r.currency));
  out.push('', line('EMAIL LIST'), line('Date', 'People'));
  for (const r of manual.email) out.push(line(r.date, r.subscribers));
  return `${out.join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------- social charts

function donut(el: HTMLElement, s: SocialView, focus: Network | null, setFocus: (n: Network) => void) {
  const rows = s.byNetwork.filter((r) => r.impressions > 0);
  if (!rows.length) return note(el, 'Nothing to show for this period.');
  el.replaceChildren();
  const total = d3.sum(rows, (r) => r.impressions);
  const w = el.clientWidth || 320;
  const size = Math.min(w, 220);
  const R = size / 2;
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${size}`).attr('height', size).attr('role', 'img')
    .attr('aria-label', `Share of impressions: ${rows.map((r) => `${r.network} ${fmtN(r.impressions)}`).join(', ')}`);
  const g = svg.append('g').attr('transform', `translate(${w / 2},${R})`);
  type Slice = d3.PieArcDatum<(typeof rows)[number]>;
  const pie = d3.pie<(typeof rows)[number]>().sort(null).value((r) => r.impressions).padAngle(0.012);
  const arc = d3.arc<Slice>().innerRadius(R * 0.62).outerRadius(R - 6).cornerRadius(4);
  const arcHi = d3.arc<Slice>().innerRadius(R * 0.62).outerRadius(R).cornerRadius(4);
  const tip = makeTip(el);
  const center = g.append('text').attr('text-anchor', 'middle').attr('class', 'lm-center-big').attr('dy', '0.1em');
  const sub = g.append('text').attr('text-anchor', 'middle').attr('dy', '1.6em');
  const setCenter = (r?: (typeof rows)[number]) => {
    center.text(fmtS(r ? r.impressions : total));
    sub.text(r ? `${r.network} · ${fmtPct(r.impressions / total)}` : 'impressions');
  };
  setCenter(rows.find((r) => r.network === focus));
  g.selectAll('path').data(pie(rows)).join('path')
    .attr('d', (a) => (a.data.network === focus ? arcHi(a) : arc(a)) ?? '')
    .style('fill', (a) => netColor(a.data.network))
    .style('opacity', (a) => (focus && a.data.network !== focus ? 0.3 : 1))
    .style('cursor', 'pointer')
    .on('pointermove', function (ev: PointerEvent, a) {
      d3.select(this).attr('d', arcHi(a) ?? '');
      setCenter(a.data);
      tip.show(ev, [
        [a.data.network, null],
        ['Impressions', fmtN(a.data.impressions)],
        ['Interactions', nOr(a.data.interactions)],
        ['Posts', nOr(a.data.posts)],
        ['Share', fmtPct(a.data.impressions / total)],
      ]);
    })
    .on('pointerleave', function (_ev, a) {
      if (a.data.network !== focus) d3.select(this).attr('d', arc(a) ?? '');
      setCenter(rows.find((r) => r.network === focus));
      tip.hide();
    })
    .on('click', (_ev, a) => setFocus(a.data.network));
  const legend = document.createElement('div');
  legend.className = 'lm-legend';
  for (const r of s.byNetwork) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(focus === r.network));
    const sw = document.createElement('i');
    sw.style.background = netColor(r.network);
    const name = document.createElement('span');
    name.textContent = r.network;
    const val = document.createElement('span');
    val.className = 'v';
    val.textContent = fmtS(r.impressions);
    b.append(sw, name, val);
    b.addEventListener('click', () => setFocus(r.network));
    legend.append(b);
  }
  el.append(legend);
}

function dailyStack(el: HTMLElement, s: SocialView, focus: Network | null) {
  const rows = s.byDay;
  el.replaceChildren();
  if (!rows.length) return;
  const keys: Network[] = focus ? [focus] : [...NETWORKS];
  const w = el.clientWidth || 400;
  const h = 220;
  const m = { t: 10, r: 8, b: 24, l: 40 };
  const x = d3.scaleBand().domain(rows.map((r) => r.date)).range([m.l, w - m.r]).padding(0.18);
  const stack = d3.stack<(typeof rows)[number], Network>().keys(keys)(rows);
  const y = d3.scaleLinear().domain([0, Math.max(1, d3.max(stack, (st) => d3.max(st, (q) => q[1])) ?? 1)]).nice().range([h - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img')
    .attr('aria-label', `Impressions by publish day${focus ? ` for ${focus}` : ''}, ${rows.length} days`);
  svg.append('g').attr('class', 'lm-grid').attr('transform', `translate(${m.l},0)`)
    .call(d3.axisLeft(y).ticks(4).tickFormat((v) => fmtS(Number(v))).tickSize(-(w - m.l - m.r)))
    .call((g) => g.select('.domain').remove());
  const every = Math.ceil(rows.length / Math.max(2, Math.floor((w - m.l) / 70)));
  svg.append('g').attr('class', 'lm-axis').attr('transform', `translate(0,${h - m.b})`)
    .call(d3.axisBottom(x).tickValues(rows.filter((_r, i) => i % every === 0).map((r) => r.date)).tickFormat(fmtDay).tickSizeOuter(0))
    .call((g) => g.selectAll('line').remove());
  for (const layer of stack) {
    svg.append('g').style('fill', netColor(layer.key)).selectAll('rect').data(layer).join('rect')
      .attr('class', 'lm-rise')
      .attr('x', (q) => x(q.data.date) ?? 0).attr('width', x.bandwidth())
      .attr('y', (q) => y(q[1])).attr('height', (q) => Math.max(0, y(q[0]) - y(q[1])));
  }
  const tip = makeTip(el);
  const hi = svg.append('rect').attr('fill', '#fff').style('opacity', 0).attr('pointer-events', 'none');
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', w - m.l - m.r).attr('height', h - m.t - m.b).attr('fill', 'transparent')
    .on('pointermove', (ev: PointerEvent) => {
      const [px] = d3.pointer(ev);
      const r = rows[Math.max(0, Math.min(rows.length - 1, Math.floor((px - m.l) / x.step())))];
      hi.attr('x', (x(r.date) ?? 0) - 2).attr('y', m.t).attr('width', x.bandwidth() + 4).attr('height', h - m.t - m.b).style('opacity', 0.08);
      const lines = keys.filter((k) => r[k]).map((k): [string, string] => [k, fmtN(r[k])]);
      tip.show(ev, [
        [d3.timeFormat('%a %b %-d')(parseDay(r.date)!), null],
        ...(lines.length ? lines : ([['Impressions', '0']] as [string, string][])),
        ...(focus ? [] : ([['Total', fmtN(r.total)]] as [string, string][])),
      ]);
    })
    .on('pointerleave', () => {
      tip.hide();
      hi.style('opacity', 0);
    });
}

function followerBars(el: HTMLElement, s: SocialView, focus: Network | null, setFocus: (n: Network) => void) {
  const rows = s.followers.slice().sort((a, b) => (b.followers || 0) - (a.followers || 0));
  el.replaceChildren();
  const w = el.clientWidth || 320;
  const rowH = 32;
  const left = 80;
  const x = d3.scaleLinear().domain([0, Math.max(1, d3.max(rows, (r) => r.followers || 0) ?? 1)]).range([0, Math.max(20, w - left - 90)]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${rows.length * rowH}`).attr('height', rows.length * rowH).attr('role', 'img')
    .attr('aria-label', `Followers: ${rows.map((r) => `${r.network} ${r.followers == null ? 'unknown' : fmtN(r.followers)}`).join(', ')}`);
  const tip = makeTip(el);
  rows.forEach((r, i) => {
    const y = i * rowH;
    svg.append('text').attr('x', left - 8).attr('y', y + rowH / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text(r.network);
    const bw = Math.max(2, x(r.followers || 0));
    svg.append('rect').attr('class', 'lm-grow').attr('x', left).attr('y', y + 7).attr('width', bw).attr('height', rowH - 14).attr('rx', 4)
      .style('fill', netColor(r.network)).style('opacity', focus && focus !== r.network ? 0.3 : 1).style('cursor', 'pointer')
      .style('animation-delay', `${i * 70}ms`)
      .on('pointermove', (ev: PointerEvent) => tip.show(ev, [
        [r.network, null],
        ['Followers', nOr(r.followers)],
        ['Change in period', r.change == null ? '—' : `${r.change > 0 ? '+' : ''}${fmtN(r.change)}`],
      ]))
      .on('pointerleave', () => tip.hide())
      .on('click', () => setFocus(r.network));
    const t = svg.append('text').attr('class', 'lm-val').attr('x', left + bw + 6).attr('y', y + rowH / 2).attr('dy', '0.35em').text(nOr(r.followers));
    if (r.change) {
      svg.append('text').attr('class', r.change > 0 ? 'lm-good' : 'lm-bad')
        .attr('x', left + bw + 10 + (t.node()?.getComputedTextLength() ?? 0)).attr('y', y + rowH / 2).attr('dy', '0.35em')
        .text(`${r.change > 0 ? '+' : ''}${fmtN(r.change)}`);
    }
  });
}

function topPosts(body: HTMLElement, s: SocialView, focus: Network | null) {
  body.replaceChildren();
  if (!s.topPosts.length) return emptyRow(body, 8);
  for (const r of s.topPosts) {
    const tr = document.createElement('tr');
    if (focus && r.network === focus) tr.className = 'lm-row-hit';
    const net = td('');
    const pill = document.createElement('span');
    pill.className = 'lm-pill';
    const dot = document.createElement('i');
    dot.style.background = netColor(r.network);
    pill.append(dot, r.network);
    net.append(pill);
    const cell = td('');
    const href = safeLink(r.link);
    if (href) {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'Open';
      if (r.text) a.title = r.text;
      cell.append(a);
    }
    // The post's own page: its comments, replies and a reply box.
    if (r.id) {
      const d = document.createElement('a');
      d.href = `#comments/${r.network.toLowerCase()}/${encodeURIComponent(r.id)}`;
      d.textContent = 'Details';
      if (cell.childNodes.length) cell.append(' · ');
      cell.append(d);
    }
    const cnt = (v: number | null) => td(v == null ? '—' : fmtN(v), 'n');
    tr.append(td(fmtDay(r.date)), net, td(r.format), td(fmtN(r.impressions), 'n'), td(fmtN(r.interactions), 'n'), cnt(r.likes), cnt(r.comments), cell);
    body.append(tr);
  }
}
