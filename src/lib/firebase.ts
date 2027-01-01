// Firebase Web SDK app for the admin studio and dashboard.
// The public Story Time list no longer reads Firestore: /stories/ and the
// homepage teaser come only from src/data/stories.ts.
//
// This is the public, client-safe Firebase "web config": it identifies
// the project, it is not a secret. What actually protects the data is
// the Firestore security rules — see Firebase Console > Firestore
// Database > Rules for this project.
import { initializeApp, getApps, getApp } from 'firebase/app';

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
