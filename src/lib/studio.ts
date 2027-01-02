// Publisher's Studio (/admin/): Google sign-in, the admin check, and the
// title/price editor. See src/pages/admin.astro for the security model.
//
// Nothing here is a security boundary on its own. Every write goes to
// Firestore, where firebase/firestore.rules decides. The checks in this file
// exist to give the admin a clear message, and to keep the editor out of
// sight of anyone else.
import {
  GoogleAuthProvider,
  browserSessionPersistence,
  connectAuthEmulator,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore/lite';
import { getFirebaseApp } from './firebase';
import type { DashboardTab } from './dashboard/studio-dashboard';
import { onPublicSite } from './admin-host';
import {
  CATALOG_COLLECTION,
  CATEGORIES,
  PATTERNS,
  getCatalogDb,
  parseEntry,
  priceLabel,
  validateEntry,
  type CatalogEntry,
  type Category,
} from './catalog';

/** Signed out automatically after this long with no click or key press. */
const IDLE_MS = 20 * 60 * 1000;
/** localStorage flag that shows the "Studio" shortcut on the public site. */
const STUDIO_FLAG = 'lm-studio';

const ACCENTS: [string, string][] = [
  ['#ff4d8d', '#ffb020'],
  ['#12d6b0', '#38bdf8'],
  ['#7c5cff', '#ff4d8d'],
  ['#ffb020', '#12d6b0'],
  ['#38bdf8', '#7c5cff'],
];

type Row = { entry: CatalogEntry; live: boolean; updatedAt?: Date };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: (Node | string | null | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

function readJson<T>(id: string, fallback: T): T {
  try {
    return JSON.parse(document.getElementById(id)?.textContent ?? '') as T;
  } catch {
    return fallback;
  }
}

function toast(message: string, bad = false) {
  const t = h('div', { class: `toast${bad ? ' bad' : ''}`, text: message });
  $('toasts').append(t);
  setTimeout(() => t.remove(), bad ? 7000 : 3500);
}

function confetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = $('confetti');
  const colors = ['#ff4d8d', '#ffb020', '#12d6b0', '#38bdf8', '#7c5cff', '#ffffff'];
  for (let i = 0; i < 70; i++) {
    const bit = h('span', { class: 'bit' });
    bit.style.left = `${50 + (Math.random() - 0.5) * 30}%`;
    bit.style.top = '-20px';
    bit.style.background = colors[i % colors.length];
    bit.style.setProperty('--dx', `${(Math.random() - 0.5) * 900}px`);
    bit.style.setProperty('--rot', `${Math.random() * 900 - 450}deg`);
    bit.style.animationDelay = `${Math.random() * 0.25}s`;
    box.append(bit);
    setTimeout(() => bit.remove(), 1900);
  }
}

const slugify = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'title';

const friendlyError = (err: unknown) => {
  const code = (err as { code?: string })?.code ?? '';
  if (code.includes('permission-denied')) return 'Firestore refused that change. Are you signed in as the admin, and are the security rules published?';
  if (code.includes('unavailable')) return 'Could not reach Firestore. Check the connection and try again.';
  return 'Something went wrong saving that. Nothing was changed.';
};

export function startStudio() {
  // Refuse to run inside someone else's frame (clickjacking).
  if (window.top !== window.self) {
    document.body.replaceChildren();
    return;
  }

  const app = getFirebaseApp();
  const auth = getAuth(app);
  const db = getCatalogDb();
  // Local testing only (`PUBLIC_FIREBASE_EMULATORS=1 npm run dev`, see
  // docs/ADMIN_SETUP.md): talk to the Firebase emulators instead of the
  // real project. Stripped from the production build.
  if (import.meta.env.DEV && import.meta.env.PUBLIC_FIREBASE_EMULATORS === '1') {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }
  const seed = readJson<CatalogEntry[]>('seed-data', []);
  const productHrefs = readJson<Record<string, string>>('product-hrefs', {});
  const bundlePages = readJson<Record<string, string>>('bundle-pages', {});
  const seriesOf = readJson<Record<string, string>>('series-of', {});

  const gateMsg = $('gate-msg');
  const signinBtn = $<HTMLButtonElement>('signin');
  let user: User | null = null;
  let rows: Row[] = [];
  let idleTimer = 0;
  let dashboard: DashboardTab | null = null;
  let commentsTab: import('./dashboard/studio-comments').CommentsTab | null = null;
  let recentTab: import('./dashboard/studio-recent').RecentTab | null = null;

  const setGate = (msg: string, bad = false) => {
    gateMsg.textContent = msg;
    gateMsg.classList.toggle('bad', bad);
  };

  const showGate = () => {
    $('studio').hidden = true;
    $('gate').hidden = false;
    $('grid').replaceChildren();
    // Take the business numbers off the page as soon as the admin leaves.
    dashboard?.wipe();
    commentsTab?.wipe();
    recentTab?.wipe();
    // Go back to the front page, so the next sign-in opens on the Dashboard.
    showTab('dashboard');
  };

  // ---------- tabs: Shelf | Dashboard ----------

  // The dashboard's code loads only when its tab first opens, and its
  // numbers come from Firestore, readable by the admin alone.
  async function openDashboardTab() {
    if (!dashboard) {
      const { openDashboard } = await import('./dashboard/studio-dashboard');
      dashboard = openDashboard(db, () => user, toast);
    }
    await dashboard.refresh();
  }

  async function openCommentsTab(hash: string) {
    if (!commentsTab) {
      const { openComments } = await import('./dashboard/studio-comments');
      commentsTab = openComments($('comments-view'), () => user, toast);
    }
    await commentsTab.show(hash);
  }

  async function openRecentTab() {
    if (!recentTab) {
      const { openRecent } = await import('./dashboard/studio-recent');
      recentTab = openRecent($('recent-view'), () => user);
    }
    await recentTab.show();
  }

  type Tab = 'shelf' | 'dashboard' | 'comments' | 'recent';
  function showTab(tab: Tab) {
    document.querySelectorAll<HTMLButtonElement>('.tab[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
    $('shelf-view').hidden = tab !== 'shelf';
    $('dash-view').hidden = tab !== 'dashboard';
    $('comments-view').hidden = tab !== 'comments';
    $('recent-view').hidden = tab !== 'recent';
    // A post's own page keeps its address (#comments/facebook/<id>) so it can be linked and reloaded.
    const hash = tab === 'dashboard' ? '#dashboard' : tab === 'recent' ? '#recent' : tab === 'comments' ? (window.location.hash.startsWith('#comments') ? window.location.hash : '#comments') : '#shelf';
    if (window.location.hash !== hash) history.replaceState(null, '', `${window.location.pathname}${hash}`);
    if (tab === 'dashboard' && user) {
      openDashboardTab().catch(() => toast('Could not open the dashboard. Please try again.', true));
    }
    if (tab === 'recent' && user) {
      openRecentTab().catch(() => toast('Could not open the last 48 hours. Please try again.', true));
    }
    if (tab === 'comments' && user) {
      openCommentsTab(hash).catch(() => toast('Could not open the comments. Please try again.', true));
    }
  }

  document.querySelectorAll<HTMLButtonElement>('.tab[data-tab]').forEach((b) => {
    b.addEventListener('click', () => showTab(b.dataset.tab === 'dashboard' ? 'dashboard' : b.dataset.tab === 'comments' ? 'comments' : b.dataset.tab === 'recent' ? 'recent' : 'shelf'));
  });

  // Links from the dashboard (#comments/<network>/<post>) open that post's page.
  window.addEventListener('hashchange', () => {
    if (user && window.location.hash.startsWith('#comments')) showTab('comments');
    if (user && window.location.hash === '#recent') showTab('recent');
  });

  const forget = () => {
    try { localStorage.removeItem(STUDIO_FLAG); } catch { /* storage blocked */ }
  };

  const resetIdle = () => {
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(async () => {
      await signOut(auth);
      setGate('Signed out after 20 quiet minutes, to keep the studio safe.');
    }, IDLE_MS);
  };

  // ---------- sign-in ----------

  // Session-only: closing the tab or browser signs the admin out.
  setPersistence(auth, browserSessionPersistence)
    .catch(() => undefined)
    .finally(() => {
      signinBtn.disabled = false;
    });

  signinBtn.addEventListener('click', async () => {
    signinBtn.disabled = true;
    setGate('Opening Google sign-in…');
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code.includes('popup-blocked')) setGate('Your browser blocked the sign-in window. Allow pop-ups for this site and try again.', true);
      else if (code.includes('unauthorized-domain')) setGate('This web address is not on the Firebase sign-in list yet (see the setup guide).', true);
      else if (code.includes('operation-not-allowed')) setGate('Google sign-in is not switched on in Firebase yet (see the setup guide).', true);
      else if (!code.includes('popup-closed') && !code.includes('cancelled-popup')) setGate('Sign-in did not finish. Please try again.', true);
      else setGate('');
    } finally {
      signinBtn.disabled = false;
    }
  });

  $('signout').addEventListener('click', async () => {
    forget();
    await signOut(auth);
    setGate('Signed out. See you next time.');
  });

  onAuthStateChanged(auth, async (u) => {
    user = u;
    if (!u) {
      window.clearTimeout(idleTimer);
      showGate();
      if (gateMsg.textContent === 'Checking the door…') setGate('');
      return;
    }

    setGate('Checking your access…');
    const viaGoogle = u.providerData.some((p) => p.providerId === 'google.com');
    let isAdmin = false;
    let checkFailed = false;
    if (viaGoogle && u.emailVerified) {
      try {
        isAdmin = (await getDoc(doc(db, 'admins', u.uid))).exists();
      } catch {
        checkFailed = true;
      }
    }

    if (!isAdmin) {
      forget();
      await signOut(auth);
      setGate(
        checkFailed
          ? 'Could not confirm admin access. If you are the publisher, check the setup guide (rules published, admin entry added).'
          : 'This studio is private to the publisher. You have been signed out.',
        true,
      );
      return;
    }

    try { localStorage.setItem(STUDIO_FLAG, '1'); } catch { /* storage blocked */ }
    $('who-name').textContent = u.displayName || u.email || 'Admin';
    $('gate').hidden = true;
    $('studio').hidden = false;
    resetIdle();
    // Always open on the Dashboard, even from an old bookmark ending in #shelf.
    // The shelf opens only from its tab.
    showTab('dashboard');
    await load();
  });

  for (const evt of ['pointerdown', 'keydown'] as const) {
    window.addEventListener(evt, () => user && resetIdle(), { passive: true });
  }

  // ---------- data ----------

  async function load() {
    try {
      const snap = await getDocs(collection(db, CATALOG_COLLECTION));
      const live = new Map<string, Row>();
      snap.docs.forEach((d) => {
        const entry = parseEntry(d.id, d.data());
        if (!entry) return;
        const ts = d.get('updatedAt') as Timestamp | undefined;
        live.set(d.id, { entry, live: true, updatedAt: ts?.toDate?.() });
      });
      rows = [
        ...seed.map((s) => live.get(s.id) ?? { entry: s, live: false }),
        ...[...live.values()].filter((r) => !seed.some((s) => s.id === r.entry.id)),
      ].sort((a, b) => a.entry.order - b.entry.order || a.entry.title.localeCompare(b.entry.title));
      render();
    } catch (err) {
      toast(friendlyError(err), true);
    }
  }

  async function save(entry: CatalogEntry) {
    if (!user) throw new Error('signed out');
    const { id, ...fields } = entry;
    await setDoc(doc(db, CATALOG_COLLECTION, id), {
      ...fields,
      title: fields.title.trim(),
      tagline: fields.tagline.trim(),
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    });
  }

  // ---------- rendering ----------

  function renderStats() {
    const visible = rows.filter((r) => r.entry.visible);
    const prices = rows.map((r) => Number(r.entry.etsyPrice)).filter((p) => p > 0);
    const stat = (num: string, label: string, c1: string, c2: string) => {
      const s = h('div', { class: 'stat' }, h('div', { class: 'stat-num', text: num }), h('div', { class: 'stat-label', text: label }));
      s.style.setProperty('--c1', c1);
      s.style.setProperty('--c2', c2);
      return s;
    };
    $('stats').replaceChildren(
      stat(String(visible.length), 'On the shelf', '#12d6b0', '#38bdf8'),
      stat(String(rows.length - visible.length), 'Hidden', '#ff4d8d', '#7c5cff'),
      stat(String(rows.filter((r) => !r.entry.builtIn).length), 'New titles', '#ffb020', '#ff4d8d'),
      stat(
        prices.length ? `${priceLabel(Math.min(...prices).toFixed(2))}–${Math.max(...prices).toFixed(2)}` : '—',
        'Etsy price range',
        '#7c5cff',
        '#38bdf8',
      ),
    );
  }

  function render() {
    renderStats();
    $('grid').replaceChildren(...rows.map((r, i) => card(r, i)));
    applyFilter();
  }

  function applyFilter() {
    const q = $<HTMLInputElement>('filter').value.trim().toLowerCase();
    $('grid').querySelectorAll<HTMLElement>('.card').forEach((c) => {
      c.hidden = !!q && !(c.dataset.title ?? '').toLowerCase().includes(q);
    });
  }
  $('filter').addEventListener('input', applyFilter);

  function card(row: Row, index: number): HTMLElement {
    const draft: CatalogEntry = { ...row.entry };
    const [a1, a2] = ACCENTS[index % ACCENTS.length];
    const root = h('article', { class: 'card' });
    root.dataset.title = draft.title;
    root.style.setProperty('--accent', a1);
    root.style.setProperty('--accent2', a2);
    root.style.animationDelay = `${Math.min(index, 12) * 50}ms`;

    const saveBtn = h('button', { class: 'save-btn', type: 'button', text: row.live ? 'Save changes' : 'Go live' });
    saveBtn.disabled = row.live;
    const errors = h('p', { class: 'errors', role: 'alert' });

    const markDirty = () => {
      root.classList.add('is-dirty');
      root.classList.toggle('is-hidden', !draft.visible);
      saveBtn.disabled = false;
      errors.textContent = '';
    };

    // Cover
    const cover =
      draft.coverUrl && PATTERNS.cover.test(draft.coverUrl)
        ? Object.assign(h('img', { class: 'cover', alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }), { src: onPublicSite(draft.coverUrl) })
        : h('div', { class: 'cover blank', text: draft.title.slice(0, 1).toUpperCase() || '✦' });

    // Chips
    const chips = h(
      'div',
      { class: 'chips' },
      h('span', { class: `chip ${draft.visible ? 'live' : 'off'}`, text: draft.visible ? 'On the shelf' : 'Hidden' }),
      !draft.builtIn && h('span', { class: 'chip new', text: 'New title' }),
      !row.live && h('span', { class: 'chip local', text: 'Site default' }),
      seriesOf[draft.id] && h('span', { class: 'chip', text: 'In a series' }),
      h('span', { class: 'chip', text: draft.category }),
    );

    // Title
    const title = h('input', { class: 'card-title', maxlength: '120', 'aria-label': 'Title' });
    title.value = draft.title;
    title.addEventListener('input', () => {
      draft.title = title.value;
      markDirty();
    });

    // Price with nudge buttons
    const priceInput = h('input', { inputmode: 'decimal', maxlength: '6', 'aria-label': 'Etsy price in Canadian dollars', placeholder: '—' });
    priceInput.value = draft.etsyPrice;
    const setPrice = (v: string) => {
      draft.etsyPrice = v;
      priceInput.value = v;
      markDirty();
    };
    priceInput.addEventListener('input', () => {
      draft.etsyPrice = priceInput.value.trim();
      markDirty();
    });
    priceInput.addEventListener('blur', () => {
      const n = Number(priceInput.value);
      if (priceInput.value.trim() && Number.isFinite(n) && n >= 0 && n < 1000) setPrice(n.toFixed(2));
    });
    const nudge = (delta: number, label: string) => {
      const b = h('button', { class: 'nudge', type: 'button', text: delta > 0 ? '+' : '−', 'aria-label': label });
      b.addEventListener('click', () => {
        const n = Math.max(0, Math.min(999.99, (Number(draft.etsyPrice) || 0) + delta));
        setPrice(n.toFixed(2));
      });
      return b;
    };
    const price = h('div', { class: 'price' }, nudge(-0.5, 'Lower price by 50 cents'), h('span', { class: 'price-cur', text: 'CA$' }), priceInput, nudge(0.5, 'Raise price by 50 cents'));

    // Visible toggle
    const visibleInput = h('input', { type: 'checkbox' });
    visibleInput.checked = draft.visible;
    visibleInput.addEventListener('change', () => {
      draft.visible = visibleInput.checked;
      markDirty();
    });
    const toggle = h('label', { class: 'toggle' }, visibleInput, h('span', { class: 'track' }), h('span', { text: 'On the shelf' }));

    // Order
    const orderInput = h('input', { type: 'number', min: '0', max: '999', step: '1', 'aria-label': 'Shelf order' });
    orderInput.value = String(draft.order);
    orderInput.addEventListener('input', () => {
      draft.order = Number(orderInput.value);
      markDirty();
    });
    const order = h('label', { class: 'order' }, h('span', { text: 'Order' }), orderInput);

    // More details (tagline, category, links)
    const field = (label: string, key: 'tagline' | 'coverUrl' | 'etsyUrl' | 'amazonUrl', span2 = true) => {
      const input = h('input', { maxlength: key === 'tagline' ? '280' : '500' });
      input.value = draft[key];
      input.addEventListener('input', () => {
        draft[key] = input.value.trim();
        markDirty();
      });
      return h('label', { class: `field${span2 ? ' span2' : ''}` }, h('span', { text: label }), input);
    };
    const cat = h('select', {});
    CATEGORIES.forEach((c) => cat.append(Object.assign(h('option', { value: c, text: c }), { selected: c === draft.category })));
    cat.addEventListener('change', () => {
      draft.category = cat.value as Category;
      markDirty();
    });
    const more = h(
      'details',
      { class: 'more' },
      h('summary', { text: draft.builtIn ? 'Links and details (the product page keeps its own copy)' : 'Links and details' }),
      h(
        'div',
        { class: 'fields' },
        field('Tagline', 'tagline'),
        h('label', { class: 'field span2' }, h('span', { text: 'Category' }), cat),
        field('Cover image link', 'coverUrl'),
        field('Etsy listing link', 'etsyUrl'),
        field('Amazon link', 'amazonUrl'),
      ),
    );

    // Save
    saveBtn.addEventListener('click', async () => {
      draft.title = draft.title.trim();
      const problems = validateEntry(draft);
      if (problems.length) {
        errors.textContent = problems.join('\n');
        return;
      }
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
      try {
        await save(draft);
        confetti();
        toast(`“${draft.title}” is live${draft.etsyPrice ? ` at ${priceLabel(draft.etsyPrice)}` : ''}.`);
        await load();
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.textContent = row.live ? 'Save changes' : 'Go live';
        toast(friendlyError(err), true);
      }
    });

    // Delete (new titles) or reset to the site's built-in version (built-ins).
    // Two taps, so one stray click can't remove anything.
    let removeBtn: HTMLButtonElement | null = null;
    if (row.live) {
      const label = draft.builtIn ? 'Reset to site version' : 'Delete title';
      removeBtn = h('button', { class: 'danger-btn', type: 'button', text: label });
      let armed = 0;
      removeBtn.addEventListener('click', async () => {
        if (!armed) {
          removeBtn!.classList.add('armed');
          removeBtn!.textContent = 'Tap again to confirm';
          armed = window.setTimeout(() => {
            armed = 0;
            removeBtn!.classList.remove('armed');
            removeBtn!.textContent = label;
          }, 4000);
          return;
        }
        window.clearTimeout(armed);
        removeBtn!.disabled = true;
        try {
          await deleteDoc(doc(db, CATALOG_COLLECTION, draft.id));
          toast(draft.builtIn ? `“${draft.title}” is back to the site's own version.` : `“${draft.title}” was removed from the shelf.`);
          await load();
        } catch (err) {
          removeBtn!.disabled = false;
          toast(friendlyError(err), true);
        }
      });
    }

    // A built-in title has its own page. A title added here has none, so it
    // links to the series page its Etsy bundle belongs to when it is one,
    // and otherwise to its Etsy listing, which is where its Buy button goes.
    const pageHref = productHrefs[draft.id] ?? bundlePages[draft.etsyUrl];
    const pageLink = pageHref
      ? h('a', { class: 'ghost-btn', href: pageHref, target: '_blank', rel: 'noopener', text: 'Open page ↗' })
      : draft.etsyUrl && PATTERNS.etsy.test(draft.etsyUrl)
        ? h('a', { class: 'ghost-btn', href: draft.etsyUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Open on Etsy ↗' })
        : null;
    const stamp = row.updatedAt
      ? h('span', { class: 'stamp', text: `Saved ${row.updatedAt.toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })}` })
      : h('span', { class: 'stamp', text: row.live ? '' : 'Not live-managed yet' });

    // A title the Books page shows inside a series card has no card of its
    // own there to hide, so say so rather than let "Hidden" mislead.
    const seriesNote = seriesOf[draft.id]
      ? h('p', { class: 'stamp', text: `On the Books page this title sits inside the “${seriesOf[draft.id]}” series card, which stays up when it is hidden. Price changes still apply everywhere.` })
      : null;

    if (!draft.visible) root.classList.add('is-hidden');
    root.append(
      h('div', { class: 'card-band' }),
      h('div', { class: 'card-top' }, cover, h('div', { style: 'flex:1;min-width:0' }, chips, title)),
      h(
        'div',
        { class: 'card-body' },
        h('div', { class: 'row' }, price, toggle),
        h('div', { class: 'row' }, order, stamp),
        seriesNote,
        more,
        errors,
        h('div', { class: 'card-actions' }, pageLink, removeBtn, saveBtn),
      ),
    );
    return root;
  }

  // ---------- add a new title ----------

  const dialog = $<HTMLDialogElement>('add-dialog');
  const form = $<HTMLFormElement>('add-form');
  const addErrors = $('add-errors');
  $('add-btn').addEventListener('click', () => {
    form.reset();
    addErrors.textContent = '';
    dialog.showModal();
  });
  $('add-cancel').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const get = (k: string) => String(f.get(k) ?? '').trim();
    const rawPrice = get('etsyPrice');
    const priceNum = Number(rawPrice);
    const titleText = get('title');
    let id = slugify(titleText);
    while (rows.some((r) => r.entry.id === id)) id = `${id.slice(0, 36)}-${Math.floor(Math.random() * 900 + 100)}`;
    const entry: CatalogEntry = {
      id,
      title: titleText,
      tagline: get('tagline'),
      category: get('category') as Category,
      etsyPrice: rawPrice && Number.isFinite(priceNum) ? priceNum.toFixed(2) : rawPrice,
      visible: true,
      order: Math.min(999, Math.max(0, ...rows.map((r) => r.entry.order)) + 10),
      builtIn: false,
      coverUrl: get('coverUrl'),
      etsyUrl: get('etsyUrl'),
      amazonUrl: get('amazonUrl'),
    };
    const problems = validateEntry(entry);
    if (problems.length) {
      addErrors.textContent = problems.join('\n');
      return;
    }
    const btn = $<HTMLButtonElement>('add-save');
    btn.disabled = true;
    try {
      await save(entry);
      dialog.close();
      confetti();
      toast(`“${entry.title}” is on the shelf.`);
      await load();
    } catch (err) {
      addErrors.textContent = friendlyError(err);
    } finally {
      btn.disabled = false;
    }
  });
}
