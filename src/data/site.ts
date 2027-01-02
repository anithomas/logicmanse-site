// ----------------------------------------------------------------
// Site-wide constants. Edit this ONE file to update the business
// name, contact details, or navigation across the entire site —
// every page pulls from here instead of hard-coding text.
// ----------------------------------------------------------------

export const SITE = {
  // Two names, two jobs — do not collapse them into one.
  //   businessName — the REGISTERED LEGAL ENTITY. Use only where the site
  //     is making a legal statement about who operates it: the privacy
  //     policy's data-controller line, the terms of use, the About page's
  //     "registered corporate entity" sentence. (The footer shows the imprint.)
  //     Changing this without actually re-registering the corporation
  //     would make those statements false.
  //   imprintName — the PUBLISHING IMPRINT, "LogicManse Publications".
  //     This is what already appears on every book: the colophon, the
  //     back cover, "A LogicManse Publication" on each QR page, the
  //     Etsy shop, Pinterest. Use this everywhere else — taglines,
  //     headings, page titles, meta descriptions — so the site matches
  //     what readers already see on the books themselves.
  businessName: 'LOGICMANSE SOLUTIONS INC.',
  imprintName: 'LogicManse Publications',
  domain: 'www.logicmanse.ca',
  tagline: 'Books Made to Be Used, Not Just Read.',
  subTagline:
    'Coloring books, log books and cookbooks for everyday life. Print one tonight or order the paperback.',

  // TODO (@Antz): replace with the real branded inbox once it's created
  // in your GoDaddy / email provider control panel, e.g. info@logicmanse.ca
  contactEmail: 'info@logicmanse.ca',

  // TODO (@Antz): add a phone number here if you want one published.
  phone: '',

  location: 'Ontario, Canada',
  registrationLine: 'Registered Corporate Entity, Ontario, Canada',
  copyrightYear: 2026,
};

// Footer links, grouped so a visitor can find a page by what they want to
// do (redesign 2027-01; was one list of 15 links). Legal pages sit in the
// footer's bottom row, not in a group.
export const FOOTER_GROUPS = [
  {
    title: 'Shop',
    links: [
      { label: 'All books', href: '/books/' },
      { label: 'Which book is right?', href: '/find-a-book/' },
      { label: 'Gift finder', href: '/gift-finder/' },
      { label: 'Free sample pages', href: '/free-samples/' },
    ],
  },
  {
    title: 'Help',
    links: [
      { label: 'Questions', href: '/faq/' },
      { label: 'Printing guide', href: '/printing-guide/' },
      { label: 'Landlord tax records', href: '/guides/landlord-tax-records/' },
      { label: 'Contact', href: '/contact/' },
    ],
  },
  {
    title: 'About',
    links: [
      { label: 'About us', href: '/about/' },
      { label: 'Meet Leia', href: '/leia/' },
      { label: 'Story Time', href: '/stories/' },
      { label: 'Community', href: '/community/' },
    ],
  },
];

export const LEGAL_LINKS = [
  { label: 'Privacy Policy', href: '/privacy-policy/' },
  { label: 'Terms of Use', href: '/terms/' },
];

// Header: four links plus the Free Samples button. The logo is the way
// home, so "Home" is not repeated; Community moved to the footer.
export const HEADER_NAV_LINKS = [
  { label: 'Books', href: '/books/' },
  { label: 'Story Time', href: '/stories/' },
  { label: 'About', href: '/about/' },
  { label: 'Contact', href: '/contact/' },
];

// Shortcuts to each shelf on /books/, shown in the phone menu so a
// visitor can reach the right books in two taps.
export const SHELF_LINKS = [
  { label: 'Kids’ coloring & activity', href: '/books/#kids' },
  { label: 'Cookbooks', href: '/books/#cookbooks' },
  { label: 'Log books', href: '/books/#log-books' },
];

