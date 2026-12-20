# Admin Business Dashboard — architecture & setup checklist

An admin-only page at `logicmanse.ca/admin/dashboard` showing Etsy, website,
and social KPIs, with a button that pulls fresh numbers on click. This
replaces checking the standalone Claude artifact dashboard and the five
separate provider dashboards by hand.

Two pieces, both already scaffolded in this repo (branch
`feature/admin-dashboard`):

1. **The page** — `src/pages/admin/dashboard.astro`. Static Astro, built
   and deployed by the existing GitHub Pages pipeline, same as every other
   page on the site. No changes needed to `.github/workflows/deploy.yml`.
2. **The Worker** — `cloudflare-worker/dashboard-stats/`. A small Cloudflare
   Worker, deployed *separately* from the site (via `wrangler`, not GitHub
   Actions), that answers `GET /api/dashboard-stats` with live numbers.
   Cloudflare routes that one path to the Worker and everything else to
   GitHub Pages, same domain either way.

## Why it's split this way

GitHub Pages only serves static files — it can't hold API keys or make
server-side calls. The Worker runs on Cloudflare's edge instead (which is
already your DNS provider), so it can hold secrets safely and make the live
API calls the static page can't.

## The one real limitation: Etsy shop visits

**Etsy's public API has no endpoint for shop-level "visits"** (the number
on Shop Manager → Stats). It only exposes:
- Orders/revenue (the Receipts endpoint) — **this is live** in the Worker.
- Per-listing views (a separate, listing-level number) — not wired up yet,
  could be added later.

Shop visits — the number the Monday dashboard chat used to get by reading
your Etsy stats page directly in Chrome — **stays a manual figure** on the
dashboard. There's no way around this short of reviving that browser-read
job on a schedule, which is a separate, lower-reliability thing (Etsy can
change its page layout and quietly break it). Recommend leaving it manual.

**KDP royalties** stay manual too, same as before — Amazon has no public
API for this at all.

---

## What you need to do (I can't do these myself — they're account-level
security/auth actions, same guardrail that stops me from touching your
Cloudflare or bank accounts)

### Step 1 — Cloudflare Access: gate `/admin/*` to your email only

1. Cloudflare dashboard → **Zero Trust** → **Access** → **Applications** →
   **Add an application** → **Self-hosted**.
2. Application domain: `www.logicmanse.ca`, path: `/admin*`.
3. Add a second path to the same application (or a second application):
   `/api/dashboard-stats*` — both need to be covered, or the live-stats
   endpoint is reachable by anyone who finds the URL, bypassing the login.
4. Policy: **Allow**, rule type **Emails**, value your own email address.
   (One-time PIN login — no password to manage or lose.)
5. Save. Note down, from the application's **Overview** tab:
   - The **team domain** (e.g. `logicmanse.cloudflareaccess.com` →
     `logicmanse`)
   - The **Audience (AUD) tag**
   Put both into `cloudflare-worker/dashboard-stats/wrangler.toml` under
   `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` (these aren't secret, just IDs).

Zero Trust's free plan covers up to 50 users — plenty for one admin.

### Step 2 — Cloudflare API token (for live website traffic)

1. Cloudflare dashboard → your profile icon → **My Profile** → **API
   Tokens** → **Create Token** → **Custom token**.
2. Permissions: **Account → Web Analytics → Read** (or **Zone → Analytics →
   Read**, depending which shows up for your plan).
3. Copy the token once it's shown (Cloudflare never shows it again).
4. Also grab the **Web Analytics site tag**: dashboard → **Analytics &
   Logs** → **Web Analytics** → your site → Settings. Put that (not secret)
   into `CF_WEB_ANALYTICS_SITE_TAG` in `wrangler.toml`.
5. Set the token as a secret (see Step 5 below) — never paste the token
   itself into `wrangler.toml`, a commit, or this chat.

### Step 3 — Metricool API token

1. Metricool → **Settings** → **API**. Copy your user token.
2. Also note your Metricool **userId** (visible in the browser URL when a
   brand is open, alongside the brandId you already have — `7582300`).
   Put userId into `METRICOOL_USER_ID` in `wrangler.toml` (not secret).
3. Token itself goes in as a secret in Step 5.

### Step 4 — Etsy Developer app + one-time authorization

Etsy requires OAuth — you have to click "Allow" once, which only you can
do (same reason I never click OAuth consent screens for you).

1. [etsy.com/developers](https://www.etsy.com/developers) → create an app.
   Note the **keystring** (API key) and **shared secret**.
2. Etsy's OAuth needs PKCE. Easiest path: use Etsy's own
   [Postman collection](https://developer.etsy.com/documentation/tutorials/authentication)
   or the `dev.to`/`apidog` walkthroughs linked from their docs — both
   describe the exact "open this URL, copy the code, exchange it" flow.
   I can walk you through each request if useful, but you run it (so the
   consent screen is actually you clicking Allow, not me).
3. That exchange gives you a **refresh token** — this is the one that
   goes into the Worker as a secret and gets used to mint fresh access
   tokens automatically from then on. You only do the manual OAuth dance
   once.
4. Also find your shop's numeric **shop_id** (same docs show a `findShops`
   call) and put it in `ETSY_SHOP_ID` in `wrangler.toml` (not secret).

### Step 5 — Set the secrets and deploy the Worker

From `cloudflare-worker/dashboard-stats/` on your own machine (needs
Node.js + `npm install -g wrangler` once):

```bash
cd cloudflare-worker/dashboard-stats
npm install
wrangler login

wrangler secret put METRICOOL_USER_TOKEN
wrangler secret put CF_ANALYTICS_API_TOKEN
wrangler secret put ETSY_API_KEY
wrangler secret put ETSY_CLIENT_SECRET
wrangler secret put ETSY_REFRESH_TOKEN

wrangler deploy
```

Each `secret put` prompts you to paste the value directly into the
terminal — it's encrypted and stored by Cloudflare, never written to a
file in this repo and never sent to me.

### Step 6 — Verify

1. Visit `https://www.logicmanse.ca/admin/dashboard` — Cloudflare Access
   should prompt for your email + a one-time code before the page loads.
2. Click **Refresh live stats**. If a section shows an `error` instead of
   a number, that section's API call needs adjusting — the error text
   says which one and what HTTP status came back. Two spots flagged in
   the code as "best effort, verify against the real API docs" if that
   happens:
   - Metricool's exact `brandSummary` response shape
     (`src/index.ts` → `getMetricoolSummary`)
   - Cloudflare's Web Analytics GraphQL query
     (`src/index.ts` → `getWebsiteTraffic`)
   Send me the error text and I'll fix the query against the real
   response.

---

## What's NOT done yet (deliberately out of scope for this first pass)

- **Etsy per-listing views** — API supports it, not wired up.
- **KDP royalties** — no API exists; stays a manual note on the page
  (saved per-browser via `localStorage`, not synced across devices).
- **Monday auto-refresh** — this page is refresh-on-click only for now.
  The existing weekly chat-based refresh of the standalone Claude artifact
  dashboard can keep running in parallel, or be retired once this page is
  trusted — your call once it's live.
- **Full JWT-signature caching** — the Worker re-fetches Cloudflare
  Access's public keys on every request rather than caching them. Fine at
  this traffic level; revisit only if this endpoint ever gets hit a lot.
