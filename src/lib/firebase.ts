// Firebase Web SDK client — fetches the published Story Time list live
// from Firestore in the browser, so a story added or edited straight in
// the Firebase Console (project: logicmanse-site) shows up on the site
// immediately, with no rebuild or redeploy.
//
// This is the public, client-safe Firebase "web config": it identifies
// the project, it is not a secret. What actually protects the data is
// the Firestore security rules (the `stories` collection is publicly
// readable, but not publicly writable) — see Firebase Console >
// Firestore Database > Rules for this project.
import { initializeApp, getApps, getApp } from 'firebase/app';
// The "lite" Firestore client: plain one-off reads over HTTPS, no live
// listeners or offline cache — a fraction of the full SDK's size, which is
// all a read-only list of stories needs.
import { getFirestore, collection, getDocs, query, orderBy } from 'firebase/firestore/lite';
import type { Story } from '../data/stories';

const firebaseConfig = {
  apiKey: 'AIzaSyCtIqkX5tbRJrPhwTvZcfXK3XpvCFyecO4',
  authDomain: 'logicmanse-site.firebaseapp.com',
  projectId: 'logicmanse-site',
  storageBucket: 'logicmanse-site.firebasestorage.app',
  messagingSenderId: '850276089850',
  appId: '1:850276089850:web:fb32d2b26f773c77e1ee43',
};

export function getFirebaseApp() {
  return getApps().length ? getApp() : initializeApp(firebaseConfig);
}

/** Every story document in Firestore's `stories` collection, newest
    first (each document's `order` field is an int64 where 1 = newest,
    so sorting ascending by `order` already gives newest-first).

    Throws on any Firestore/network failure — callers should catch this
    and keep showing whatever was already rendered (the static list from
    src/data/stories.ts), rather than blanking the page. */
export async function fetchStoriesNewestFirst(): Promise<Story[]> {
  const db = getFirestore(getFirebaseApp());
  const storiesQuery = query(collection(db, 'stories'), orderBy('order', 'asc'));
  const snapshot = await getDocs(storiesQuery);
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      slug: data.slug,
      title: data.title,
      subtitle: data.subtitle,
      lesson: data.lesson,
      ageRange: data.ageRange,
      description: data.description,
      cast: Array.isArray(data.cast) ? data.cast : [],
      youtubeId: data.youtubeId,
    } satisfies Story;
  });
}
