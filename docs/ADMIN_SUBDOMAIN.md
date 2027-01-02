# admin.logicmanse.ca: the studio behind Cloudflare Access

The Publisher's Studio and its Dashboard tab live at
**https://admin.logicmanse.ca**. The public site has no `/admin/` page and
holds no studio code at all.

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

## Live social numbers

Each network is connected on its own; the dashboard keeps the weekly social
file's numbers for any network that isn't connected yet. Keys go only into
the Worker's secrets (Cloudflare → Workers & Pages → `logicmanse-admin` →
Settings → Variables and Secrets → Add → type *Secret*).

### YouTube (subscribers, recent videos' views, likes and comments)

1. Google Cloud Console (the `logicmanse-site` project) → **APIs & Services**
   → **Library** → **YouTube Data API v3** → **Enable**.
2. **Credentials** → **Create credentials** → **API key**. Edit the key:
   *API restrictions* → **Restrict key** → only **YouTube Data API v3**. Save.
3. Add it to the Worker as the secret **`YOUTUBE_API_KEY`**.

The channel is read by its handle, `YOUTUBE_HANDLE` in `wrangler.toml`. The
daily views chart still comes from the file (that needs YouTube Analytics).

### Pinterest (followers, daily outbound clicks, recent pins' impressions)

1. https://developers.pinterest.com/apps/ → **Connect app** (needs your
   Pinterest business account). Redirect URI:
   `https://admin.logicmanse.ca/oauth/pinterest/callback`.
2. Ask for **Trial access** if Pinterest offers it; reading your own account
   works with it.
3. Put the **App ID** in `PINTEREST_APP_ID` in `wrangler.toml` (not secret),
   and add the **App secret key** to the Worker as the secret
   **`PINTEREST_APP_SECRET`**.
4. In the studio's Dashboard tab press **Connect Pinterest** and allow it on
   Pinterest's own page. The sign-in is kept in the Worker's KV store and
   renews itself; press the button again if Pinterest ever asks.

The Worker also reads the connected networks once a day (cron in
`wrangler.toml`), so the followers chart fills in from the day each one is
connected.

### Facebook and Instagram (one Meta app, one sign-in)

Needs the LogicManse Facebook Page, with the Instagram account switched to a
professional (Business or Creator) account and linked to that Page.

1. https://developers.facebook.com/apps/ → **Create app**. Use case:
   **Other**, then app type **Business**. Name it `LogicManse Dashboard`.
2. Add the product **Facebook Login for Business**. Under its **Settings**,
   add the redirect URI `https://admin.logicmanse.ca/oauth/meta/callback`.
   If it asks for a **Configuration**, create one with a *User access
   token* and these permissions, and put its ID in `META_CONFIG_ID`:
   `pages_show_list`, `pages_read_engagement`, `read_insights`,
   `instagram_basic`, `instagram_manage_insights`, `business_management`,
   and, for the Comments tab, `pages_read_user_content`,
   `pages_manage_engagement` and `instagram_manage_comments`.
3. Leave the app in **Development** mode: as its admin you can use these
   permissions on your own Page without Meta's app review.
4. **App settings → Basic**: put the **App ID** in `META_APP_ID` in
   `wrangler.toml` (not secret), and add the **App secret** to the Worker as
   the secret **`META_APP_SECRET`**.
5. In the studio press **Connect Facebook and Instagram**, pick the
   LogicManse Page (and its Instagram account) on Facebook's screen and
   allow it. Only the Page's own token is kept, which doesn't expire unless
   you change your Facebook password or remove the app.

What comes in: Page followers and each recent post's views and reactions
plus clicks; Instagram followers and each recent post's views and total
interactions. Stories aren't listed by Meta's API, so they stay from the file.

### TikTok (followers, recent videos' views, likes, comments, shares)

