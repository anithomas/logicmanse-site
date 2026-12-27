// Numbers only the publisher can supply: Amazon KDP royalties, ad spend,
// other costs, email list size, reviews and targets. They are typed into the
// dashboard, checked here (in the page and again in the admin Worker, which
// keeps them in its own KV store), and shown beside the live numbers.
// Pure functions, no DOM.

export const CURRENCIES = ['CAD', 'USD', 'GBP', 'EUR', 'AUD'] as const;
export const COST_CATEGORIES = ['Etsy fees', 'Printing', 'Other'] as const;
export const AD_CHANNELS = ['Amazon Ads', 'Etsy Ads', 'Other'] as const;
export const REVIEW_CHANNELS = ['Amazon', 'Etsy'] as const;

export type Currency = (typeof CURRENCIES)[number];

export type Manual = {
  /** One row per book and month, from the monthly KDP report. */
  kdp: { month: string; book: string; units: number; royalties: number; currency: Currency }[];
  /** What an ad campaign cost in a month and what the ad's own report says it sold. */
  ads: { month: string; channel: string; spend: number; sales: number; orders: number; currency: Currency }[];
  /** Other money out in a month. */
  costs: { month: string; category: string; amount: number; currency: Currency }[];
  /** Email list size on a day, read from Hostinger Reach. */
  email: { date: string; subscribers: number }[];
  /** Review count and average rating for a book on a store, on a day. */
  reviews: { date: string; book: string; channel: string; count: number; rating: number }[];
  /** Goals for the last-30-days numbers; 0 means none set. */
  targets: { visits: number; orders: number; revenue: number; subscribers: number };
};

export const EMPTY_MANUAL: Manual = { kdp: [], ads: [], costs: [], email: [], reviews: [], targets: { visits: 0, orders: 0, revenue: 0, subscribers: 0 } };

/** Largest stored document, in characters of JSON. */
export const MAX_MANUAL = 60_000;
const MAX_ROWS = 240;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[A-Za-z0-9-]{1,60}$/;

export class ManualError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function amount(v: unknown, where: string, max = 10_000_000): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > max) throw new ManualError(`${where} should be a number of 0 or more.`);
  return Math.round(n * 100) / 100;
}

function whole(v: unknown, where: string): number {
  const n = amount(v, where, 100_000_000);
  if (!Number.isInteger(n)) throw new ManualError(`${where} should be a whole number.`);
  return n;
}

function oneOf<T extends string>(v: unknown, list: readonly T[], where: string): T {
  if (typeof v !== 'string' || !(list as readonly string[]).includes(v)) throw new ManualError(`${where} should be one of: ${list.join(', ')}.`);
  return v as T;
}

function pattern(v: unknown, re: RegExp, where: string, hint: string): string {
  if (typeof v !== 'string' || !re.test(v)) throw new ManualError(`${where} should look like ${hint}.`);
  return v;
}

function list<T>(o: Record<string, unknown>, key: string, map: (r: Record<string, unknown>, at: string) => T): T[] {
  const v = o[key];
  if (v == null) return [];
  if (!Array.isArray(v)) throw new ManualError(`"${key}" should be a list.`);
  if (v.length > MAX_ROWS) throw new ManualError(`"${key}" has too many rows (most ${MAX_ROWS}).`);
  return v.map((r, i) => {
    if (!isObj(r)) throw new ManualError(`${key} row ${i + 1} is not a record.`);
    return map(r, `${key} row ${i + 1}`);
  });
}

/** Checks the whole document and returns a clean copy of only known fields. */
export function parseManual(o: unknown): Manual {
  if (!isObj(o)) throw new ManualError('The numbers should be a JSON object.');
  const t = isObj(o.targets) ? o.targets : {};
  const out: Manual = {
    kdp: list(o, 'kdp', (r, at) => ({
      month: pattern(r.month, MONTH, `${at} month`, '2026-12'),
      book: pattern(r.book, KEY, `${at} book`, 'a book key'),
      units: whole(r.units, `${at} units`),
      royalties: amount(r.royalties, `${at} royalties`),
      currency: oneOf(r.currency, CURRENCIES, `${at} currency`),
    })),
    ads: list(o, 'ads', (r, at) => ({
      month: pattern(r.month, MONTH, `${at} month`, '2026-12'),
      channel: oneOf(r.channel, AD_CHANNELS, `${at} channel`),
      spend: amount(r.spend, `${at} spend`),
      sales: amount(r.sales, `${at} sales`),
      orders: whole(r.orders, `${at} orders`),
      currency: oneOf(r.currency, CURRENCIES, `${at} currency`),
    })),
    costs: list(o, 'costs', (r, at) => ({
      month: pattern(r.month, MONTH, `${at} month`, '2026-12'),
      category: oneOf(r.category, COST_CATEGORIES, `${at} category`),
      amount: amount(r.amount, `${at} amount`),
      currency: oneOf(r.currency, CURRENCIES, `${at} currency`),
    })),
    email: list(o, 'email', (r, at) => ({ date: pattern(r.date, DAY, `${at} date`, '2026-12-27'), subscribers: whole(r.subscribers, `${at} subscribers`) })),
    reviews: list(o, 'reviews', (r, at) => {
      const rating = amount(r.rating, `${at} rating`, 5);
      return {
        date: pattern(r.date, DAY, `${at} date`, '2026-12-27'),
        book: pattern(r.book, KEY, `${at} book`, 'a book key'),
        channel: oneOf(r.channel, REVIEW_CHANNELS, `${at} channel`),
        count: whole(r.count, `${at} count`),
        rating,
      };
    }),
    targets: {
      visits: whole(t.visits ?? 0, 'The visits target'),
      orders: whole(t.orders ?? 0, 'The orders target'),
      revenue: amount(t.revenue ?? 0, 'The revenue target'),
      subscribers: whole(t.subscribers ?? 0, 'The subscribers target'),
    },
  };
  if (JSON.stringify(out).length > MAX_MANUAL) throw new ManualError('There is too much to store.');
  return out;
}

/** The newest row of each kind, for "latest list size" style lines. */
export function latest<T extends { date: string }>(rows: T[]): T | null {
  return rows.reduce<T | null>((best, r) => (!best || r.date > best.date ? r : best), null);
}

/** Money in and out per month and currency, worked out only from what was
    entered: KDP royalties and Etsy revenue in, ad spend and other costs out. */
export type MonthMoney = { month: string; currency: string; kdp: number; etsy: number; ads: number; costs: number; net: number };

export function moneyByMonth(m: Manual, etsyByMonth: Map<string, number>): MonthMoney[] {
  const rows = new Map<string, MonthMoney>();
  const row = (month: string, currency: string) => {
    const k = `${month}|${currency}`;
    let r = rows.get(k);
    if (!r) rows.set(k, (r = { month, currency, kdp: 0, etsy: 0, ads: 0, costs: 0, net: 0 }));
    return r;
  };
  for (const [month, rev] of etsyByMonth) row(month, 'CAD').etsy += rev;
  for (const r of m.kdp) row(r.month, r.currency).kdp += r.royalties;
  for (const r of m.ads) row(r.month, r.currency).ads += r.spend;
  for (const r of m.costs) row(r.month, r.currency).costs += r.amount;
  for (const r of rows.values()) {
    r.net = Math.round((r.kdp + r.etsy - r.ads - r.costs) * 100) / 100;
    for (const k of ['kdp', 'etsy', 'ads', 'costs'] as const) r[k] = Math.round(r[k] * 100) / 100;
  }
  return [...rows.values()].sort((a, b) => b.month.localeCompare(a.month) || a.currency.localeCompare(b.currency));
}
