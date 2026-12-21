// Security tests for firestore.rules, run against the local Firestore
// emulator (no real project is touched):  cd firebase && npm test
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, serverTimestamp, Timestamp,
} from 'firebase/firestore';

const ADMIN = 'admin-uid-123';
const STRANGER = 'stranger-uid-456';

let env;

const google = (email) => ({
  email,
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
});

const admin = () => env.authenticatedContext(ADMIN, google('owner@example.com')).firestore();
const stranger = () => env.authenticatedContext(STRANGER, google('someone@example.com')).firestore();
const anon = () => env.unauthenticatedContext().firestore();

const book = (uid, over = {}) => ({
  title: 'Super Leia to the Rescue!',
  tagline: 'A coloring book.',
  category: 'Coloring & Activity Book',
  etsyPrice: '3.99',
  visible: true,
  order: 1,
  builtIn: true,
  coverUrl: '/leia-coloring-book/cover-thumb.jpg',
  etsyUrl: 'https://www.etsy.com/ca/listing/4569612913/super-leia',
  amazonUrl: 'https://www.amazon.com/dp/B0HJDBPMQ7',
  updatedAt: serverTimestamp(),
  updatedBy: uid,
  ...over,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-logicmanse',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});

after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins', ADMIN), { note: 'added in the console' });
    await setDoc(doc(db, 'catalog', 'leia'), { ...book(ADMIN), updatedAt: Timestamp.now() });
    await setDoc(doc(db, 'stories', 's1'), { title: 'A story' });
  });
});

// ---------- reading ----------

test('anyone can read the catalog and stories', async () => {
  await assertSucceeds(getDocs(collection(anon(), 'catalog')));
  await assertSucceeds(getDoc(doc(anon(), 'stories', 's1')));
});

test('the admin list is never listable, and only your own entry is readable', async () => {
  await assertFails(getDocs(collection(admin(), 'admins')));
  await assertFails(getDoc(doc(anon(), 'admins', ADMIN)));
  await assertFails(getDoc(doc(stranger(), 'admins', ADMIN)));
  await assertSucceeds(getDoc(doc(stranger(), 'admins', STRANGER))); // reads "not there"
  await assertSucceeds(getDoc(doc(admin(), 'admins', ADMIN)));
});

test('nobody can promote themselves to admin', async () => {
  await assertFails(setDoc(doc(stranger(), 'admins', STRANGER), { x: 1 }));
  await assertFails(setDoc(doc(admin(), 'admins', STRANGER), { x: 1 }));
  await assertFails(deleteDoc(doc(admin(), 'admins', ADMIN)));
});

test('unknown collections are closed', async () => {
  await assertFails(getDoc(doc(anon(), 'secrets', 'x')));
  await assertFails(setDoc(doc(admin(), 'secrets', 'x'), { a: 1 }));
});

// ---------- writing: who ----------

test('admin can change a price, hide a title, add one and delete one', async () => {
  await assertSucceeds(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { etsyPrice: '4.49', visible: false })));
  await assertSucceeds(setDoc(doc(admin(), 'catalog', 'new-journal'), book(ADMIN, {
    builtIn: false, category: 'Journal', title: 'Gratitude Journal', coverUrl: 'https://example.com/c.jpg',
  })));
  await assertSucceeds(deleteDoc(doc(admin(), 'catalog', 'new-journal')));
});

test('a signed-in stranger cannot write', async () => {
  await assertFails(setDoc(doc(stranger(), 'catalog', 'leia'), book(STRANGER, { etsyPrice: '0.01' })));
  await assertFails(setDoc(doc(stranger(), 'catalog', 'spam'), book(STRANGER, { builtIn: false })));
  await assertFails(deleteDoc(doc(stranger(), 'catalog', 'leia')));
});

test('signed-out visitors cannot write', async () => {
  await assertFails(setDoc(doc(anon(), 'catalog', 'leia'), book('x')));
  await assertFails(deleteDoc(doc(anon(), 'catalog', 'leia')));
  await assertFails(setDoc(doc(anon(), 'stories', 's2'), { title: 'x' }));
});

test('the admin UID is refused without Google sign-in or a verified e-mail', async () => {
  const password = env.authenticatedContext(ADMIN, {
    email: 'owner@example.com', email_verified: true, firebase: { sign_in_provider: 'password' },
  }).firestore();
  const unverified = env.authenticatedContext(ADMIN, {
    email: 'owner@example.com', email_verified: false, firebase: { sign_in_provider: 'google.com' },
  }).firestore();
  const anonymousAuth = env.authenticatedContext(ADMIN, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
  for (const db of [password, unverified, anonymousAuth]) {
    await assertFails(setDoc(doc(db, 'catalog', 'leia'), book(ADMIN, { etsyPrice: '1.00' })));
    await assertFails(deleteDoc(doc(db, 'catalog', 'leia')));
  }
});

test('even the admin cannot write stories from the browser', async () => {
  await assertFails(setDoc(doc(admin(), 'stories', 's2'), { title: 'x' }));
});

// ---------- writing: what ----------

test('bad prices are refused', async () => {
  for (const etsyPrice of ['3.9', '-1.00', '1000.00', '3,99', 'free', 3.99]) {
    await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { etsyPrice })));
  }
  await assertSucceeds(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { etsyPrice: '' })));
});