export const SITE_UNDER_CONSTRUCTION = false;

// ----------------------------------------------------------------
// Where each book is actually sold.
//
// TODO (@Antz): paste the real listing URLs here as each one goes live.
// This is the ONLY file to edit — the /books/ listing and all three
// product pages read from it.
//
//   etsy        — the digital / instant-download listing
//   amazon.com  — the Amazon KDP paperback, US store
//   amazon.ca   — the same paperback on the Canadian store
//
// Two Amazon stores because it matters to the buyer: the same paperback
// bought from amazon.com into Canada adds roughly CAD 11 of shipping,
// while amazon.ca ships it free over CAD 35. The page ships with the
// .com link in the HTML and swaps to .ca for visitors in Canada — see
// the note in src/components/BuyButtons.astro.
//
// An empty string means "not on sale there yet". A book with no store
// at all renders quiet, non-clickable "Coming soon" chips instead of
// links that go nowhere, and /books/ lists it as Coming soon. Fill one
// in and both flip on the next build — no other change needed.
// ----------------------------------------------------------------
export interface StoreLinks {
  etsy: string;
  /** The Etsy listing's price in Canadian dollars, as text ("5.99"), or ''
      to show no price. This is the ONLY place the site keeps a price:
      the buy buttons, the phone buy bar and the edition lists all read it.
      When you change a price on Etsy, change it here too. The Monday
      dashboard update compares these with the live Etsy shop and flags any
      that no longer match. Amazon prices are deliberately not shown: they
      differ by store and currency, so the Amazon button says the price is
      as listed on Amazon. */
  etsyPrice: string;
  amazon: { com: string; ca: string };
}

/** The date the Etsy prices below were last checked against the shop. */
export const ETSY_PRICES_CHECKED = '20 Dec 2026';

/** "CA$5.99", or '' when no price is set. */
export const etsyPriceLabel = (price: string) => (price ? `CA$${price}` : '');

export const BOOK_LINKS: Record<
  'leia' | 'leiaKindergarten' | 'rentalLog' | 'heartHealth' | 'heartHealthPocket' | 'renovationLog' | 'familyTableFavorites',
  StoreLinks
