// The numbers only the publisher can supply (KDP royalties, ad spend, costs,
// email list size, reviews, targets), kept in this Worker's KV store. They are
// checked by src/lib/dashboard/manual.ts, the same code the page uses, so a
// bad body is refused whoever sends it.
import { EMPTY_MANUAL, MAX_MANUAL, ManualError, parseManual, type Manual } from '../../../src/lib/dashboard/manual';

const KEY = 'manual:v1';

export async function readManual(kv: KVNamespace): Promise<Manual> {
  const raw = await kv.get(KEY);
  if (!raw) return EMPTY_MANUAL;
  try {
    return parseManual(JSON.parse(raw));
  } catch {
    return EMPTY_MANUAL;
  }
}

/** Replaces the saved numbers with a checked copy of `text`. */
export async function saveManual(kv: KVNamespace, text: string): Promise<Manual> {
  if (text.length > MAX_MANUAL * 2) throw new ManualError('That is too much to store.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ManualError('The numbers are not valid JSON.');
  }
  const clean = parseManual(parsed);
  await kv.put(KEY, JSON.stringify(clean));
  return clean;
}

export { ManualError };
