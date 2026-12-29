// Shows amazon.ca first to visitors whose browser reports a Canadian time
// zone. Both Amazon links always stay on the page; only their order (and
// the compact bars' single link) changes. The site is static, so there is
// no server to look at a request's country. With JS off, or a zone not
// listed, the .com link stays first and both links still work.
const CANADIAN_TIME_ZONES = new Set([
  'America/Atikokan', 'America/Blanc-Sablon', 'America/Cambridge_Bay',
  'America/Creston', 'America/Dawson', 'America/Dawson_Creek',
  'America/Edmonton', 'America/Fort_Nelson', 'America/Glace_Bay',
  'America/Goose_Bay', 'America/Halifax', 'America/Inuvik',
  'America/Iqaluit', 'America/Moncton', 'America/Montreal',
  'America/Nipigon', 'America/Pangnirtung', 'America/Rainy_River',
  'America/Rankin_Inlet', 'America/Regina', 'America/Resolute',
  'America/St_Johns', 'America/Swift_Current', 'America/Thunder_Bay',
  'America/Toronto', 'America/Vancouver', 'America/Whitehorse',
  'America/Winnipeg', 'America/Yellowknife',
]);

/** Run on any element tree; safe to call again after adding links with JS. */
export function applyAmazonRegion(root: ParentNode = document): void {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!CANADIAN_TIME_ZONES.has(zone)) return;
    root.querySelectorAll<HTMLAnchorElement>('a[data-amazon-store="ca"]').forEach((a) => {
      a.style.order = '-1';
    });
    // The compact phone buy bar has room for one Amazon button, so it is
    // sent to the Canadian store instead.
    root.querySelectorAll<HTMLAnchorElement>('a[data-amazon-ca]').forEach((a) => {
      a.href = a.dataset.amazonCa!;
    });
  } catch {
    // No Intl, or a locked-down browser — the .com link in the HTML stands.
  }
}
