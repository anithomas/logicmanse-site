# Publisher's Studio — setup and security

> The studio now lives at **https://admin.logicmanse.ca**, behind Cloudflare
> Access as well (`docs/ADMIN_SUBDOMAIN.md`). Wherever this guide says
> www.logicmanse.ca/admin/, use that address; add `admin.logicmanse.ca` to
> Firebase's authorized domains.

The studio at **www.logicmanse.ca/admin/** lets the admin change Etsy prices,
hide or show titles on the Books page, rename them there, and add brand-new
titles, live, with no rebuild. It signs in with Google only. There are no
passwords.

## How it is locked

| Layer | What it does |
|---|---|
| **Firestore rules** (`firebase/firestore.rules`) | The real lock. Every write is checked on Google's servers. Only a Google-signed-in, e-mail-verified user whose UID has a document in `admins/` can write `catalog/`. Every field is checked (price format, https links on etsy.com / amazon.com / amazon.ca only, length limits, no extra fields), and each save is stamped with the server time and the admin's UID. |
| **`admins` collection** | Can only be edited in the Firebase Console. No browser can list it or write it, so nobody can make themselves admin. No e-mail address is stored in the public repo. |
| **The page** | Not linked anywhere, noindex, left out of the sitemap. Shows only a sign-in button until the admin check passes; anyone else is signed straight back out. Sign-in lasts for the browser tab only, and ends after 20 idle minutes. Strict Content-Security-Policy, no referrer, refuses to run inside a frame. |
| **"✦ Studio" shortcut** | A small button on the public site, shown only in a browser where the admin has opened the studio. It is a shortcut, not a lock. Signing out removes it. |

The tests in `firebase/test/rules.test.js` prove the rules: strangers,
signed-out visitors, password or anonymous sign-ins and unverified e-mails are
all refused, and bad prices or `javascript:` links are rejected even for the
admin. Run them with `cd firebase && npm install && npm test` (needs Java 21).

## One-time setup (Ani, in the Firebase Console, project `logicmanse-site`)

Do these in order. None of it needs a password typed anywhere except Google's
own sign-in.

1. **Switch on Google sign-in.** Firebase Console → *Authentication* →
   *Sign-in method* → *Google* → Enable → pick the project support e-mail →
   Save. Leave every other provider (Email/Password, Anonymous, phone) off.
2. **Allow the site's address.** *Authentication* → *Settings* →
   *Authorized domains* → add `www.logicmanse.ca` and `logicmanse.ca`
   (`localhost` is there already, for testing).
3. **Publish the rules.** *Firestore Database* → *Rules*. First copy the rules
   that are there now into a note, and check they cover only `stories`
   (publishing replaces them in full; if they mention another collection, tell
   Claude before publishing). Then paste the whole of `firebase/firestore.rules`
   and press *Publish*.
   (Command-line alternative: `cd firebase && npm install && npx firebase login && npm run deploy:rules`.)
4. **Sign in once** at www.logicmanse.ca/admin/ with your Google account (after
   this change is merged and the site has redeployed). The studio will say it is
   private and sign you out. That is expected: you are not on the list yet.
5. **Put yourself on the list.** *Authentication* → *Users* → copy the
   *User UID* of your Google account. Then *Firestore Database* → *Data* →
   *Start collection* → Collection ID `admins` → Document ID = the UID you
   copied → add one field `role` (string) `publisher` → Save.
6. **Open the studio** again at /admin/ and sign in. You're in.

### Recommended extra hardening (optional)

- **Stop strangers creating accounts at all.** After step 4, in
  *Authentication* → *Settings* → *User actions*, untick *Enable create
  (sign-up)* if your console shows it. Your account keeps working; nobody new
  can get a Firebase account, even a useless one. (Switch it back on only if
  you ever need to add a second admin.)
- **Restrict the browser API key.** Google Cloud Console → *APIs & Services*
  → *Credentials* → the "Browser key" for `logicmanse-site` → *Application
  restrictions* → *Websites* → add `https://www.logicmanse.ca/*`,
  `https://logicmanse.ca/*`, `https://logicmanse-site.firebaseapp.com/*` and
  `http://localhost:4321/*`. The key is public by design; this just stops other
  sites borrowing it.
- **To remove an admin:** delete their document from `admins`. Their access
  ends on their next request.

## What a change in the studio affects

- **Price** (Etsy, CA$): every buy button, edition list and phone buy bar on
  the product pages and on the Family Table Favorites printed-URL page. The
  gift finder still reads `src/data/site.ts`.
- **On the shelf / hidden:** removes the title's card from the Books page.
  Its own product page and printed-QR page stay up, so printed codes never
  break. Titles that the Books page shows inside a series card (the Leia
  books, the Heart Health books) stay inside that card; the studio says so.
- **Title:** the card heading on the Books page.
- **New titles:** appear on the Books page under "New on the shelf", with
  their Etsy/Amazon buttons, until they get a full product page in code.
- **Reset to site version:** deletes the live entry, so the title goes back to
  what `src/data/books.ts` and `src/data/site.ts` say.

`src/data/site.ts` stays the fallback: if Firestore can't be reached, or a
title has no live entry, visitors see the built-in price. When a price change
is permanent, updating `etsyPrice` there too keeps the two in step.

## Testing locally with the emulators

```bash
cd firebase && npm install
npx firebase emulators:start --only firestore,auth --project logicmanse-site
# in another terminal, from the repo root:
PUBLIC_FIREBASE_EMULATORS=1 npm run dev
```

Open http://localhost:4321/admin/. The emulator's Google sign-in window lets
you make a test account. To make it admin, add `admins/<its UID>` in the
emulator (for example with a `PATCH` to
`http://127.0.0.1:8080/v1/projects/logicmanse-site/databases/(default)/documents/admins/<UID>`
and the header `Authorization: Bearer owner`). The emulator hook exists only
in `npm run dev`; it is stripped from the production build.
