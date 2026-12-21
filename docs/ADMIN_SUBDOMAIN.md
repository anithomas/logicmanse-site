# admin.logicmanse.ca: the studio behind Cloudflare Access

The Publisher's Studio and its Dashboard tab live at
**https://admin.logicmanse.ca**. `www.logicmanse.ca/admin/` and
`/admin/dashboard/` only forward there, and the public site's build holds no
studio code at all.

## How it's locked

| Layer | What it does |
|---|---|
| **Cloudflare Access** | Stands in front of the whole subdomain. Only the Google accounts on its allow list get past Cloudflare's own Google sign-in page. Everyone else never reaches the page. |
| **The Worker** (`cloudflare-worker/admin/`) | Checks Access's signed header on every request, page included, and serves nothing while Access isn't set up (it fails closed). No `*.workers.dev` or preview address exists. |
| **Studio sign-in** | The studio's own Google sign-in through Firebase, then the `admins` list in Firestore, as before (`docs/ADMIN_SETUP.md`). |
| **Firestore rules** | Decide every read of the numbers and every change to the shelf, whatever happens above. |
| **Live numbers** | `/api/dashboard/*` also checks the studio admin's Firebase sign-in, and keeps its keys as Worker secrets. |

So you sign in with Google twice: once at Cloudflare's door, once in the
studio.

## Setup, in this order (all in your own accounts)

Do steps 1 to 4 **before** the first deploy. The Worker refuses everything until
step 3's two values are in `wrangler.toml`, so the subdomain is never open,
even for a moment.

**Done Dec 21:** Zero Trust team `broad-bonus-16db` (set up Dec 20), the
Access application `LogicManse Admin` for all of admin.logicmanse.ca (24-hour
sign-in, the "Allow emails" policy), the KV store `logicmanse-admin-DASH_KV`,
and the old tunnel DNS record for admin.logicmanse.ca removed. Their IDs are
in `wrangler.toml`. Left for you: step 2 (Google), then switch the app's login
methods to Google only (step 3), step 4, step 5's two keys.

### 1. Zero Trust team

Cloudflare dashboard → **Zero Trust**. The first time, choose a team name (for
example `logicmanse`, which makes `logicmanse.cloudflareaccess.com`) and the
**Free** plan (up to 50 users). Cloudflare may ask for a payment method for the
Free plan; that step is yours.

### 2. Google as the sign-in method

1. Google Cloud Console (the `logicmanse-site` project is fine) → **APIs &
   Services** → **OAuth consent screen**: User type *External*, app name
   "LogicManse Admin", your e-mail as support and developer contact. Add your
   own Google address under *Test users*.
2. **Credentials** → **Create credentials** → **OAuth client ID** → *Web
   application*.
   - Authorized JavaScript origins: `https://<team>.cloudflareaccess.com`
   - Authorized redirect URIs: `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`
3. Copy the **Client ID** and **Client secret** straight into Zero Trust →
   **Integrations** → **Identity providers** → **Add new identity provider** →
   **Google**. Save, then press **Test** next to it.

### 3. The Access application

Zero Trust → **Access** → **Applications** → **Add an application** →
**Self-hosted**.

- Name: `LogicManse Admin`. Session duration: 24 hours.
- Public hostname: subdomain `admin`, domain `logicmanse.ca`, path empty (the
  whole subdomain).
- Login methods: **Google only**; switch on **Instant Auth**.
- Policy: name `Publisher only`, action **Allow**, rule **Include → Emails** →
  your Google address (and any other account you want to let in).
- Save. From the application's **Overview**, copy the **Application Audience
  (AUD) Tag** into `ACCESS_AUD`, and your team name into `ACCESS_TEAM_DOMAIN`,
  in `cloudflare-worker/admin/wrangler.toml`. Neither is secret.

### 4. Firebase knows the new address

Firebase Console → project `logicmanse-site` → **Authentication** →
**Settings** → **Authorized domains** → add `admin.logicmanse.ca`. If you
restricted the browser API key (Google Cloud → Credentials), add
`https://admin.logicmanse.ca/*` to it too.

### 5. Cloudflare keys

Create each at Cloudflare → profile icon → **My Profile** → **API Tokens** →
**Create Token**. Copy each one only into the place named here.

| Key | How to create it | Where it goes |
|---|---|---|
| **Dashboard stats (read-only)** | *Custom token*: Account › Account Analytics › Read; Zone › Analytics › Read, zone `logicmanse.ca` only | `cd cloudflare-worker/admin && npx wrangler secret put CF_ANALYTICS_API_TOKEN` |
| **Deploy** | Template *Edit Cloudflare Workers*; account: yours; zone: `logicmanse.ca`; add Zone › DNS › Edit for `logicmanse.ca` (the custom domain needs it) | GitHub → this repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret** `CLOUDFLARE_API_TOKEN` |

Also fill `CF_ZONE_ID` and `CF_WEB_ANALYTICS_SITE_TAG` in `wrangler.toml`, and
create the KV store once (`npx wrangler kv namespace create DASH_KV`, then put
its id in `wrangler.toml`). Etsy's part is in `docs/ADMIN_DASHBOARD.md`.

### 6. Deploy

Merging to `main` runs `.github/workflows/deploy-admin.yml`, which builds the
studio, runs the Worker's tests and deploys it. Cloudflare creates the
`admin.logicmanse.ca` address on the first deploy. To deploy from your own
computer instead: `cd cloudflare-worker/admin && npm install && npx wrangler
login && npm run deploy`.

### 7. Check

Open https://admin.logicmanse.ca in a private window. Cloudflare's Google page
should appear first; after it, the studio's own sign-in. Try once with a
Google account that is not on the list: Cloudflare should refuse it.
