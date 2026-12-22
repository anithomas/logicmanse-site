// Applies the live catalog (see src/lib/catalog.ts) to a page that was
// built from the static data. Progressive enhancement only: if Firestore is
// unreachable, or a title has no catalog entry, the built-in HTML stands.
//
// Markers it looks for:
//   [data-catalog-price="<key>"]  text replaced with the live Etsy price
//   [data-catalog-title="<key>"]  text replaced with the live title
//   [data-catalog-card="<key>"]   hidden when the title is set to hidden
//   [data-catalog-group]          hidden when every card inside it is hidden
//   [data-catalog-new]            un-hidden and filled with new titles
//
// Everything is written with textContent / validated attributes, never
// innerHTML, so a catalog value can't inject markup.
import { fetchCatalog, priceLabel, PATTERNS, type CatalogEntry } from './catalog';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function buyLink(href: string, label: string, store: string, bookId: string) {
  const a = el('a', 'inline-block text-center rounded-lg px-5 py-3 bg-forest hover:bg-forest-light text-white text-sm font-bold transition-colors', label);
  a.href = href;
  a.rel = 'noopener';
  a.dataset.umamiEvent = 'buy-click';
  a.dataset.umamiEventStore = store;
  a.dataset.umamiEventBook = bookId;
  return a;
}

function newTitleCard(e: CatalogEntry): HTMLElement {
  const card = el('article', 'grid sm:grid-cols-[auto_1fr] gap-6 items-start bg-slate-50 border border-slate-200 rounded-xl p-8');
  if (e.coverUrl && PATTERNS.cover.test(e.coverUrl)) {
    const img = el('img', 'rounded shadow-md w-28 h-auto justify-self-center sm:justify-self-start');
    img.src = e.coverUrl;
    img.alt = `${e.title} book cover`;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    card.append(img);
  }
  const body = el('div', '');
  body.append(
    el('span', 'inline-block text-xs font-bold uppercase tracking-wide text-slate-600 mb-3', `${e.category} · ${e.etsyUrl || e.amazonUrl ? 'Available' : 'Coming soon'}`),
    el('h2', 'text-2xl font-serif font-bold text-navy mb-3', e.title),
  );
  if (e.tagline) body.append(el('p', 'text-slate-600 leading-relaxed mb-4', e.tagline));
  const buttons = el('div', 'flex flex-wrap gap-3');
  if (e.etsyUrl && PATTERNS.etsy.test(e.etsyUrl)) {
    buttons.append(buyLink(e.etsyUrl, `Buy on Etsy${e.etsyPrice ? ` · ${priceLabel(e.etsyPrice)}` : ''} →`, 'etsy', e.id));
  }
  if (e.amazonUrl && PATTERNS.amazon.test(e.amazonUrl)) {
    buttons.append(buyLink(e.amazonUrl, 'Buy on Amazon →', 'amazon', e.id));
  }
  if (buttons.childElementCount) body.append(buttons);
  card.append(body);
  return card;
}

export async function hydrateCatalog(): Promise<void> {
  const entries = await fetchCatalog();
  if (!entries.length) return;
  const byId = new Map(entries.map((e) => [e.id, e]));

  document.querySelectorAll<HTMLElement>('[data-catalog-price]').forEach((node) => {
    const e = byId.get(node.dataset.catalogPrice ?? '');
    if (e?.etsyPrice) node.textContent = priceLabel(e.etsyPrice);
  });

  document.querySelectorAll<HTMLElement>('[data-catalog-title]').forEach((node) => {
    const e = byId.get(node.dataset.catalogTitle ?? '');
    if (e?.title) node.textContent = e.title;
  });

  document.querySelectorAll<HTMLElement>('[data-catalog-card]').forEach((node) => {
    const e = byId.get(node.dataset.catalogCard ?? '');
    if (e && !e.visible) node.hidden = true;
  });

  // A category whose every title is hidden disappears with them, rather
  // than leaving an empty heading. Series cards have no marker, so a
  // category holding a series always stays.
  document.querySelectorAll<HTMLElement>('[data-catalog-group]').forEach((group) => {
    const cards = group.querySelectorAll<HTMLElement>('a[href]');
    if (cards.length && [...cards].every((c) => c.hidden)) group.hidden = true;
  });

  const fresh = entries.filter((e) => !e.builtIn && e.visible);
  document.querySelectorAll<HTMLElement>('[data-catalog-new]').forEach((section) => {
    const list = section.querySelector<HTMLElement>('[data-catalog-new-list]');
    if (!list || !fresh.length) return;
    list.replaceChildren(...fresh.map(newTitleCard));
    section.hidden = false;
  });
}