test('script and foreign links are refused', async () => {
  const bad = [
    { coverUrl: 'javascript:alert(1)' },
    { coverUrl: 'http://example.com/c.jpg' },
    { coverUrl: 'https://example.com/"onerror="x' },
    { coverUrl: '//evil.example/c.jpg' },
    { etsyUrl: 'https://evil.example/etsy.com/x' },
    { etsyUrl: 'https://www.etsy.com.evil.example/x' },
    { amazonUrl: 'https://www.amazon.co.uk/dp/x' },
    { amazonUrl: 'https://amazon.com.evil.example/dp/x' },
    { coverUrl: 'https://example.com/' + 'a'.repeat(500) },
  ];
  for (const over of bad) {
    await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, over)));
  }
});

test('shape is strict: no extra fields, no missing fields, right types', async () => {
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), { ...book(ADMIN), extra: 'x' }));
  const missing = book(ADMIN);
  delete missing.tagline;
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), missing));
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { title: '' })));
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { title: 'x'.repeat(121) })));
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { visible: 'yes' })));
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { order: 1.5 })));
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { order: 5000 })));
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { category: 'Novel' })));
  await assertFails(setDoc(doc(admin(), 'catalog', 'bad id!'), book(ADMIN, { builtIn: false })));
});

test('writes must be stamped with the server time and your own UID', async () => {
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { updatedAt: Timestamp.fromDate(new Date('2020-01-01')) })));
  await assertFails(setDoc(doc(admin(), 'catalog', 'leia'), book(ADMIN, { updatedBy: STRANGER })));
});

test('a new title cannot pose as a built-in, and builtIn cannot flip', async () => {
  await assertFails(setDoc(doc(admin(), 'catalog', 'fake'), book(ADMIN, { builtIn: true })));
  await assertFails(updateDoc(doc(admin(), 'catalog', 'leia'), { builtIn: false, updatedAt: serverTimestamp(), updatedBy: ADMIN }));
});

// ---------- business dashboard snapshots ----------

const snapshot = (uid, over = {}) => ({
  json: '{"kind":"website","totals":[]}',
  updatedAt: serverTimestamp(),
  updatedBy: uid,
  ...over,
});

test('only the admin can read the dashboard numbers', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'dashboard', 'website'), { json: '{}', updatedAt: Timestamp.now(), updatedBy: ADMIN });
  });
  await assertSucceeds(getDoc(doc(admin(), 'dashboard', 'website')));
  await assertSucceeds(getDoc(doc(admin(), 'dashboard', 'social')));
  await assertFails(getDoc(doc(stranger(), 'dashboard', 'website')));
  await assertFails(getDoc(doc(anon(), 'dashboard', 'website')));
  await assertFails(getDocs(collection(stranger(), 'dashboard')));
  await assertFails(getDocs(collection(anon(), 'dashboard')));
  const unverified = env.authenticatedContext(ADMIN, { ...google('owner@example.com'), email_verified: false }).firestore();
  await assertFails(getDoc(doc(unverified, 'dashboard', 'website')));
});

test('only the admin can load dashboard numbers, in the right shape', async () => {
  await assertSucceeds(setDoc(doc(admin(), 'dashboard', 'social'), snapshot(ADMIN)));
  await assertFails(setDoc(doc(stranger(), 'dashboard', 'social'), snapshot(STRANGER)));
  await assertFails(setDoc(doc(anon(), 'dashboard', 'social'), snapshot(STRANGER)));
  await assertFails(setDoc(doc(admin(), 'dashboard', 'payroll'), snapshot(ADMIN)));
  await assertFails(setDoc(doc(admin(), 'dashboard', 'social'), { ...snapshot(ADMIN), extra: 1 }));
  await assertFails(setDoc(doc(admin(), 'dashboard', 'social'), snapshot(ADMIN, { json: 42 })));
  await assertFails(setDoc(doc(admin(), 'dashboard', 'social'), snapshot(ADMIN, { json: 'x'.repeat(400001) })));
  await assertFails(setDoc(doc(admin(), 'dashboard', 'social'), snapshot(ADMIN, { updatedBy: STRANGER })));
  await assertFails(setDoc(doc(admin(), 'dashboard', 'social'), snapshot(ADMIN, { updatedAt: Timestamp.fromDate(new Date('2020-01-01')) })));
  await assertFails(deleteDoc(doc(stranger(), 'dashboard', 'social')));
  await assertSucceeds(deleteDoc(doc(admin(), 'dashboard', 'social')));
});
