// The executive summary at the top of the dashboard: how things are, one
// conclusion and up to three recommendations, worked out afresh from the
// numbers on the page every time it draws. Fixed rules, no guessing: every
// line carries the number it rests on, and what can't be seen is said.
// Pure functions, no DOM (tested in cloudflare-worker/admin/test).

import { changeText, funnel, metricOf, scorecard, weekCompare, type Post, type Snapshots, type SocialView, type Tracked } from './data';
import type { Manual } from './manual';

export type Tone = 'good' | 'watch' | 'bad' | 'plain';
export type Summary = {
  status: { tone: Tone; label: string };
  points: { tone: Tone; title: string; text: string }[];
  conclusion: string;
  actions: { what: string; why: string }[];
  /** Things the page can't see, which the conclusion therefore leaves out. */
  unseen: string[];
};

export type SummaryInput = {
  snaps: Snapshots;
  social: SocialView | null;
  prevSocial: SocialView | null;
  manual: Manual;
  tracked: Tracked[];
  /** Age of the Etsy shop-visit numbers in days. */
  etsyOld: number;
  today?: string;
};

// Rules of thumb, kept together so they are easy to change.
/** Fewer visits than this in 30 days is too few to judge the pages by. */
const ENOUGH_VISITS = 300;
/** Share of visitors who should reach a book page, and of those, press Buy. */
const REACH_BOOK = 0.3;
const PRESS_BUY = 0.05;
/** Visits a book page needs before "nobody presses Buy" means something. */
const ENOUGH_PAGE_VISITS = 50;
/** Posts a network needs in the period before it is compared. */
const ENOUGH_POSTS = 5;
/** Website counts are estimates in steps of about ten, so small moves mean nothing. */
const SMALL_WEEK = 100;

const SOCIAL_SOURCE = /instagram|facebook|tiktok|youtube|pinterest|threads/i;
const n = (v: number) => Math.round(v).toLocaleString('en-CA');
const cad = (v: number) => `CA$${v.toFixed(2)}`;
const many = (v: number, one: string, more = `${one}s`) => `${n(v)} ${v === 1 ? one : more}`;
const pct = (part: number, whole: number) => `${whole ? Math.round((part / whole) * 100) : 0}%`;
const short = (s: string, max = 60) => {
  const t = s.replace(/https?:\/\/\S+/g, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, '')}…` : t;
};

type NetStat = { network: string; posts: number; average: number };

/** Average views per post for each network with enough posts, best first. */
export function perPost(posts: Post[]): NetStat[] {
  const by = new Map<string, { posts: number; views: number }>();
  for (const p of posts) {
    const r = by.get(p.network) ?? { posts: 0, views: 0 };
    r.posts++;
    r.views += p.impressions;
    by.set(p.network, r);
  }
  return [...by]
    .filter(([, r]) => r.posts >= ENOUGH_POSTS)
    .map(([network, r]) => ({ network, posts: r.posts, average: r.views / r.posts }))
    .sort((a, b) => b.average - a.average);
}

/** Networks with several posts in the last 14 days and not one view among them. */
function zeroLately(posts: Post[], to: string): string[] {
  const d = new Date(`${to}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 13);
  const from = d.toISOString().slice(0, 10);
  const recent = posts.filter((p) => p.date >= from && p.date <= to);
  return [...new Set(recent.map((p) => p.network))].filter((net) => {
    const mine = recent.filter((p) => p.network === net);
    return mine.length >= ENOUGH_POSTS && mine.every((p) => !p.impressions);
  });
}

