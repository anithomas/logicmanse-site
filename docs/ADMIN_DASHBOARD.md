# Business dashboard in the Publisher's Studio

The business dashboard lives in the Publisher's Studio at
`https://admin.logicmanse.ca`, on the **Dashboard** tab (direct link:
`https://admin.logicmanse.ca/#dashboard`). It sits behind Cloudflare Access
and the studio's Google sign-in and admin check, so only the publisher can
open it (`docs/ADMIN_SUBDOMAIN.md`). It replaces the standalone Claude
artifact "LogicManse business dashboard" and the old `/admin/dashboard` page,
which now only forwards to the studio.

Website, Etsy orders and revenue, and free downloads can come live from
their sources (see "Live numbers" below); the rest comes from snapshot files.

It shows the same parts as the Claude dashboard: headline numbers, the
attention-to-sales funnel, social media (share by network, impressions per
day, followers, best posts, with a 28 / 90 day switch and a click-to-focus
network filter), website traffic, Etsy shop visits and listing views, and free
downloads.

## Executive summary

The first card on the page says how things are, gives one conclusion and up to
three recommendations. It is rewritten every time the page opens, refreshes or
the 7 / 28 / 90 day period changes. It is worked out by fixed rules in
`src/lib/dashboard/summary.ts` (no AI service, no cost): the conclusion names
the first weak step on the way from visits, to book pages, to Buy presses, to
orders. The limits it uses are named constants at the top of that file. What
the page can't see (Amazon sales not typed in, old Etsy visits, a network that
was not read) is listed under the card and never treated as 0.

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

## Live numbers

`cloudflare-worker/admin/` is the Cloudflare Worker that serves
`admin.logicmanse.ca`; its `/api/dashboard/*` answers the live numbers. When the Dashboard tab opens (or on
**Get fresh numbers**), the page asks it for live numbers and lays them over
the last loaded file. A part the Worker can't give keeps showing the file.

| Part | Live from | What stays from the file |
|---|---|---|
| Website | Cloudflare Web Analytics, last 30 days | nothing |
| Free downloads | Cloudflare request analytics, last 14 days (`FREEBIE_DAYS`); only full answers (status 200) count, not partial 206 or cached 304 requests | nothing |
| Etsy | Etsy API: orders, items, revenue (items after discounts and refunds, no tax or shipping, before Etsy fees), orders per day and per listing, last 30 days; cancelled and fully refunded left out | shop visits, favourites, daily visits, listing views (Etsy has no API for them) |
| Social | YouTube, Facebook, Instagram and TikTok from their own APIs; Pinterest from its API after "Connect Pinterest" (connected 2026-12-28; its analytics lag a day or two). YouTube views per day come from the channel total kept each day (KV `social:youtube-views`) | networks not connected, and days before the live counts began |
| Buy-button clicks | Cloudflare request analytics, last 30 days: the site posts to `/c/<store>/<book>/` when a Buy button is pressed (BaseLayout), the Worker counts those POSTs (`buyClicks`), ignoring crawlers and paths that don't match | nothing (shown in the Website source) |
| KDP royalties | not live: Amazon has no API; typed in with "Add my numbers" | shown only once typed in |

**Who can call it.** Every call carries the studio admin's Firebase sign-in.
The Worker checks the token's signature against Google's keys, the project,
the expiry and a verified Google sign-in, then asks Firestore for
`admins/{uid}` with that same token, which only the admin list allows. Calls
from another website are refused. Answers are `no-store`, so no browser keeps
them. The tests in `cloudflare-worker/admin/test/` prove these
refusals (`cd cloudflare-worker/admin && npm install && npm test`).

**Keys.** They live only in the Worker's secrets, which you set yourself with
`npx wrangler secret put`. They are never in the page, this repository or a
chat. The Cloudflare token is read-only. Etsy's sign-in asks only for
read access to orders and the shop.

**Freshness.** Each source's answer is kept for 15 minutes (`CACHE_SECONDS`)
in the Worker's KV store, so reloading the page doesn't call every source
again. **Get fresh numbers** skips that.

### Setting up the live numbers (on your own computer)

From `cloudflare-worker/admin/`:

