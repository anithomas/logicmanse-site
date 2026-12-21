# Business dashboard in the Publisher's Studio

The business dashboard lives in the Publisher's Studio at
`www.logicmanse.ca/admin/`, on the **Dashboard** tab (direct link:
`/admin/#dashboard`). It sits behind the studio's Google sign-in and admin
check, so only the publisher can open it. It replaces the standalone Claude
artifact "LogicManse business dashboard" and the old `/admin/dashboard` page,
which now only forwards to the studio.

It shows the same parts as the Claude dashboard: headline numbers, the
attention-to-sales funnel, social media (share by network, impressions per
day, followers, best posts, with a 28 / 90 day switch and a click-to-focus
network filter), website traffic, Etsy shop visits and listing views, and free
downloads.

## Where the numbers live

**Not in this repository.** The repository is public, so no business number is
ever committed or baked into the built site. The numbers are four snapshot
documents in Firestore's `dashboard` collection (`website`, `etsy`, `freebies`,
`social`). The rules in `firebase/firestore.rules` let only the admin read or
write them, check their shape and size, and stamp each save with the server
time and the admin's UID. `firebase/test/rules.test.js` proves that strangers
and signed-out visitors can neither read nor write them.

Signing out (or the 20-minute idle sign-out) clears the numbers from the page.

## Loading new numbers

On the Dashboard tab, press **Load new numbers** and pick one or more snapshot
files. Each file is checked in the browser, cleaned, and saved to Firestore;
the page redraws at once. A file is recognised by its `"kind"` field, or by its
lists:

| Snapshot | File | Lists it holds |
|---|---|---|
| Website (Cloudflare Web Analytics, 30 days) | `website.json` | `totals`, `referrers`, `pages`, `countries` |
| Etsy (Shop Manager stats, 30 days) | `etsy.json` | `totals`, `daily`, `listings` |
| Free downloads (Cloudflare, 14 days) | `freebies.json` | `items`, `totals` |
| Social media (Metricool, ideally 90 days) | `social.json` | `daily`, `posts`, `youtube` |

The website, Etsy and downloads files are the same shape as the weekly files
the Claude dashboard used. `social.json` is built from three Metricool answers
with `tools/dashboard/build_social_snapshot.py` (standard library only; its
header lists the exact metrics). The social period ends on the newest day in the
snapshot, so an older snapshot never shows empty days.

Keep snapshot files out of this repository (`.gitignore` already blocks
`social.json`, `*.snapshot.json` and `dashboard-snapshots/`).

## What it can't do that the Claude dashboard could

- **Live social numbers.** In Claude, the social charts called Metricool each
  time the page opened. A web page can't do that without putting the Metricool
  token in the browser, so here social numbers are as fresh as the last
  `social.json` loaded. The Cloudflare Worker scaffold in
  `cloudflare-worker/dashboard-stats/` is the way to make them live later: it
  would hold the token server-side and would need its own admin check before it
  answers.
- **Etsy shop visits and KDP royalties** were never live anywhere: Etsy has no
  API for shop visits, and Amazon has none for royalties.

## One-time setup

Publish the updated `firebase/firestore.rules` (Firebase Console, project
`logicmanse-site`, *Firestore Database* → *Rules*, paste the whole file,
*Publish*; or `cd firebase && npm run deploy:rules`). Until then the
Dashboard tab says it could not read the numbers, and nothing is exposed,
because the old rules close every unknown collection.