export function summarize({ snaps, social, prevSocial, manual, tracked, etsyOld, today = new Date().toISOString().slice(0, 10) }: SummaryInput): Summary | null {
  const w = snaps.website;
  if (!social && !w && !snaps.etsy) return null;

  const [visits, onBook, pressed, orders] = funnel(tracked, snaps).map((s) => s.value);
  const revenue = metricOf(snaps.etsy?.totals, 'Revenue (CA$)');
  const points: Summary['points'] = [];
  const actions: Summary['actions'] = [];
  const unseen: string[] = [];

  // ----- what can't be seen
  const kdpMonth = manual.kdp.reduce((m, r) => (r.month > m ? r.month : m), '');
  const lastMonth = (() => {
    const d = new Date(`${today.slice(0, 7)}-15T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 1);
    return d.toISOString().slice(0, 7);
  })();
  const kdpKnown = kdpMonth >= lastMonth && kdpMonth !== '';
  const kdpUnits = kdpKnown ? manual.kdp.filter((r) => r.month === kdpMonth).reduce((a, r) => a + r.units, 0) : null;
  if (!kdpKnown) unseen.push(kdpMonth ? `Amazon sales after ${kdpMonth}` : 'Amazon sales (type them in with "Add my numbers")');
  if (snaps.etsy && etsyOld > 8) unseen.push(`Etsy shop visits of the last ${etsyOld} days`);
  if (!w) unseen.push('website visits');
  if (!social) unseen.push('social media');
  const notRead = snaps.social?.meta.find((m) => m.label === 'Not live this time');
  if (notRead) unseen.push(`today's numbers from: ${notRead.value.split(/ (?=[A-Z][a-z]+(?:[A-Z][a-z]+)?: )/).map((s) => s.split(':')[0]).join(', ')}`);

  // ----- how things are
  if (orders != null) {
    const amazon = kdpUnits == null ? '' : ` Amazon: ${many(kdpUnits, 'copy', 'copies')} in ${kdpMonth}.`;
    points.push({
      tone: orders + (kdpUnits ?? 0) > 0 ? 'good' : 'bad',
      title: 'Sales',
      text: `${orders ? `${many(orders, 'Etsy order')}${revenue == null ? '' : `, ${cad(revenue)}`}` : 'No Etsy orders'} in the last 30 days.${amazon}`,
    });
  }
  if (visits != null) {
    const wk = weekCompare(w?.daily);
    const small = wk ? Math.max(wk.visits, wk.prevVisits) < SMALL_WEEK : true;
    const trend = !wk ? '' : small ? ` This week ${n(wk.visits)}, last week ${n(wk.prevVisits)}: too few to call a trend.` : ` This week ${n(wk.visits)} against ${n(wk.prevVisits)} (${changeText(wk.visits, wk.prevVisits)}).`;
    points.push({
      tone: !wk || small ? 'plain' : wk.visits > wk.prevVisits * 1.1 ? 'good' : wk.visits < wk.prevVisits * 0.9 ? 'watch' : 'plain',
      title: 'Website',
      text: `About ${n(visits)} visits in 30 days${onBook == null ? '' : `, ${n(onBook)} of them on a book page`}${pressed == null ? '' : ` and ${n(pressed)} presses of a Buy button`}.${trend}`,
    });
  }
  // A network whose newest posts all read 0 is more likely uncounted than unseen,
  // so it is named as a gap and never called the weakest network.
  const uncounted = social ? zeroLately(snaps.social?.posts ?? [], social.period.to) : [];
  for (const u of uncounted) unseen.push(`${u} views of the last two weeks (they read 0, which may mean not counted yet)`);
  const nets = social ? perPost((snaps.social?.posts ?? []).filter((p) => p.date >= social.period.from && p.date <= social.period.to && !uncounted.includes(p.network))) : [];
  if (social) {
    const now = social.totals.impressions;
    const before = prevSocial?.totals.impressions ?? null;
    const fc = social.totals.followerChange;
    points.push({
      tone: before == null ? 'plain' : now > before * 1.1 ? 'good' : now < before * 0.9 ? 'watch' : 'plain',
      title: 'Social media',
      text: `Seen ${n(now)} times in ${social.period.days} days${before == null ? '' : ` (${changeText(now, before)} on the ${social.period.days} days before)`}. ${n(social.totals.followers)} followers${fc == null ? '' : fc === 0 ? ', no change in the period' : `, ${fc > 0 ? '+' : ''}${n(fc)} in the period`}.`,
    });
  }
  const best = nets[0];
  const worst = nets[nets.length - 1];
  const topPost = social && snaps.social
    ? snaps.social.posts.filter((p) => p.date >= social.period.from && p.date <= social.period.to).sort((a, b) => b.impressions - a.impressions)[0]
    : undefined;
  if (topPost && topPost.impressions > 0) {
    points.push({ tone: 'good', title: 'Best post', text: `${short(topPost.text) ? `"${short(topPost.text)}"` : `A ${topPost.format.toLowerCase()}`} on ${topPost.network}, ${n(topPost.impressions)} views.` });
  }

  // ----- where people drop off: the first weak step decides the conclusion
  const sold = (orders ?? 0) + (kdpUnits ?? 0);
  const fromSocial = (w?.referrers ?? []).filter((r) => SOCIAL_SOURCE.test(r.source)).reduce((a, r) => a + r.visits, 0);
  const soldLine = orders == null ? '' : sold > 0 ? 'Books are selling. ' : `No sales ${kdpKnown ? 'on Etsy or Amazon' : 'on Etsy'} in the last 30 days. `;
  let conclusion: string;
  if (visits == null) {
    conclusion = `${soldLine}Website numbers are missing, so there is no telling where buyers drop off.`;
  } else if (visits < ENOUGH_VISITS) {
    conclusion = `${soldLine}The main limit is visitors: ${social ? `posts were seen ${n(social.totals.impressions)} times in ${social.period.days} days, but ` : ''}only about ${n(visits)} visits reached the website in 30 days. That is too few to judge the book pages or prices by.`;
    actions.push({
      what: 'Send more viewers to one page: name logicmanse.ca/free-samples out loud and on screen in every video, and link it in each profile.',
      why: `About ${n(fromSocial)} of ${n(visits)} visits can be traced to social media (some more hide under "Direct").`,
    });
  } else if (onBook != null && onBook / visits < REACH_BOOK) {
    conclusion = `${soldLine}Enough people visit, but only ${pct(onBook, visits)} go on to a book page. The way from the first page to the books is the weak step.`;
    actions.push({ what: 'Lead with one book at the top of the home page and point video links straight at its page.', why: `${n(onBook)} of ${n(visits)} visits reached a book page.` });
  } else if (onBook && pressed != null && pressed / onBook < PRESS_BUY) {
    conclusion = `${soldLine}People do look at the books, but only ${pct(pressed, onBook)} press Buy. The book pages are the weak step.`;
    actions.push({ what: 'Improve the most visited book page first: price near the top, inside pages, and one clear Buy button.', why: `${n(pressed)} Buy presses from ${n(onBook)} book-page visits.` });
  } else if (orders === 0 && pressed != null && pressed >= 20) {
    conclusion = `${soldLine}People press Buy and then stop at the shop${kdpKnown ? '' : ', or buy on Amazon where this page can\'t see it'}. The Etsy listing, price or reviews are the weak step.`;
    actions.push({ what: 'Check the Etsy listing people land on: first photo, price against similar items, and the first reviews.', why: `${n(pressed)} Buy presses, 0 Etsy orders.` });
  } else {
    conclusion = sold > 0
      ? 'Books are selling and no step stands out as broken. Do more of what already works.'
      : `${soldLine}No single step stands out as broken; the numbers are still small.`;
  }

  // ----- the next best actions
  const stuck = scorecard(tracked, snaps, manual)
    .filter((r) => r.kind !== 'Etsy' && (r.visits ?? 0) >= ENOUGH_PAGE_VISITS && (r.etsyClicks ?? 0) + (r.amazonClicks ?? 0) === 0)
    .sort((a, b) => (b.visits ?? 0) - (a.visits ?? 0))[0];
  if (stuck) actions.push({ what: `Look at the ${stuck.label} page: people come but nobody presses Buy.`, why: `About ${n(stuck.visits ?? 0)} visits and 0 Buy presses in 30 days.` });
  if (best && worst && best !== worst && best.average >= 2 * Math.max(worst.average, 1)) {
    actions.push({
      what: `Put your effort into ${best.network} first, and spend less time on ${worst.network}.`,
      why: `Views per post: ${n(best.average)} on ${best.network} (${best.posts} posts) against ${n(worst.average)} on ${worst.network} (${worst.posts} posts).`,
    });
  }
  if (topPost && topPost.impressions >= 200) {
    actions.push({ what: `Make a follow-up to your best post${short(topPost.text, 40) ? `, "${short(topPost.text, 40)}"` : ''}.`, why: `${n(topPost.impressions)} views on ${topPost.network}, the most in this period.` });
  }
  const targets = manual.targets;
  if (!targets.visits && !targets.orders && !targets.revenue) actions.push({ what: 'Set a monthly goal for visits and orders with "Add my numbers".', why: 'No goals are set, so nothing on this page can say "on track".' });

  const goalMet = targets.orders > 0 && (orders ?? 0) >= targets.orders;
  const status: Summary['status'] = orders == null && visits == null
    ? { tone: 'plain', label: 'Not enough numbers' }
    : goalMet
      ? { tone: 'good', label: 'On target' }
      : sold > 0
        ? { tone: 'good', label: 'Selling' }
        : kdpKnown
          ? { tone: 'bad', label: 'Needs attention: no sales' }
          : { tone: 'bad', label: 'Needs attention: no Etsy sales' };
  return { status, points, conclusion, actions: actions.slice(0, 3), unseen };
}