> = {
  leiaKindergarten: {
    // Etsy digital edition (Letter + A4 PDFs, 110 pages) live 15 Nov 2026.
    // Amazon paperback live (ASIN B0HRZ5SG8L). Same .com/.ca pair
    // as every other title: the page ships .com and BuyButtons swaps to .ca
    // for Canadians.
    etsy: 'https://www.etsy.com/ca/listing/4617818633/kindergarten-workbook-pdf-printable',
    etsyPrice: '3.99',
    amazon: {
      com: 'https://www.amazon.com/dp/B0HRZ5SG8L',
      ca: 'https://www.amazon.ca/dp/B0HRZ5SG8L',
    },
  },
  heartHealthPocket: {
    // Amazon paperback live (ASIN B0HQR2KD77, KDP, Amazon only, no Expanded
    // Distribution). Same .com/.ca pair as every other title: the
    // page ships the .com link and BuyButtons swaps to .ca for Canadians.
    // Etsy digital edition (Letter + A4 booklet, tablet PDF, reprint sheets)
    // listed 6 Nov 2026.
    etsy: 'https://www.etsy.com/ca/listing/4611684526/medical-id-card-printable-medication',
    etsyPrice: '2.99',
    amazon: {
      com: 'https://www.amazon.com/dp/B0HQR2KD77',
      ca: 'https://www.amazon.ca/dp/B0HQR2KD77',
    },
  },
  renovationLog: {
    // Amazon paperback live (ASIN B0HN2HGKQH, published via KDP Oct 2026).
    // Etsy digital edition live Oct 2026.
    etsy: 'https://www.etsy.com/ca/listing/4600067374/renovation-and-repair-log-books',
    etsyPrice: '3.99',
    amazon: {
      com: 'https://www.amazon.com/dp/B0HN2HGKQH',
      ca: 'https://www.amazon.ca/dp/B0HN2HGKQH',
    },
  },
  familyTableFavorites: {
    // Paperback, hardcover and Kindle all confirmed live 27 Sep 2026 via
    // KDP's own "published" e-mails, each its own ASIN — Amazon links them
    // together as format tabs on one another's pages, but the canonical
    // URL for each format differs (see the full set in `editions` on the
    // book record in books.ts; this Amazon slot is the paperback, the
    // same channel every other title's "Buy on Amazon" button goes to).
    // Etsy digital PDF live 30 Sep 2026 (158pp + an 8-page
    // keepsake bonus) — see FTF_Vol1_Etsy_Listing.md.
    etsy: 'https://www.etsy.com/ca/listing/4584613661/kerala-cookbook-pdf-dig',
    etsyPrice: '3.99',
    amazon: {
      com: 'https://www.amazon.com/dp/B0HL5WYX45',
      ca: 'https://www.amazon.ca/dp/B0HL5WYX45',
    },
  },
  leia: {
    // Live 09 Sep 2026. Etsy: instant-download PDF.
    // Amazon: paperback, ISBN 9798194994618, by @Antz.
    etsy: 'https://www.etsy.com/ca/listing/4569612913/super-leia-to-the-rescue-coloring',
    etsyPrice: '3.99',
    amazon: {
      com: 'https://www.amazon.com/dp/B0HJDBPMQ7',
      ca: 'https://www.amazon.ca/dp/B0HJDBPMQ7',
    },
  },
  rentalLog: {
    // Live 10 Sep 2026. Etsy: the 111-page print-at-home PDF
    // (the 109-page interior plus its two cover pages).
    // Amazon paperback live 15 Sep 2026: ASIN B0HJX4WL58 —
    // same book, same "send Canadians to .ca"
    // logic as the other two titles.
    etsy: 'https://www.etsy.com/ca/listing/4570945138/rental-property-record-book-printable',
    etsyPrice: '3.99',
    amazon: {
      com: 'https://www.amazon.com/dp/B0HJX4WL58',
      ca: 'https://www.amazon.ca/dp/B0HJX4WL58',
    },
  },
  heartHealth: {
    // Live 10 Sep 2026. Etsy: the 118-page colour edition zip.
    // Amazon: paperback.
    etsy: 'https://www.etsy.com/ca/listing/4571003575/heart-health-log-book-printable-blood',
    etsyPrice: '3.99',
    amazon: {
      com: 'https://www.amazon.com/dp/B0HJ36SSN8',
      ca: 'https://www.amazon.ca/dp/B0HJ36SSN8',
    },
  },
};

/** True once a title can be bought anywhere. */
export const isForSale = (key: keyof typeof BOOK_LINKS) => {
  const l = BOOK_LINKS[key];
  return Boolean(l.etsy || l.amazon.com || l.amazon.ca);
};

// The shop's front door, for review links — deliberately NOT a per-title
// listing URL. Etsy has no public "review this listing" page; a review
// only attaches to a specific order, reachable from the buyer's own
// Purchases page after they sign in. Sending them to the shop root and
// asking them to find the order themselves is the real, working pattern
// — same one used in the post-purchase email's review ask.
export const ETSY_SHOP_URL = 'https://logicmanse.etsy.com';