1. `npm install`, then `npx wrangler login` (opens Cloudflare in your browser).
2. `npx wrangler kv namespace create DASH_KV` and put the id it prints into
   `wrangler.toml` under `[[kv_namespaces]]`.
3. In `wrangler.toml`, fill in `CF_ZONE_ID` (logicmanse.ca → Overview, right
   sidebar) and `CF_WEB_ANALYTICS_SITE_TAG` (Analytics & Logs → Web Analytics
   → the site → Manage site). Check `account_id` / `CF_ACCOUNT_ID`.
4. **Cloudflare token:** My Profile → API Tokens → Create Token → Custom
   token, with *Account › Account Analytics › Read* and *Zone › Analytics ›
   Read* for logicmanse.ca only. Then `npx wrangler secret put
   CF_ANALYTICS_API_TOKEN` and paste it into that prompt.
5. **Etsy:** at etsy.com/developers/your-apps, create an app with the callback
   URL `https://admin.logicmanse.ca/oauth/etsy/callback`. Save its keystring as
   the Worker secret `ETSY_API_KEY` and its shared secret as
   `ETSY_SHARED_SECRET` (Cloudflare dashboard → logicmanse-admin → Settings →
   Variables and Secrets). Then press **Connect Etsy** in the Dashboard tab and
   Allow on Etsy's page; the shop is found by itself. (The older
   `tools/dashboard/etsy_authorize.py` route still works.)
6. Deploy as in `docs/ADMIN_SUBDOMAIN.md`. Then open the Dashboard tab: the
   line under the buttons says which parts are live.

If Etsy isn't used for 90 days its sign-in lapses; the tab then says so, and
pressing Connect Etsy again fixes it. A source that fails shows a message naming it and
the dashboard keeps the file's numbers for that part.

## One-time setup

Publish the updated `firebase/firestore.rules` (Firebase Console, project
`logicmanse-site`, *Firestore Database* → *Rules*, paste the whole file,
*Publish*; or `cd firebase && npm run deploy:rules`). Until then the
Dashboard tab says it could not read the numbers, and nothing is exposed,
because the old rules close every unknown collection.

## History, typed-in numbers, and the per-book view

- **History.** Every live read saves its days in KV (`history:website`, `history:etsy`, `history:freebies`; 800 days kept), and the daily cron (11:30 UTC) reads every source once, so the record grows by itself. Website visits and page views and Etsy orders and revenue are kept per day; Buy clicks and downloads, which only exist as rolling totals, are kept once a day. `GET /api/dashboard/history`. The Trends charts and the 30-day and 7-day comparisons read it; a comparison only shows once both periods are covered.
- **Add my numbers.** Amazon has no API, so KDP royalties and units (per book, per month), ad spend and the ad report's sales, other costs (Etsy fees, printing), email list size (from Hostinger Reach), review counts and ratings, and targets are typed in through the dialog. They are checked by `src/lib/dashboard/manual.ts` in the page and again in the Worker, and stored in KV (`manual:v1`) through `GET/POST /api/dashboard/manual`, so they do not depend on the Firestore rules. POST only from the studio's own origin and only for the admin.
- **Each book** joins page visits, Buy clicks, Etsy orders (by Etsy listing number), the newest KDP month and the latest reviews. **Money in and out** works out, per month and per currency, Etsy revenue + KDP royalties - ad spend - other costs. Currencies are never added together.
- **Download tables (CSV)** exports the per-book table, the day-by-day record and the typed-in numbers.
- **Alerts** under the buttons: stale Etsy visits, no orders in 14 days, Pinterest not connected, KDP or email numbers missing or old.

## Rules that keep the numbers honest

- **Never 0 for "not known".** A Facebook or Instagram post whose numbers can't be read shows its last known ones (KV `social:last-good`); a post never read is left out. Either way the line under the buttons says so.
- **Few outside requests.** A Worker may make only a limited number per visit (50 on the free plan). Posts are read 25 at a time with their numbers in the same request, never once per post. A test fails if 90 posts on each network need 25 requests or more.
- **Only real files are downloads:** pdf, xlsx, zip and epub. Cloudflare's error-page parts are not.
- **Etsy shop visits** have no API. The line shows the day they were last read, with a warning after 8 days.
