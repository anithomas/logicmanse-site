// The live book catalog: one Firestore document per title in the
// `catalog` collection (project: logicmanse-site).
//
// The site's static data (src/data/books.ts and src/data/site.ts) is still
// the full record for every built-in title and is what the HTML is built
// from. The catalog only OVERRIDES a few things live, with no rebuild:
//   - the Etsy price shown on buy buttons and edition lists
//   - whether a title is listed on /books/ ("visible")
//   - the title text on /books/
// and it can ADD brand-new titles, shown on /books/ as cards that link
// straight to Etsy/Amazon until they get a full product page.
//
// Only the admin (see firebase/firestore.rules) can write here. Anyone can
// read, because these are the prices printed on a public shop page.
//
// The validators below mirror the security rules field for field. The
// rules are what actually enforce them; these exist so the admin page can
// show a friendly message before Firestore refuses the write.
import { getFirestore, collection, getDocs, connectFirestoreEmulator, type Firestore } from 'firebase/firestore/lite';
import { getFirebaseApp } from './firebase';

export const CATALOG_COLLECTION = 'catalog';

export const CATEGORIES = ['Coloring & Activity Book', 'Cookbook', 'Log Book', 'Journal'] as const;
export type Category = (typeof CATEGORIES)[number];

/** Keys of the titles that have a full product page in the codebase.
    Only these may be stored with builtIn: true (enforced by the rules). */
export const BUILT_IN_KEYS = [
  'leia',
  'leiaKindergarten',
  'rentalLog',
  'heartHealth',
  'heartHealthPocket',
  'renovationLog',
  'familyTableFavorites',
] as const;

export interface CatalogEntry {
  id: string;
  title: string;
  tagline: string;
  category: Category;
  /** Canadian dollars as text, "3.99", or '' for no price. */
  etsyPrice: string;
  visible: boolean;
  order: number;
  builtIn: boolean;
  coverUrl: string;
  etsyUrl: string;
  amazonUrl: string;
}

export const LIMITS = { title: 120, tagline: 280, url: 500, order: 999 } as const;

// Same patterns as the rules. Character class excludes quotes, angle
// brackets, spaces and backslashes so a stored URL can never break out of
// an attribute, even if a renderer forgot to escape it.
const URL_CHARS = "[A-Za-z0-9._~:/?#@!$&()*+,;=%-]";
export const PATTERNS = {
  id: /^[A-Za-z0-9-]{1,40}$/,
  price: /^([0-9]{1,3}[.][0-9]{2})?$/,
  cover: new RegExp(`^(|https://${URL_CHARS}+|/[A-Za-z0-9._~-][A-Za-z0-9._~/-]*)$`),
  etsy: new RegExp(`^(|https://(www[.])?etsy[.]com/${URL_CHARS}+)$`),
  amazon: new RegExp(`^(|https://(www[.])?amazon[.](com|ca)/${URL_CHARS}+)$`),
};

/** Human-readable problems with an entry, empty when it is valid. */
export function validateEntry(e: CatalogEntry): string[] {
  const errors: string[] = [];
  if (!PATTERNS.id.test(e.id)) errors.push('ID: letters, numbers and dashes only, up to 40.');
  const title = e.title.trim();
  if (!title || title.length > LIMITS.title) errors.push(`Title: 1 to ${LIMITS.title} characters.`);
  if (e.tagline.length > LIMITS.tagline) errors.push(`Tagline: up to ${LIMITS.tagline} characters.`);
  if (!(CATEGORIES as readonly string[]).includes(e.category)) errors.push('Pick a category.');
  if (!PATTERNS.price.test(e.etsyPrice)) errors.push('Price: like 3.99, or leave empty.');
  if (!Number.isInteger(e.order) || e.order < 0 || e.order > LIMITS.order) errors.push('Order: a whole number 0 to 999.');
  for (const [label, value, re] of [
    ['Cover', e.coverUrl, PATTERNS.cover],
    ['Etsy link', e.etsyUrl, PATTERNS.etsy],
    ['Amazon link', e.amazonUrl, PATTERNS.amazon],
  ] as const) {
    if (value.length > LIMITS.url || !re.test(value)) errors.push(`${label}: must be a full https link${label === 'Etsy link' ? ' on etsy.com' : label === 'Amazon link' ? ' on amazon.com or amazon.ca' : ''}.`);
  }
  if (e.builtIn && !(BUILT_IN_KEYS as readonly string[]).includes(e.id)) errors.push('Only existing site titles can be built-in.');
  return errors;
}

/** Coerce an untrusted Firestore document into a CatalogEntry, or null if
    it does not look like one. Public pages render from this, so anything
    off-shape is dropped rather than shown. */
export function parseEntry(id: string, d: Record<string, unknown>): CatalogEntry | null {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const entry: CatalogEntry = {
    id,
    title: str(d.title),
    tagline: str(d.tagline),
    category: str(d.category) as Category,
    etsyPrice: str(d.etsyPrice),
    visible: d.visible === true,
    order: typeof d.order === 'number' ? d.order : 0,
    builtIn: d.builtIn === true,
    coverUrl: str(d.coverUrl),
    etsyUrl: str(d.etsyUrl),
    amazonUrl: str(d.amazonUrl),
  };
  return validateEntry(entry).length ? null : entry;
}

let catalogDb: Firestore | null = null;

/** The Firestore handle every catalog read and write uses. In local
    testing (`PUBLIC_FIREBASE_EMULATORS=1 npm run dev`, see
    docs/ADMIN_SETUP.md) it talks to the emulator instead of the real
    project; that branch is stripped from the production build. */
export function getCatalogDb(): Firestore {
  if (!catalogDb) {
    catalogDb = getFirestore(getFirebaseApp());
    if (import.meta.env.DEV && import.meta.env.PUBLIC_FIREBASE_EMULATORS === '1') {
      connectFirestoreEmulator(catalogDb, '127.0.0.1', 8080);
    }
  }
  return catalogDb;
}

/** Every valid catalog entry, sorted by `order` then title. Throws on any
    network/Firestore failure; callers keep the static page as it is. */
export async function fetchCatalog(): Promise<CatalogEntry[]> {
  const snap = await getDocs(collection(getCatalogDb(), CATALOG_COLLECTION));
  return snap.docs
    .map((doc) => parseEntry(doc.id, doc.data()))
    .filter((e): e is CatalogEntry => e !== null)
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

export const priceLabel = (price: string) => (price ? `CA$${price}` : '');