// Hostinger Reach sign-up forms — the "send me the free companion" form for
// each title. ONE copy of each address, read by both the printed-QR landing
// pages (src/pages/LeiaColoringBook.astro etc.) and the companion section on
// each product page, so the two can never point at different forms.
//
// An empty string means the form doesn't exist yet: the QR page then shows an
// "opening shortly" notice, and the product page hides its button.
export const REACH_FORMS = {
  leia: 'https://reach-forms.hostingerusercontent.com/form/c3c3a22b-2257-457a-9635-5f2a3a6ab75c',
  rentalLog: 'https://reach-forms.hostingerusercontent.com/form/507b9eac-cab0-41c3-ae6c-41e8ff00d445',
  heartHealth: 'https://reach-forms.hostingerusercontent.com/form/5feeedfb-224c-44b0-a557-dc712f200b84',
  renovationLog: 'https://reach-forms.hostingerusercontent.com/form/e600ef31-07c7-4fc0-994e-dbac41933c17',
  familyTableFavorites: 'https://reach-forms.hostingerusercontent.com/form/ea7c6b0f-2a4f-45d5-9987-e93d45a12e83',
  // The "new free pages by email" list shown with the free sign-ups.
  // Empty until the form exists in Reach (setup: docs/EMAIL_LIST.md); the
  // opt-in block stays hidden while it is empty.
  // The free 5-page samples of every book: the form emails the download links.
  samples: 'https://reach-forms.hostingerusercontent.com/form/09f1e4ec-1d7a-4545-9ebe-8db4c2549d47',
  // Companions that were direct downloads until 2 Jan 2027; the printed QR pages now lead to these sign-ups.
  kindergartenPrintables: 'https://reach-forms.hostingerusercontent.com/form/3ef486ad-3d29-4d15-b640-521e847010e5',
  heartHealthSpareCards: 'https://reach-forms.hostingerusercontent.com/form/1b68be53-d477-4673-91d3-24817242e2f7',
  newsletter: 'https://reach-forms.hostingerusercontent.com/form/25efe75b-e13f-470e-85ac-a39c7815b1fc',
} as const;

// Official social profiles, shown in the footer.
export const SOCIAL_LINKS = [
  { label: 'Instagram', href: 'https://www.instagram.com/logicmanse/' },
  { label: 'Facebook', href: 'https://www.facebook.com/profile.php?id=61594783539838' },
  { label: 'YouTube', href: 'https://www.youtube.com/@antz311' },
  { label: 'TikTok', href: 'https://www.tiktok.com/@logicmanse?lang=en' },
  { label: 'Pinterest', href: 'https://ca.pinterest.com/logicmanse/' },
  // Community server invite. Create it in Discord with "Expire after: Never"
  // (the default is 7 days) and paste it here — the weekly link check flags
  // it if it lapses. Leave href empty to hide Discord everywhere (footer icon
  // and the Community page button) without leaving a dead link.
  // Permanent invite created 28 Nov 2026 (Expire after: Never, no use limit),
  // landing in #welcome-and-rules. It replaced discord.gg/Ka8rRmChv, which expired.
  // Not an official profile, so it is left out of the structured-data
  // sameAs list in BaseLayout.astro.
  { label: 'Discord', href: 'https://discord.gg/3WvN6ZgPX9' },
] as const;

// ----------------------------------------------------------------
// Seasonal banners — one slim line above the header on every page.
// Each shows between `startsAt` and `endsAt` (Toronto time) and swaps
// automatically, even if the site isn't rebuilt. Keep the dates from
// overlapping; if they do, the first match wins. Empty the list to show none.
// ----------------------------------------------------------------
export const SEASONAL_BANNERS: {
  text: string;
  linkText: string;
  href: string;
  startsAt: string;
  endsAt: string;
}[] = [
  {
    text: 'Last-minute gift? Every title comes as an instant download, ready to print tonight.',
    linkText: 'Find a gift in two taps',
    href: '/gift-finder/',
    startsAt: '2026-12-01T00:00:00-05:00',
    endsAt: '2026-12-26T00:00:00-05:00',
  },
  {
    text: 'Start the year organized: record books for rentals, renovations and heart health.',
    linkText: 'See the log books',
    href: '/books/#log-books',
    startsAt: '2026-12-26T00:00:00-05:00',
    endsAt: '2027-02-01T00:00:00-05:00',
  },
];