1. On developers.tiktok.com, sign in with the LogicManse TikTok account and
   create an app (Manage apps). Website: https://logicmanse.ca. Privacy
   policy: https://logicmanse.ca/privacy-policy.
2. Add **Login Kit** (and **Display API** if it is listed separately). Tick
   the scopes `user.info.basic`, `user.info.stats` and `video.list`.
3. Login Kit redirect URI: `https://admin.logicmanse.ca/oauth/tiktok/callback`.
4. Until TikTok approves the app, use its **Sandbox**: add the LogicManse
   TikTok account as a target user. The sandbox has its own client key and
   secret, and works for that account straight away.
5. Put the **client key** in `wrangler.toml` as `TIKTOK_CLIENT_KEY` (not a
   secret). Save the **client secret** as the Worker secret
   `TIKTOK_CLIENT_SECRET` (Workers & Pages → logicmanse-admin → Settings →
   Variables and Secrets → Add → Secret).
6. In the studio's Dashboard tab, press **Connect TikTok**. The access token
   lasts a day and renews itself from the refresh token (a year), which
   TikTok may replace on each renewal; the new one is kept.

### Email sign-ups (Hostinger Reach)

The Dashboard's "Email sign-ups" section and the Email list card read counts
from Hostinger Reach's public API: the total, the split by status, and one
count per sign-up form (each form tags its contacts `form:<name>`). Only
numbers are read into the answer; no names or addresses reach the page.

1. In Hostinger (hpanel.hostinger.com) open **API** → **API tokens** → **New
   token**. Hostinger's tokens have no per-product scope: this one can reach
   everything the account can through the public API (domains, hosting, VPS,
   billing, Reach). Give it the shortest expiry you can live with, and keep it
   only in step 2.
2. Save it on the Worker, pasting it at the prompt only:
   `npx wrangler secret put HOSTINGER_API_TOKEN` (in `cloudflare-worker/admin`).
3. `REACH_PROFILE_ID` in `wrangler.toml` is the Reach profile to count.
4. Press **Get fresh numbers** in the Dashboard.

Until the secret is set, the card says it isn't connected and the typed-in
list size ("Add my numbers") is used instead.

### Comments and replies (the studio's Comments tab)

The Comments tab shows each post's likes, comment count, every comment and
its replies, with a detail page per post (`#comments/<network>/<post id>`,
linked from the Dashboard's Comments card and top-posts table) and a reply box
under each comment. What each network allows:

| Network | Read comments | Reply |
| --- | --- | --- |
| Facebook, Instagram | yes | yes |
| YouTube | yes (existing API key) | yes, after **Connect YouTube** |
| TikTok | no (count only; TikTok gives apps no comment API) | no |
| Pinterest | no (nothing; Pinterest v5 has no comment API) | no |

**Facebook and Instagram.** Add the three comment permissions to the Meta
configuration (step 2 above; with `META_CONFIG_ID` they come from the
configuration, not the Worker), then press **Connect Facebook and Instagram**
again so the saved token carries them. In Development mode, as the app's
admin, no app review is needed for your own Page.

**YouTube replies.** The API key can only read. To reply:

1. Google Cloud Console, same project as the API key → APIs & Services →
   **OAuth consent screen** (External, add your Google account as a test
   user) → **Credentials → Create OAuth client ID → Web application**.
2. Authorised redirect URI: `https://admin.logicmanse.ca/oauth/youtube/callback`.
3. Put the **client ID** in `wrangler.toml` as `YOUTUBE_CLIENT_ID` (not
   secret) and save the **client secret** as the Worker secret
   `YOUTUBE_CLIENT_SECRET`.
4. In the Comments tab press **Connect YouTube to reply** and choose the
   channel's account. Only the refresh token is kept, in KV.

Replies are posted as the Page / channel account itself, through the
Worker, for the signed-in studio admin only (Cloudflare Access, Firebase
admin check and the studio's own origin are all required). Comments are
cached for two minutes; posting a reply clears that cache.
