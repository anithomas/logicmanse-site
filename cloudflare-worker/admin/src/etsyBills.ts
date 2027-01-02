// Etsy's monthly card bills ("Your payment of CA$1.11 has been received"),
// picked up from email so the publisher doesn't type them in. Gmail forwards
// only billing@etsy.com mail to a private address that Cloudflare Email
// Routing hands to this Worker. Only a genuine-looking bill is kept, and only
// its month and amount; the mail itself is never stored.
import { parseManual, type Manual } from '../../../src/lib/dashboard/manual';
import { readManual } from './manual';

export interface BillEnv {
  DASH_KV: KVNamespace;
}

export type Bill = { month: string; amount: number };

const SUBJECT = /^Your payment of CA\$(\d{1,3}(?:,\d{3})*(?:\.\d{2})?) has been received$/;
const MAX_BILL = 500;
const CATEGORY = 'Etsy fees';

/** Month (YYYY-MM) of a date as seen in Toronto, where the bill is charged. */
export function torontoMonth(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit' }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}`;
}

/** The bill in a message's headers, or null when it is not a genuine Etsy bill. */
export function parseBill(h: Headers): Bill | null {
  const from = (h.get('from') ?? '').toLowerCase();
  if (!/<billing@etsy\.com>$|^billing@etsy\.com$/.test(from.trim())) return null;
  // Etsy's own DKIM signature must have passed where the mail first arrived.
  const auth = (h.get('authentication-results') ?? '').toLowerCase();
  if (!/dkim=pass[^;]*header\.(d|i)=@?(\S+\.)?etsy\.com/.test(auth)) return null;
  const m = SUBJECT.exec((h.get('subject') ?? '').trim());
  if (!m) return null;
  const amount = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_BILL) return null;
  const sent = new Date(h.get('date') ?? '');
  if (Number.isNaN(sent.getTime())) return null;
  // A bill dated far from now is a replay or a forged date.
  if (Math.abs(Date.now() - sent.getTime()) > 7 * 86_400_000) return null;
  return { month: torontoMonth(sent), amount: Math.round(amount * 100) / 100 };
}

/** Adds a bill to that month's "Etsy fees" row (CAD), keeping everything else. */
export function addBill(manual: Manual, bill: Bill): Manual {
  const costs = manual.costs.map((c) => ({ ...c }));
  const row = costs.find((c) => c.month === bill.month && c.category === CATEGORY && c.currency === 'CAD');
  if (row) row.amount = Math.round((row.amount + bill.amount) * 100) / 100;
  else costs.push({ month: bill.month, category: CATEGORY, amount: bill.amount, currency: 'CAD' });
  return parseManual({ ...manual, costs });
}

/** Handles one forwarded email. Returns what it did, for tests and logs. */
export async function takeEmail(env: BillEnv, headers: Headers): Promise<'added' | 'duplicate' | 'ignored'> {
  const bill = parseBill(headers);
  if (!bill) return 'ignored';
  const id = (headers.get('message-id') ?? '').trim();
  if (!id) return 'ignored';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
  const seenKey = `etsybill:seen:${[...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  if (await env.DASH_KV.get(seenKey)) return 'duplicate';
  const next = addBill(await readManual(env.DASH_KV), bill);
  await env.DASH_KV.put('manual:v1', JSON.stringify(next));
  await env.DASH_KV.put(seenKey, '1', { expirationTtl: 60 * 86_400 });
  return 'added';
}
