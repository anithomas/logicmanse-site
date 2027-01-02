// Website traffic (Cloudflare Web Analytics) and free downloads (Cloudflare
// request analytics), read with a read-only API token. Both answer in the
// same shapes as the dashboard's snapshot files, so the studio page shows
// them exactly as it shows a loaded file.

const GRAPHQL = 'https://api.cloudflare.com/client/v4/graphql';

export type CfEnv = {
  CF_ANALYTICS_API_TOKEN: string;
  CF_ACCOUNT_ID: string;
  CF_ZONE_ID: string;
  CF_WEB_ANALYTICS_SITE_TAG: string;
  SITE_HOST: string;
  DOWNLOADS_HOST: string;
  SITE_FREEBIES: string;
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number, from = new Date()) => new Date(from.getTime() - n * 86_400_000);

export async function graphql<T>(env: CfEnv, query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(GRAPHQL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.CF_ANALYTICS_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Cloudflare answered ${res.status}.`);
  const body = (await res.json()) as { data?: T; errors?: { message?: string }[] | null };
  if (body.errors?.length) throw new Error(`Cloudflare: ${body.errors.map((e) => e.message ?? 'error').join('; ').slice(0, 300)}`);
  if (!body.data) throw new Error('Cloudflare sent no data.');
  return body.data;
}

// ---------------------------------------------------------------- website

type RumRow = { count: number; sum: { visits: number }; dimensions?: Record<string, string> };

const WEBSITE_QUERY = `
query Website($account: string!, $site: string!, $host: string!, $from: Date!, $to: Date!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      total: rumPageloadEventsAdaptiveGroups(limit: 1, filter: { siteTag: $site, date_geq: $from, date_leq: $to }) {
        count
        sum { visits }
      }
      www: rumPageloadEventsAdaptiveGroups(limit: 1, filter: { siteTag: $site, date_geq: $from, date_leq: $to, requestHost: $host }) {
        count
        sum { visits }
      }
      referrers: rumPageloadEventsAdaptiveGroups(limit: 8, orderBy: [sum_visits_DESC], filter: { siteTag: $site, date_geq: $from, date_leq: $to }) {
        count
        sum { visits }
        dimensions { refererHost }
      }
      pages: rumPageloadEventsAdaptiveGroups(limit: 100, orderBy: [sum_visits_DESC], filter: { siteTag: $site, date_geq: $from, date_leq: $to }) {
        count
        sum { visits }
        dimensions { requestPath }
      }
      countries: rumPageloadEventsAdaptiveGroups(limit: 8, orderBy: [sum_visits_DESC], filter: { siteTag: $site, date_geq: $from, date_leq: $to }) {
        count
        sum { visits }
        dimensions { countryName }
      }
      days: rumPageloadEventsAdaptiveGroups(limit: 40, orderBy: [date_ASC], filter: { siteTag: $site, date_geq: $from, date_leq: $to }) {
        count
        sum { visits }
        dimensions { date }
      }
    }
  }
}`;

const REFERRER_NAMES: [RegExp, string][] = [
  [/(^|\.)google\./, 'Google search'],
  [/(^|\.)bing\.com$/, 'Bing search'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$/, 'Facebook'],
  [/(^|\.)pinterest\./, 'Pinterest'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)youtube\.com$/, 'YouTube'],
  [/chatgpt\.com$|openai\.com$/, 'ChatGPT'],
  [/(^|\.)etsy\.com$/, 'Etsy'],
];

export function referrerName(host: string, siteHost: string): string {
  const h = (host || '').toLowerCase();
  if (!h || h === siteHost || h.endsWith(`.${siteHost.replace(/^www\./, '')}`) || h === siteHost.replace(/^www\./, '')) return 'Direct (no referrer)';
  return REFERRER_NAMES.find(([re]) => re.test(h))?.[1] ?? h;
}

// ---------------------------------------------------------------- buy-button clicks
// The site's pages send a tiny POST to /c/<store>/<book>/ when a Buy button
// is pressed (src/layouts/BaseLayout.astro). Nothing answers it on purpose:
// Cloudflare logs every request at its edge, so the count is simply the
// number of those POSTs. No cookie, no IP kept, nothing stored by us.

const CLICKS_QUERY = `
query Clicks($zone: string!, $since: Time!, $until: Time!, $host: string!) {
  viewer {
    zones(filter: { zoneTag: $zone }) {
      rows: httpRequestsAdaptiveGroups(
        limit: 2000
        filter: { datetime_geq: $since, datetime_lt: $until, clientRequestHTTPHost: $host, clientRequestHTTPMethodName: "POST", clientRequestPath_like: "/c/%" }
      ) {
        count
        dimensions { clientRequestPath userAgent }
      }
    }
  }
}`;

const CLICK_PATH = /^\/c\/(etsy|amazon)\/([A-Za-z0-9-]{1,60})\/?$/;

/** Clicks per book and store over the last 30 days. Only well-formed paths
    from browsers that don't look like crawlers count, so a stranger posting
    to made-up addresses changes nothing on the page. */
export async function buyClicks(env: CfEnv, range?: { since: Date; until: Date }): Promise<{ book: string; store: string; clicks: number }[]> {
  const until = range?.until ?? new Date();
  const since = range?.since ?? daysAgo(30, until);
  type Out = { viewer: { zones: { rows: { count: number; dimensions: { clientRequestPath: string; userAgent: string } }[] }[] } };
  const data = await graphql<Out>(env, CLICKS_QUERY, { zone: env.CF_ZONE_ID, since: since.toISOString(), until: until.toISOString(), host: env.SITE_HOST });
  const tally = new Map<string, number>();
  for (const r of data.viewer.zones[0]?.rows ?? []) {
    const m = CLICK_PATH.exec(r.dimensions.clientRequestPath);
    if (!m || isCrawler(r.dimensions.userAgent)) continue;
    const key = `${m[1]}/${m[2]}`;
    tally.set(key, (tally.get(key) ?? 0) + r.count);
  }
  return [...tally].map(([k, clicks]) => ({ store: k.split('/')[0], book: k.split('/')[1], clicks })).sort((a, b) => b.clicks - a.clicks);
}

export async function website(env: CfEnv) {
  if (!env.CF_ANALYTICS_API_TOKEN || !env.CF_ACCOUNT_ID || !env.CF_WEB_ANALYTICS_SITE_TAG) {
    throw new Error('Website numbers are not set up yet (Cloudflare token, account or site tag missing).');
  }
  const to = new Date();
  const from = daysAgo(29, to);
  type Out = { viewer: { accounts: { total: RumRow[]; www: RumRow[]; referrers: RumRow[]; pages: RumRow[]; countries: RumRow[]; days?: RumRow[] }[] } };
  const data = await graphql<Out>(env, WEBSITE_QUERY, {
    account: env.CF_ACCOUNT_ID,
    site: env.CF_WEB_ANALYTICS_SITE_TAG,
    host: env.SITE_HOST,
    from: ymd(from),
    to: ymd(to),
  });
  const a = data.viewer.accounts[0];
  if (!a) throw new Error('Cloudflare found no account for the website numbers.');

  // Group referrers again after naming them, since several hosts share a name.
  const refs = new Map<string, number>();
  for (const r of a.referrers) {
    const name = referrerName(r.dimensions?.refererHost ?? '', env.SITE_HOST);
    refs.set(name, (refs.get(name) ?? 0) + r.sum.visits);
  }
  // One row per day of the window, 0 where Cloudflare recorded nothing, so
  // the chart and the week-on-week comparison never skip a quiet day.
  const perDay = new Map((a.days ?? []).map((r) => [r.dimensions?.date ?? '', r]));
  const daily = Array.from({ length: 30 }, (_, i) => ymd(daysAgo(29 - i, to))).map((date) => ({
    date,
    visits: perDay.get(date)?.sum.visits ?? 0,
    pageViews: perDay.get(date)?.count ?? 0,
  }));
  // Optional: the click numbers must never break the rest of the page.
  const clicks = env.CF_ZONE_ID ? await buyClicks(env).catch(() => []) : [];
  return {
    kind: 'website',
    meta: [{ label: 'Source', value: `Cloudflare Web Analytics, live, ${ymd(from)} to ${ymd(to)}. Estimates: Cloudflare records about 1 page load in 10 and multiplies by 10.` }],
    totals: [
      { metric: 'Visits', value: a.total[0]?.sum.visits ?? 0 },
      { metric: 'Page views', value: a.total[0]?.count ?? 0 },
      { metric: 'Visits to www', value: a.www[0]?.sum.visits ?? 0 },
    ],
    referrers: [...refs].map(([source, visits]) => ({ source, visits })).sort((x, y) => y.visits - x.visits),
    pages: a.pages.map((r) => ({ path: r.dimensions?.requestPath || '/', visits: r.sum.visits })),
    countries: a.countries.map((r) => ({ country: r.dimensions?.countryName || 'Unknown', visits: r.sum.visits })),
    daily,
    clicks,
  };
}

// ---------------------------------------------------------------- free downloads

type HttpRow = { count: number; dimensions: { clientRequestHTTPHost: string; clientRequestPath: string; edgeResponseStatus: number; userAgent: string } };

// Only real files count, and only full answers (status 200). A 206 is one
// slice of a file and a 304 only checks a cached copy, and one person opening
// a PDF can cause several of either, so they would inflate the count.
// Only real files count. The error pages Cloudflare serves on the downloads
// address load their own style sheet and pictures, which are not downloads.
const FILE_TYPES = ['pdf', 'xlsx', 'zip', 'epub'];
const IS_FILE = new RegExp(`\\.(${FILE_TYPES.join('|')})$`, 'i');

const FREEBIES_QUERY = `
query Freebies($zone: string!, $since: Time!, $until: Time!, $hosts: [string!], $downloads: string!) {
  viewer {
    zones(filter: { zoneTag: $zone }) {
      files: httpRequestsAdaptiveGroups(
        limit: 5000
        filter: { datetime_geq: $since, datetime_lt: $until, clientRequestHTTPHost_in: $hosts, edgeResponseStatus_in: [200], OR: [${FILE_TYPES.map((t) => `{ clientRequestPath_like: "%.${t}" }`).join(', ')}] }
      ) {
        count
        dimensions { clientRequestHTTPHost clientRequestPath edgeResponseStatus userAgent }
      }
      statuses: httpRequestsAdaptiveGroups(
        limit: 200
        filter: { datetime_geq: $since, datetime_lt: $until, clientRequestHTTPHost: $downloads }
      ) {
        count
        dimensions { edgeResponseStatus }
      }
    }
  }
}`;

/** "/samples/rental-property-record-book-free-sample.pdf" -> "Free sample: Rental Property Record Book" */
function fileTitle(path: string): string {
  let name = path.split('/').pop() ?? path;
  try {
    name = decodeURIComponent(name);
  } catch {}
  const m = /^(.+)-free-sample\.pdf$/i.exec(name);
  return m ? `Free sample: ${m[1].split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}` : name;
}

const CRAWLER = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless|python|curl|wget|go-http|java\/|okhttp|axios|node-fetch|scrapy|semrush|ahrefs|petal|yandex|baidu|bytespider|gpt|claude|perplexity|^$/i;

export const isCrawler = (ua: string) => CRAWLER.test(ua ?? '');

type FreebieConf = { freebie: string; delivery: string; host: string; path: string };

/** Counts downloads of each freebie over the last `days` days. A PDF,
    spreadsheet, zip or e-book on the site or the downloads address that is
    not in SITE_FREEBIES still shows, under its file name, so a new freebie
    is never missed. */
export async function freebies(env: CfEnv, days: number, range?: { since: Date; until: Date }) {
  if (!env.CF_ANALYTICS_API_TOKEN || !env.CF_ZONE_ID) {
    throw new Error('Download numbers are not set up yet (Cloudflare token or zone missing).');
  }
  let conf: FreebieConf[] = [];
  try {
    conf = JSON.parse(env.SITE_FREEBIES || '[]') as FreebieConf[];
  } catch {
    throw new Error('SITE_FREEBIES in wrangler.toml is not valid JSON.');
  }
  const until = range?.until ?? new Date();
  const since = range?.since ?? daysAgo(days, until);
  const hosts = [...new Set([env.SITE_HOST, env.DOWNLOADS_HOST, ...conf.map((c) => c.host)].filter(Boolean))];
  type Out = { viewer: { zones: { files: HttpRow[]; statuses: { count: number; dimensions: { edgeResponseStatus: number } }[] }[] } };
  const data = await graphql<Out>(env, FREEBIES_QUERY, { zone: env.CF_ZONE_ID, since: since.toISOString(), until: until.toISOString(), hosts, downloads: env.DOWNLOADS_HOST });
  const zone = data.viewer.zones[0];

  const items = new Map<string, { freebie: string; delivery: string; downloads: number; crawlers: number }>();
  for (const c of conf) items.set(`${c.host}${c.path}`, { freebie: c.freebie, delivery: c.delivery, downloads: 0, crawlers: 0 });

  let all = 0;
  let scanners = 0;
  for (const r of zone?.statuses ?? []) {
    all += r.count;
    if (r.dimensions.edgeResponseStatus === 404 || r.dimensions.edgeResponseStatus === 403) scanners += r.count;
  }
  for (const r of zone?.files ?? []) {
    const d = r.dimensions;
    if (!IS_FILE.test(d.clientRequestPath)) continue;
    const key = `${d.clientRequestHTTPHost}${d.clientRequestPath}`;
    let item = items.get(key);
    if (!item) {
      item = { freebie: fileTitle(d.clientRequestPath), delivery: `File on ${d.clientRequestHTTPHost}`, downloads: 0, crawlers: 0 };
      items.set(key, item);
    }
    if (isCrawler(d.userAgent)) item.crawlers += r.count;
    else item.downloads += r.count;
  }
  const list = [...items.values()];
  return {
    kind: 'freebies',
    meta: [{ label: 'Source', value: `Cloudflare request analytics, live, last ${days} days. "People" means requests whose browser doesn't look like a crawler.` }],
    items: list,
    totals: [
      { metric: 'People downloads', value: list.reduce((s, i) => s + i.downloads, 0) },
      { metric: 'All requests', value: all },
      { metric: 'Scanner requests', value: scanners },
    ],
  };
}
