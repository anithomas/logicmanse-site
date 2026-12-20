// ----------------------------------------------------------------
// One record per title, and the single source of truth for every page
// that talks about a book: the /books/ listing, the homepage featured
// cards, and each title's own product page.
//
// TWO PAGES PER BOOK, and they are not interchangeable:
//
//   productHref — /books/<slug>/ — for a visitor who has NOT bought.
//                 It sells: cover, what's inside, and the two buy
//                 buttons. Reached from the site's own navigation.
//
//   qrHref      — the short URL PRINTED INSIDE THE BOOK, next to a QR
//                 code — for a reader who HAS bought and is holding it.
//                 It gives away the free companion and never sells
//                 anything. These URLs are fixed in printed covers and
//                 must never change or be repointed.
//
// Copy below is taken from each title's blueprint and printed cover
// (Book Blueprint No. 01 = rental log, No. 02 = heart health) rather
// than written fresh, so the site and the books can't drift apart.
// ----------------------------------------------------------------

import { REACH_FORMS } from './site';

// The cookbook's cooking video (Masala Dosa, from the book). Swap for a
// cooking playlist or channel once there are more recipe videos.
export const COOKING_VIDEO_URL = 'https://www.youtube.com/shorts/5P45WSqsQQ8';

/** One per title: pink (Leia), forest (rental log), clay (heart health log),
    earth (renovation book), spice (Family Table Favorites — its own accent
    #8A301F, straight from that book's own design system, COWORK_HANDOFF §3),
    sun (Leia's Learning Adventures — the warm orange of its cover). */
export type BookTheme = 'pink' | 'forest' | 'clay' | 'earth' | 'spice' | 'sun';

// Shared by the three Reach-form companions: what the button is followed by.
const SIGNUP_NOTE = 'Takes 10 seconds. We’ll email you the link right away.';

export interface Book {
  key: 'leia' | 'leiaKindergarten' | 'rentalLog' | 'heartHealth' | 'heartHealthPocket' | 'renovationLog' | 'familyTableFavorites';
  /** True until the book is on sale and has a real cover. An unreleased
      title has a product page (so its printed URL and the site are ready)
      but stays off the homepage and the /books/ listing, and is noindex.
      Delete this line, add the cover, and it joins the shelf. */
  unreleased?: boolean;
  /** A small accent from the book's own cover — the eyebrow line, step
      numbers, pull-quote bar and a faint section tint on its product page.
      NEVER buttons, header, footer, hero or type: those stay the site's
      brand (navy and forest green) on every page. See the note in
      src/layouts/BookProductLayout.astro. */
  theme?: BookTheme;
  slug: string;
  productHref: string;
  qrHref: string;
  category: string;
  title: string;
  /** One line, for cards and the product hero. */
  tagline: string;
  /** Longer, for the /books/ listing and (under the tagline) the product
      page's own hero — most titles' description is short enough to carry
      both jobs; override with metaDescription below if a title needs
      different wording for search results specifically. */
  description: string;
  /** Overrides the product page's <title> / og:title (default: book.title).
      Use for a title whose plain name carries no search-relevant context
      on its own (e.g. a cookbook whose title doesn't say "cookbook"). */
  metaTitle?: string;
  /** Overrides the product page's meta/og description (default:
      book.tagline). The tagline is written for emotional resonance, not
      search intent, so a title that wants real search terms in its
      description — recipe count, cuisine, format — sets this instead of
      changing the tagline itself. */
  metaDescription?: string;
  specs: string;
  /** A handful of headline numbers for the hero (e.g. recipe count, page
      count) — for a title whose specs line alone doesn't make its scale
      obvious at a glance. Optional; most titles don't need it. */
  stats?: { value: string; label: string }[];
  cover: string;
  coverAlt: string;
  interior?: string;
  interiorAlt?: string;
  /** The listing video — the same silent square slideshow Etsy shows. */
  video?: string;
  /** Its first frame, and square like the video. Using a non-square
      still here makes the player box adopt the still's shape before the
      video's metadata loads, which letterboxes the whole slideshow. */
  videoPoster?: string;
  /** What is actually in the printed book. */
  inside: string[];
  /** A short, persuasive case for the collection as a whole — not another
      feature list (that's `inside`), but why 72 (or however many) items
      in one place beats having them loose. Optional; shown as its own
      section on the product page, right after "What's inside". */
  valueProps?: { heading: string; intro: string; items: string[] };
  /** The free bonus every copy comes with, delivered via qrHref. Omit for a
      title with no bonus yet — its product page then skips the "claim your
      free companion" copy and its qrHref becomes a plain "more from us"
      link instead (see BookProductLayout.astro). Also omit for a title
      whose free offer ISN'T something every copy includes — e.g. a
      pre-purchase lead-magnet sample aimed at people who haven't bought
      yet (see companionOffer.audience below): claiming "every copy
      includes this, free" would misdescribe that kind of offer. */
  companion?: { name: string; blurb: string };
  /** A short safety note shown on the product page under the closing buy
      buttons, e.g. "not medical advice" for the health titles. */
  disclaimer?: string;
  /** Overrides the Amazon button's default "Paperback · delivered" caption
      — for a title whose one Amazon link covers more than one format (KDP
      links paperback/hardcover/Kindle to the same product page once all
      three are published). */
  amazonFormatLabel?: string;
  /** For a title sold in more than two formats, each with its own real
      link (this catalog's other titles only ever have an Etsy PDF and one
      Amazon paperback, which BuyButtons already covers) — a plain list of
      every edition, shown on the product page and the printed-URL page.
      The Etsy edition shows its price from etsyPrice in site.ts (the
      one place prices are kept); Amazon editions show no price. kind groups the list
      into "Digital Edition" / "Print Editions" subsections when any entry
      sets it; omit kind on every entry to keep the old flat grid. */
  editions?: { label: string; format: string; href: string; kind?: 'digital' | 'print' }[];
  /** The "Claim your free companion" section on the product page, at
      #companion. It is one button with a short write-up around it. For the
      three titles whose QR code goes to a separate page, the button is the
      same Hostinger Reach sign-up form that page uses; for the Renovation
      book, whose QR lands on this page, it is a direct file download. */
  companionOffer?: {
    /** Overrides the section's default eyebrow ("Already own the book?")
        and heading ("Claim your free companion") — for an offer open to
        ANY visitor rather than only people who already bought, e.g. a
        free recipe sample meant to be a reason to buy, not a thing you
        get after buying. Pair with `companion` left unset on the book
        record (see its doc comment) so the hero and closing section don't
        also claim it's an included bonus. */
    eyebrow?: string;
    heading?: string;
    /** Overrides book.companion.blurb as this section's intro line —
        needed whenever `companion` itself is left unset. */
    blurb?: string;
    /** What the free companion contains, one line each. */
    contents: string[];
    /** How to start, in order. */
    steps: string[];
    /** The button. `download` (a filename) makes it a direct download;
        without it the href is a sign-up form. An empty href hides the
        section's button, for a form that doesn't exist yet. */
    cta: { href: string; label: string; note: string; download?: string };
    /** Shows the button greyed out and unclickable, with `note` as the
        explanation — for a companion whose sign-up form isn't ready yet. */
    pending?: boolean;
  };
  /** A second free gift shown right after #companion, at #color-pack —
      e.g. another title's sign-up bonus offered to this book's readers
      too. Same button rules as companionOffer.cta; `image` is an optional
      preview shown beside the write-up. Optional. */
  bonusOffer?: {
    eyebrow: string;
    heading: string;
    blurb: string;
    contents: string[];
    cta: { href: string; label: string; note: string };
    image?: { src: string; alt: string };
  };
  /** "Cook along with us" — a modest nod to a companion YouTube channel,
      shown as its own small section. Never styled to compete with the Buy
      buttons; it's a side door, not the destination. Optional. */
  youtube?: { heading: string; blurb: string; href: string; label: string };
  /** Promo video shown on the product page (self-hosted MP4 in /public, with a poster image). Optional. */
  promoVideo?: { heading: string; blurb: string; src: string; poster: string };
  /** Another title in the same series, shown as an "Also in this series"
      card that links to that title's product page. Both titles list each
      other. `slug` is the other book's slug in this file. */
  /** A second book to suggest near the bottom of the product page.
      `eyebrow` is the small label above it: defaults to "Also in this
      series"; use e.g. "Pairs well with" for a book outside the series. */
  related?: { slug: string; heading: string; blurb: string; eyebrow?: string };
  /** Show the free Story Time pointer on this book's page (kids' titles). */
  storyTime?: boolean;
  /** Paperback ISBN, when the book has one (KDP-assigned). Used only in
      the page's structured data for search engines. */
  isbn?: string;
  /** Optional pull-quote for the product page. */
  story?: { quote: string; body: string };
  /** Optional questions and answers shown near the end of the product page,
      and given to search engines and AI assistants as FAQ structured data.
      Keep every answer factual: no tax or legal advice, point to an
      accountant where it matters. */
  faq?: { q: string; a: string }[];
}

/** A set of titles sold and marketed together, with a single landing
    page (the "series page", at `productHref`) that tells the pairing's
    story and links out to each member's own product page. A series
    does NOT replace a title's own page — both still exist and both are
    in the sitemap. What a series changes is how the shelf lists its
    members: see DISPLAY_SHELF below, which collapses every book listed
    in `books` into one series card wherever SHELF would otherwise show
    them separately. Add a book to a series by adding its key to
    `books` here — no change needed on the book's own record. */
export interface BookSeries {
  key: string;
  slug: string;
  productHref: string;
  category: string;
  title: string;
  /** One line, for the series card on the homepage and /books/. */
  tagline: string;
  /** The elaborate, sell-the-pairing description for the series page
      itself — paragraphs separated by a blank line. `**Title**` marks a
      member book's name for bold rendering; the series page is
      responsible for turning that into markup. */
  description: string;
  specs: string;
  /** Member books, in display/reading order. Each key must exist in
      BOOKS. The first member's position on SHELF is where the merged
      series card appears in DISPLAY_SHELF. */
  books: Book['key'][];
  /** For a series published one volume at a time: how many volumes are
      planned so far. Adds "Book N coming" to the count badge. Omit for a
      series that is complete. */
  plannedCount?: number;
  /** Volumes announced but not yet written or on sale — shown on the
      series page as quiet "Coming next" cards (not links). Drop an entry
      here and add the real book's key to `books` once it exists. */
  upcoming?: { title: string; blurb: string }[];
}

/** "2-Book Series", or "2 Books · Book 3 Coming" for a series still growing. */
export const seriesBadge = (series: BookSeries): string => {
  const n = series.books.length;
  const growing = series.plannedCount && series.plannedCount > n;
  const base = n === 1 ? 'Book 1' : growing ? `${n} Books` : `${n}-Book Series`;
  return growing ? `${base} · Book ${n + 1} Coming` : base;
};

/** The short form for the small corner badge on a cover: "2 Books". */
export const seriesShortBadge = (series: BookSeries): string =>
  series.books.length === 1 ? 'Book 1' : `${series.books.length} Books`;

export const SERIES: BookSeries[] = [
  {
    key: 'heartHealthLibrary',
    slug: 'heart-health-library',
    productHref: '/books/heart-health-library/',
    category: 'Log Book',
    title: 'The Heart Health Library',
    tagline:
      'A comprehensive home record and the pocket companion that travels with you — two books, one system.',
    description: `Managing a heart condition means living with two different kinds of memory problems. At home, it's keeping years of blood pressure readings, medications, symptoms and specialist visits straight — the kind of record a single notebook page can't hold. And then there's the five minutes before you're called in, or the ten minutes after you leave trying to remember what the doctor actually said, when the home record isn't there to help you.

The Heart Health Library is built to solve both. **The Complete Heart Health Log Book** is the comprehensive home record: a full year of blood pressure and vitals tracking, a running medication list built for doses that change, a symptom log, a history of every appointment, and space for the questions that come up in between — everything in one place, at your kitchen table or your bedside. **The Heart Health Pocket Companion** is what leaves the house with you: a slim, handbag-sized book built around four ready-to-use cards — a medical ID and emergency contact card, a medication-at-a-glance card, a medical alert card for insulin, diabetes or device users, and an emergency-instructions card — plus its own visit log and a running list of questions for the doctor, sized to go anywhere your appointments do.

Both books share the same promise: every field is something you fill in yourself, or transcribe from what a professional told you — never a number calculated for you, never advice dressed up as a chart. Large print throughout. A warm, unintimidating design that reads as a companion, not a form to endure. Written for the same reader — someone managing a heart condition, or caring for someone who is — from two different angles: the full picture at home, and the essentials that travel with you.

Used together, they cover the whole territory: nothing falls through the gap between an appointment and the record that's supposed to be waiting for you when you get home.`,
    specs: '2-book series · 118-page home record + 48-page pocket companion',
    books: ['heartHealth', 'heartHealthPocket'],
  },
  {
    // Added 2026-11-11, restructured the same evening per the owner: ONE
    // Leia series covering both kinds of Leia book, in this order —
    //   Book 1  Super Leia to the Rescue!  (coloring & activity, on sale)
    //   Book 2  Leia's Learning Adventures: Kindergarten  (workbook)
    //   Book 3  Leia's Learning Adventures: Grade 1  (announced, `upcoming`)
    // A fourth book is only planned if sales justify it, so it is NOT
    // announced here. The Kindergarten book's title page prints "Book 2 in
    // the Leia's Adventures series" — keep `title` below in step with it.
    // Move Grade 1 into `books` when it has a real record.
    key: 'leiasAdventures',
    slug: 'leias-adventures',
    productHref: '/books/leias-adventures/',
    category: 'Coloring & Activity Book',
    title: 'Leia’s Adventures',
    tagline:
      'A coloring book and grade-by-grade learning workbooks, all led by a real fluffy white dog named Leia — two books out now, Grade 1 next.',
    description: `Leia is a real dog — a fluffy white one with triangle ears and a tail that never stops — and every book in this series starts with her. Each one gives a child something different to do, but the same friend to do it with, so a child who loves one book already feels at home in the next.

**Super Leia to the Rescue!** is where it starts: a coloring and activity book drawn from photographs of the real Leia, with 30 coloring pages, mazes, word searches, dot-to-dots and drawing prompts, and first steps in counting and letter tracing worked into the fun.

**Leia’s Learning Adventures: Kindergarten** turns that into a full year of early learning. Leia and three new friends — Ollie the Owl, Ruby the Rabbit and Bella the Butterfly — lead a child through seven lands of letters, sounds, numbers, shapes and colors across 110 pages. Every maze hides its path, every sorting page mixes its pictures up, and letters are traced from the first dot in the order school will teach them, so the pages are done by the child, not watched by one.

Grade 1 is next: the same map and the same friends, with bigger numbers, first words to read and new challenges in every land.`,
    specs: 'Coloring & activity book + Kindergarten workbook · ages 4–8 · Grade 1 coming',
    books: ['leia', 'leiaKindergarten'],
    plannedCount: 3,
    upcoming: [
      {
        title: 'Leia’s Learning Adventures: Grade 1',
        blurb: 'The same map and the same friends, with bigger numbers, first words to read and new challenges waiting in every land.',
      },
    ],
  },
];

export const BOOKS: Book[] = [
  {
    key: 'leia',
    storyTime: true,
    isbn: '9798194994618',
    slug: 'leia-coloring-book',
    productHref: '/books/leia-coloring-book/',
    qrHref: '/LeiaColoringBook/',
    category: 'Coloring & Activity Book',
    title: 'Super Leia to the Rescue!',
    tagline:
      'A coloring and activity book inspired by a real dog — 30 coloring pages, mazes, word searches and drawing prompts.',
    description:
      'A coloring & activity book inspired by a real dog named Leia — mazes, word searches, and 30 coloring pages, with a free bonus color pack and real photos for kids and parents.',
    specs: '8.5" × 11" · 110 pages · ages 4–8',
    cover: '/leia-coloring-book/cover-front.jpg',
    coverAlt: 'Super Leia to the Rescue! book cover',
    // Real pages from the 2026 (v5) interior: coloring page 80 and big-print
    // story page 61. Rebuild with tools/make_interior_images.py if pages change.
    interior: '/leia-coloring-book/interior-pages.jpg',
    interiorAlt: 'Two sample pages: a coloring page of Leia baking, and a big-print story page with paw prints to color',
    video: '/leia-coloring-book/promo-video.mp4',
    videoPoster: '/leia-coloring-book/video-poster.jpg',
    promoVideo: {
      heading: 'See inside Super Leia in 40 seconds',
      blurb: 'Watch the coloring pages, puzzles and drawing prompts come to life, with a few words from the narrator.',
      // v2 (28 Nov 2026): same scenes and narration as v1, re-rendered with
      // the redesigned cover and the 110-page count (tools/promo-leia-coloring).
      src: '/leia-coloring-book/promo-v2.mp4',
      poster: '/leia-coloring-book/promo-v2-poster.jpg',
    },
    inside: [
      '30 coloring pages with thick, clear outlines: portraits, seasons, walks, naps and holiday scenes, simplest first',
      '40 story pages in big, easy-read print, each with a “Leia says” quote, a fun dog fact and paw prints to color',
      'Mazes, word searches, crosswords, dot-to-dots and word scrambles, set in large print with the puzzle filling the page',
      'Drawing prompts with dotted starter shapes: her dream dog house, her birthday cake, a costume and a dog bed',
      'Counting, letter tracing, sequencing and simple sums, worked into the activities rather than bolted on',
      'A photo of the real Leia on page 1, a full answer key, a certificate to color and a keepsake page at the back',
    ],
    companion: {
      name: "Leia's bonus color pack",
      blurb:
        'Full-colour reference images for all 30 pages, real photos of the actual dog, and every puzzle answer.',
    },
    theme: 'pink',
    related: {
      slug: 'leia-kindergarten-workbook',
      heading: 'Leia’s Learning Adventures: Kindergarten',
      blurb:
        'Book 2 in the series: Leia and three new friends lead your child through seven lands of letters, sounds, numbers, shapes and colors — 110 pages of tracing, counting, mazes and puzzles for ages 4–6.',
    },
    companionOffer: {
      cta: { href: REACH_FORMS.leia, label: 'Send me the color pack →', note: SIGNUP_NOTE },
      contents: [
        'Full-color reference images for all 30 coloring pages, matched page-by-page to your book',
        'Real bonus photos of Leia — the actual dog who inspired the story',
        'The complete answer key for every maze, word search, crossword and game, updated for the 2026 edition',
        'A behind-the-scenes note from the author, and a first look at Leia’s next book',
      ],
      steps: [
        'Tap the button and add your email — it takes about 10 seconds.',
        'We email you the download link right away.',
        'Keep the pack beside your book: the reference pages match it page by page.',
      ],
    },
    story: {
      quote: 'Leia is a real dog.',
      body:
        'Every page in this book started from a photograph of her — the same fluffy tail, the same triangle ears, the same spot in the backyard. Kids who finish the book get to meet her properly in the bonus pack.',
    },
  },
  {
    // Added 2026-11-11, before going on sale: both store links in
    // BOOK_LINKS are still empty, so the buy and review buttons show as
    // "coming soon" until they are filled in (site.ts, no other change).
    // Book 2 of the Leia's Adventures series (SERIES above). The
    // printed QR code on the back cover encodes qrHref below — this page's
    // #companion section, which serves the free printables PDF directly
    // (no sign-up), same pattern as the Renovation book. That URL is
    // printed: never change it.
    key: 'leiaKindergarten',
    storyTime: true,
    theme: 'sun',
    related: {
      slug: 'leia-coloring-book',
      heading: 'Super Leia to the Rescue!',
      blurb:
        'Book 1 in the series: a coloring and activity book drawn from photographs of the real Leia — 30 coloring pages, mazes, word searches and drawing prompts for ages 4–8.',
    },
    slug: 'leia-kindergarten-workbook',
    productHref: '/books/leia-kindergarten-workbook/',
    qrHref: '/books/leia-kindergarten-workbook/#companion',
    category: 'Coloring & Activity Book',
    title: 'Leia’s Learning Adventures: Kindergarten',
    tagline:
      'A 110-page kindergarten workbook where Leia the dog and three friends lead your child through seven lands of letters, sounds, numbers, shapes and colors.',
    description:
      'Trace letters in Alphabet Forest, listen for sounds at Echo Pond, count through Number Meadow and Counting Trail, find shapes in Shape Town, mix colors in Color Garden and put it all together at Puzzle Market — with mazes, sorting games and puzzles a five-year-old can solve on their own.',
    metaTitle: 'Leia’s Learning Adventures: Kindergarten — Activity Workbook, Ages 4–6',
    metaDescription:
      'A 110-page kindergarten activity workbook for ages 4–6: letter tracing with stroke order, phonics and rhymes, numbers 0–20, counting, shapes, colors, mazes and puzzles, led by Leia the dog. Black and white, made for crayons.',
    specs: '8.5" × 11" · 110 pages · ages 4–6 · black and white',
    stats: [
      { value: '7', label: 'Lands' },
      { value: '95', label: 'Activity Pages' },
      { value: '26', label: 'Letters' },
      { value: '0–20', label: 'Numbers' },
    ],
    cover: '/leia-kindergarten-workbook/cover-front.jpg',
    coverAlt: 'Leia’s Learning Adventures: Kindergarten book cover',
    interior: '/leia-kindergarten-workbook/interior-page.jpg',
    interiorAlt: 'Two sample pages: letter tracing for A and B, and the Shape Town star maze',
    inside: [
      'All 26 letters, big and little, traced from the first dot in the order school teaches them',
      'Beginning sounds, ending sounds and rhymes at Echo Pond',
      'Numbers 0 to 20 to trace, count and color, with ten-frames for every number',
      'Counting, more and fewer, putting groups in order and first adding at Counting Trail',
      'Shapes to trace, spot around town and sort by sides in Shape Town',
      'Color words to trace, real things to color, and a two-crayon color-mixing experiment',
      'Mazes, sorting games, patterns and puzzles a child solves on their own',
      'A hidden bone on every activity page, a certificate at the end, and an answer key for grown-ups',
      'A photo of the real Leia on page 2, with a QR code for the free printables right inside the book',
    ],
    companion: {
      name: 'Leia’s bonus printables',
      blurb:
        'An adventure tracker with a paw for every page, a name-writing page, a big coloring page of Leia and her friends, and a spare certificate.',
    },
    promoVideo: {
      heading: 'See inside the workbook in 45 seconds',
      blurb: 'Watch the tracing, counting and maze pages come to life, with a few words from the narrator.',
      // v5 (28 Nov 2026): same scenes and narration as v4, re-rendered with
      // the v3.1 cover (WORKBOOK, 110 PAGES) via tools/promo-kindergarten.
      src: '/leia-kindergarten-workbook/promo-v5.mp4',
      poster: '/leia-kindergarten-workbook/promo-v5-poster.jpg',
    },
    companionOffer: {
      cta: {
        href: '/leia-kindergarten-workbook/LeiaKindergartenFreePrintables_Workbook.pdf',
        label: 'Download the free printables \u2192',
        note: 'US Letter, 5 pages. Print at Actual Size (100%) — black and white is perfect.',
        download: 'LeiaKindergartenFreePrintables_Workbook.pdf',
      },
      contents: [
        'An Adventure Tracker: one paw for every activity page in the book, land by land, to color as each page is finished',
        'An “I Can Write My Name” page: write the name lightly on the first line, your child traces it, then tries it alone',
        'A big coloring page of Leia, Ollie, Ruby and Bella',
        'A spare Certificate of Completion, for a brother or sister working through the same book',
      ],
      steps: [
        'Tap the button to download the PDF. No sign-up needed.',
        'Print it on US Letter paper at Actual Size (100%). Print the tracker and name page as often as you like.',
        'Hang the Adventure Tracker on the fridge and color a paw after every page.',
        'When the last paw is colored, fill in the certificate together.',
      ],
    },
    // Added 28 Nov 2026: Book 1's color pack, free to Kindergarten
    // readers too. Same Reach sign-up form as the Super Leia page, so the
    // same email (and the same R2 file) goes out.
    bonusOffer: {
      eyebrow: 'A second free gift',
      heading: 'Get Leia’s Color Pack too',
      blurb:
        'Kindergarten families get the full-color pack from Book 1, Super Leia to the Rescue!, free as well. It’s a lovely reward for finishing a land.',
      contents: [
        '30 full-color pictures of Leia at the beach, in space, at a birthday party and more, to look at or copy with crayons',
        'Real photos of Leia, the fluffy white dog who stars in both books',
        'A first look at Super Leia to the Rescue! (the answer key in the pack is for that book)',
      ],
      cta: { href: REACH_FORMS.leia, label: 'Send me the color pack →', note: SIGNUP_NOTE },
      image: {
        src: '/leia-kindergarten-workbook/color-pack-preview.jpg',
        alt: 'Pages from Leia’s Color Pack: the cover, real photos of Leia and two full-color pictures',
      },
    },
    story: {
      quote: 'Puzzles a child can actually solve.',
      body:
        'Every maze hides its path, every sorting page mixes its pictures up, and every color question asks about real things — because the pages are black and white and the crayons are your child’s own. Nothing is pre-solved and nothing needs printed color to make sense.',
    },
  },
  {
    // Published 2026-09-27 (paperback, hardcover and Kindle all confirmed
    // live via KDP's own e-mails that day, each its own ASIN/page — see
    // `editions` below) and 2026-09-30 (Etsy digital PDF). Volume One of a
    // three-volume series; copy is taken from the KDP listing itself
    // (FTF_Vol1_KDP_Publishing_Kit.md) so the site and the listing can't
    // drift apart, same rule as every other title here.
    key: 'familyTableFavorites',
    theme: 'spice',
    slug: 'family-table-favorites-vol1',
    productHref: '/books/family-table-favorites-vol1/',
    // The book's own back cover prints this exact URL next to its QR code
    // (no free bonus promised there — just "more from our kitchen, and
    // news on Volumes Two and Three"), so unlike the other titles this
    // isn't a giveaway page. See qrHref's doc comment above and the
    // fallback it triggers in BookProductLayout.astro.
    qrHref: '/familytablefavorites-vol1/',
    category: 'Cookbook',
    title: 'Family Table Favorites',
    tagline: 'Handed down, cooked often, written down at last.',
    description:
      'Kerala classics and East-West family favorites, cooked in North American kitchens and passed down at the family table — 72 heirloom recipes in 15 sections, from Sunday chicken stew and layered biriyani to baked pasta, banana bread and a caramel pudding that never lasts the night.',
    metaTitle: 'Family Table Favorites — A Kerala Family Cookbook, Vol. 1',
    metaDescription:
      'A Kerala and Malayali family cookbook: 72 heirloom recipes in 15 sections of South Indian and East-West home cooking, handed down and written down at last. 158 pages, 22 color photos — digital PDF or print.',
    specs: '8.5" × 11" · 158 pages · Volume One of Three',
    stats: [
      { value: '72', label: 'Recipes' },
      { value: '15', label: 'Sections' },
      { value: '158', label: 'Pages' },
      { value: '22', label: 'Color Photos' },
    ],
    cover: '/family-table-favorites/cover-front.jpg',
    coverAlt: 'Family Table Favorites, Volume One, book cover',
    interior: '/family-table-favorites/interior-page.jpg',
    interiorAlt: 'A sample interior page: the Snacks, Starters & Savories section opener',
    // A silent square slideshow, same spec as the other titles' listing
    // videos (PromoVideo.astro): 1080x1080, five cards, a slow zoom
    // between them. Built with Remotion from real production files — the
    // KDP cover PDF (front and back panels) and two full-bleed feature
    // photos pulled straight from the finished interior PDF (pages 22 and
    // 70) — not stock or AI-illustrated filler. Source project + render
    // script: ask before rebuilding, since the source images were cropped
    // by hand for this specific cut.
    video: '/family-table-favorites/promo-video.mp4',
    videoPoster: '/family-table-favorites/video-poster.jpg',
    inside: [
      '72 heirloom recipes in 15 sections, from breakfast to sweets',
      '22 full-page color images, and every recipe illustrated, so you know what you’re aiming for',
      'Clear measurements, servings, cook times and numbered steps written for home cooks',
      'Cook’s notes and tips throughout: what to watch for, what to swap, and how each dish should look and taste',
      'A glossary of ingredients and a measurements guide',
      'Keepsake pages to record your own family’s recipes and notes, ready to hand down',
      'A large 8.5 × 11 in format with easy-to-read type',
    ],
    valueProps: {
      heading: 'Why this cookbook',
      intro:
        'You’re not just paying for access to individual recipes — you’re getting the whole collection, cooked, tested and written down once, so it’s ready whenever you need it.',
      items: [
        'All 72 recipes in one place, not scattered across handwritten cards and screenshots',
        'Consistent measurements, servings and cook times — no guessing at “a handful” or “cook until done”',
        'Cook’s notes and tips: what to watch for, what to swap, and how each dish should look and taste',
        'The family and food background behind each recipe, not just the method',
        'A glossary of ingredients, so an unfamiliar name never stops you mid-recipe',
        'Full-page recipe presentation with color food photography throughout',
        'A keepsake collection built to stay on the counter and get used for years, not a printout',
      ],
    },
    // Every copy does NOT include a free companion (unlike this book's
    // sibling titles) — see `companion`'s doc comment in the Book
    // interface above. What this title has instead is a pre-purchase
    // lead-magnet sample (companionOffer below, framed for any visitor,
    // not "already own it"), plus the Etsy PDF's bundled 8-page keepsake
    // bonus, which is part of that paid purchase rather than a standalone
    // free giveaway. "Buy on Amazon" defaults to the paperback — the same
    // channel every other title's Amazon button goes to — with the other
    // formats listed separately below.
    amazonFormatLabel: 'Paperback',
    // Every real, live purchase link, exactly as confirmed 2026-09-29 (KDP
    // "published" e-mails for print/Kindle; the Etsy listing itself for
    // the PDF — see FTF_Vol1_Etsy_Listing.md).
    editions: [
      {
        label: 'Kindle eBook',
        format: 'Reflowable ebook · 158 pp',
        href: 'https://www.amazon.com/dp/B0HL75YFLS',
        kind: 'digital',
      },
      {
        label: 'Digital PDF',
        format: 'Instant download · 158 pp + an 8-page keepsake bonus',
        href: 'https://www.etsy.com/ca/listing/4584613661/kerala-cookbook-pdf-dig',
        kind: 'digital',
      },
      {
        label: 'Paperback',
        format: '8.5 × 11 in · standard colour · 158 pp',
        href: 'https://www.amazon.com/dp/B0HL5WYX45',
        kind: 'print',
      },
      {
        label: 'Premium Gift Edition',
        format: 'Hardcover · 8.25 × 11 in · premium colour · 158 pp',
        href: 'https://www.amazon.com/dp/B0HL74CFY8',
        kind: 'print',
      },
    ],
    youtube: {
      heading: 'Cook along with us',
      blurb:
        'We’re building a hands-only cooking channel, cooking these family recipes step by step straight from the book. Start with our crispy Masala Dosa.',
      href: COOKING_VIDEO_URL,
      label: 'Watch the Masala Dosa video →',
    },
    companionOffer: {
      // Open to ANY visitor, not just owners — see the doc comment on
      // `companion` above for why that field stays unset for this title.
      eyebrow: 'Try it before you buy',
      heading: 'Get 5 Family Favourite Recipes — Free',
      blurb:
        'Want to try a few recipes before getting the complete collection? Download five hand-picked recipes from Family Table Favorites, Volume One — absolutely free.',
      cta: { href: REACH_FORMS.familyTableFavorites, label: 'Get the 5 Free Recipes →', note: SIGNUP_NOTE },
      contents: [
        'Five hand-picked recipes from Family Table Favorites, Volume One',
        'The same presentation as the printed book: full recipe, measurements, servings and cook’s notes',
        'News on Volumes Two and Three, and more recipes from our kitchen',
      ],
      steps: [
        'Tap the button and add your email — it takes about 10 seconds.',
        'We email you the 5 recipes right away.',
        'Like what you taste? The complete 72-recipe collection is above, in digital or print.',
      ],
    },
    story: {
      quote: 'The dishes that taste like home, finally written down.',
      body:
        '@Antz grew up between fast-paced North American life and the spice-filled kitchens of Kerala, cooking beside the aunties who knew every recipe by heart. For years these recipes lived in memory, measured in pinches and handfuls — now every one has been cooked, checked and clarified for your kitchen.',
    },
  },
  {
    key: 'rentalLog',
    related: {
      slug: 'renovation-repair-record-book',
      eyebrow: 'Pairs well with',
      heading: 'The Renovation & Repair Record Book',
      blurb:
        'For the jobs this book only logs in a line: contractor quotes, permits, budgets and materials, kept separate for each property you own.',
    },
    slug: 'rental-property-record-book',
    productHref: '/books/rental-property-record-book/',
    qrHref: '/RentalManagementLog/',
    category: 'Log Book',
    title: 'Rental Property Record Book',
    tagline:
      'Built for a landlord managing 1–6 properties, not a property-management firm — 109 undated pages for a full year of real use.',
    description:
      'A record book for a landlord with 1–6 properties, not a property-management firm — rent tracking, tenant & lease logs, maintenance, a mileage log, a vendor directory, and a portfolio-wide annual summary built for tax time.',
    // 109 is the interior; the Etsy print-at-home PDF is 111 because it
    // adds the two cover pages, and its listing title says so. Spell out
    // both here so a buyer clicking through doesn't meet a new number.
    specs: '8.5" × 11" · 109-page interior (111-page printable) · undated',
    cover: '/rental-management-log/cover-front.jpg',
    coverAlt: 'Rental Property Record Book cover',
    interior: '/rental-management-log/interior-page.jpg',
    interiorAlt: 'A sample interior page: the monthly income & expense tracker',
    video: '/rental-management-log/promo-video.mp4',
    videoPoster: '/rental-management-log/video-poster.jpg',
    inside: [
      'A 12-month rent payment tracker, with two units per property across up to 6 properties',
      'Tenant & lease logs, and a key-dates page that puts every renewal and expiry in one place',
      'Maintenance & repair logs, move-in / move-out condition checklists, and a security deposit record',
      'A mileage & travel log for tax-deductible property visits — the thing reviewers of other books kept asking for',
      'A vendor & contractor directory organised by trade, so you are not searching your texts at 9pm',
      'Monthly income & expense trackers and a portfolio-wide annual summary built for tax time',
    ],
    companion: {
      name: 'the digital rental tracker',
      blurb:
        'A 17-tab spreadsheet mirroring every section of the book, with a year-end ROI dashboard that totals itself.',
    },
    theme: 'forest',
    companionOffer: {
      cta: { href: REACH_FORMS.rentalLog, label: 'Send me the tracker →', note: SIGNUP_NOTE },
      contents: [
        'A 12-month rent payment tracker, ready to use for up to 6 properties',
        'A tenant & lease log with every renewal date in one place, so nothing sneaks up on you',
        'A monthly income & expense tracker built with tax time in mind',
        'A vendor & contractor directory template, organized by trade',
      ],
      steps: [
        'Tap the button and add your email — it takes about 10 seconds.',
        'We email you the download link right away.',
        'Open the spreadsheet in Excel, Google Sheets or Numbers and keep it alongside the book.',
      ],
    },
    story: {
      quote: 'Generic expense categories, on purpose.',
      body:
        'No IRS Schedule E line numbers anywhere in it. One competing title got called out in a UK review for being "too American" — this one stays usable for a landlord in any country.',
    },
    faq: [
      {
        q: 'What records should a landlord keep for each rental property?',
        a: 'Rent received for each unit and month, the lease and tenant details, security deposits, every repair and maintenance job with its receipt, contractor contacts, mileage for trips to the property, and your income and expenses by category. The book has a section for each of these.',
      },
      {
        q: 'What will I need for my rental property at tax time?',
        a: 'Usually your total rental income and your expenses by category for the year, with the receipts behind them. The book’s annual summary brings each property’s totals onto one page you can hand to your accountant or use with your tax software. What you can deduct depends on where you live, so check with your accountant.',
      },
      {
        q: 'Does it work in Canada and the US?',
        a: 'Yes. It uses plain expense categories rather than one country’s form, so the totals carry over to whichever return you file, such as the T776 in Canada or Schedule E in the US. Your accountant decides which line each total goes on.',
      },
      {
        q: 'How long should I keep rental property records?',
        a: 'It depends on your country. In Canada the CRA generally asks you to keep records for six years after the tax year they relate to; in the US the IRS generally asks for at least three years, and longer in some cases. Your accountant can tell you what applies to you.',
      },
      {
        q: 'Is it for property managers?',
        a: 'No. It is built for a landlord with 1 to 6 properties. The rent tracker has room for two units per property, which suits a house with a basement apartment or a duplex.',
      },
      {
        q: 'Is it dated, and does it come as a paper book or a digital file?',
        a: 'It is undated, so you can start in any month. It comes as a paperback from Amazon or a printable PDF from Etsy, and there is a free spreadsheet version you can get by email to keep alongside it.',
      },
    ],
  },
  {
    key: 'heartHealth',
    slug: 'heart-health-log-book',
    disclaimer:
      'A blank record book for organising information given to you by your own care team. Not medical advice: it contains no medical guidance, target values, dosages or warning signs. Always follow the instructions of your own doctor, clinic or pharmacist.',
    productHref: '/books/heart-health-log-book/',
    qrHref: '/HeartHealthLog/',
    category: 'Log Book',
    title: 'The Complete Heart Health Log Book',
    tagline:
      'One book instead of four, for someone living with a heart condition that is managed rather than cured.',
    description:
      'One book instead of four, for someone living with a heart condition that is managed rather than cured — blood pressure, medicines from morning to bedtime, a blood thinner schedule that changes with the day of the week, test results, and the surgical history every new clinic asks for.',
    specs: '8.5" × 11" · 118 pages · undated · large print',
    cover: '/heart-health-log/cover-front.jpg',
    coverAlt: 'The Complete Heart Health Log Book cover',
    interior: '/heart-health-log/interior-page.jpg',
    interiorAlt: 'A sample interior page: the blood thinner prescribed-schedule log',
    video: '/heart-health-log/promo-video.mp4',
    videoPoster: '/heart-health-log/video-poster.jpg',
    // Verbatim from the printed back cover, under "INSIDE".
    inside: [
      '52 weekly pages — a whole week visible at a glance, in large, easy-to-read print',
      '12 monthly reviews, with a daily weight chart and room for the questions you forget',
      'Blood pressure, heart rate, weight, and morning-noon-evening-bedtime medicines',
      'A blood thinner schedule built for a dose that changes with the day of the week',
      'Surgery history, valve and device records, procedures, dental visits, blood work',
      'A plain-English glossary of 78 terms, and conversion tables for kg, litres and salt',
      'Space for the results nobody ever hands you a copy of',
      'A page for whoever is helping you, so they can pick it up on a bad day',
    ],
    companion: {
      name: 'the companion spreadsheet',
      blurb: 'The same logs as the printed book, for the weeks you would rather type than write.',
    },
    theme: 'clay',
    related: {
      slug: 'heart-health-pocket-companion',
      heading: 'The Heart Health Pocket Companion',
      blurb:
        'Taking the log book to the appointment? Its slim 5.5" \u00d7 8.5" companion goes in a handbag: four cut-out medical ID and emergency cards, a master medication list, a visit log and 77 questions for the doctor. Available now as a paperback or a print-at-home download.',
    },
    companionOffer: {
      cta: { href: REACH_FORMS.heartHealth, label: 'Send me the spreadsheet →', note: SIGNUP_NOTE },
      contents: [
        'A weekly tracking sheet that mirrors the printed weekly page — blood pressure, pulse, weight, the four medicine times, and the blood thinner dose actually taken',
        'A monthly review sheet, with the daily weight chart drawn for you as you type',
        'Your medicine list and daily schedule, in one place you can reprint whenever the schedule changes',
        'A test-results log for blood tests, other blood work, scans and heart tests',
        'Your care team, and the one-page summary card — the sheet to fill in once and photograph',
      ],
      steps: [
        'Tap the button and add your email — it takes about 10 seconds.',
        'We email you the download link right away.',
        'Open the spreadsheet on your computer and use it for the weeks you would rather type than write.',
      ],
    },
    story: {
      quote: 'Not one number in here is ours.',
      body:
        'There is no target range, no dosage and no warning sign printed anywhere in this book. Every one of them is a blank line — because they are set for you personally, by the people looking after you. This is simply where yours go.',
    },
  },
  {
    // Public since 6 Nov 2026 (Etsy digital edition); the Amazon paperback
    // (ASIN B0HQR2KD77) is linked from BOOK_LINKS since 7 Nov 2026. Like
    // the Renovation book, the printed QR code (cover and interior p48) lands on this page's #companion section, via the
    // short printed address www.logicmanse.ca/heart-pocket (a redirect in
    // public/heart-pocket/). That printed URL is fixed: never change it.
    key: 'heartHealthPocket',
    theme: 'clay',
    related: {
      slug: 'heart-health-log-book',
      heading: 'The Complete Heart Health Log Book',
      blurb:
        'The full 118-page record for home: weekly blood pressure, weight and medicine logs, a blood thinner schedule, test results and surgical history. This pocket book is its slim companion.',
    },
    slug: 'heart-health-pocket-companion',
    disclaimer:
      'A blank record book for organising information given to you by your own care team. Not medical advice: it contains no medical guidance, target values, dosages or warning signs. Always follow the instructions of your own doctor, clinic or pharmacist.',
    productHref: '/books/heart-health-pocket-companion/',
    qrHref: '/books/heart-health-pocket-companion/#companion',
    category: 'Log Book',
    title: 'The Heart Health Pocket Companion',
    tagline:
      'Medical ID cards, a medication list and doctor visit notes to carry with you \u2014 the slim companion to The Complete Heart Health Log Book.',
    description:
      'A slim 5.5" \u00d7 8.5" pocket record for the doctor\u2019s office, the pharmacy counter and everywhere in between \u2014 four keep-with-you medical ID and emergency cards, a master medication list, a visit log, 77 numbered questions for the doctor and pages for pharmacy visits and refills.',
    specs: '5.5" \u00d7 8.5" \u00b7 48 pages \u00b7 undated \u00b7 large print',
    cover: '/heart-health-pocket/cover-front.jpg',
    coverAlt: 'The Heart Health Pocket Companion front cover',
    interior: '/heart-health-pocket/interior-page.jpg',
    interiorAlt: 'A sample interior page: the visit log',
    video: '/heart-health-pocket/promo-video.mp4',
    videoPoster: '/heart-health-pocket/video-poster.jpg',
    inside: [
      '4 Keep-With-You Medical ID & Emergency Cards',
      'Master medication list, allergies and care team',
      'Visit log for 20 appointments',
      '77 numbered questions for the doctor',
      '8 pharmacy visit records and refill reminders',
      'Recent vitals snapshot: your last 10 readings',
      'Glossary, unit conversions and lined notes pages',
      'A gift page for To, From and a personal message',
    ],
    companion: {
      name: 'spare cards and refill-reminder sheet',
      blurb:
        'Spare copies of the four cards to print as often as you need, plus a reprintable refill-reminder sheet.',
    },
    companionOffer: {
      cta: {
        href: '/heart-health-pocket/SpareCardsAndRefillSheet_LogBook.pdf',
        label: 'Download the free PDF \u2192',
        note: 'US Letter, 5 pages. Print at Actual Size (100%), not Fit to Page.',
        download: 'SpareCardsAndRefillSheet_LogBook.pdf',
      },
      contents: [
        'Four spare Keep-With-You cards, two to a page and ready to cut out: Medical ID & Emergency Contact, Medications at a Glance, Medical Alert, and In Case of Emergency',
        'A Refill Reminder Sheet with room for 15 medicines, Asked and Collected tick boxes, and a box for anything missed, late or changed (two copies, reprint as often as you like)',
        'A page of printing and use tips',
      ],
      steps: [
        'Tap the button to download the PDF. No sign-up needed.',
        'Print it on US Letter paper at Actual Size (100%).',
        'Cut out the cards along the dashed lines and keep them in your wallet or bag.',
        'Copy refill dates from the pharmacy label onto the Refill Reminder Sheet. It does not calculate anything for you.',
      ],
    },
    story: {
      quote: 'Small enough to carry. Complete enough to matter.',
      body:
        'The Complete Heart Health Log Book is the record you keep at home. This one goes with you \u2014 to the appointment, the pharmacy counter, the emergency room \u2014 holding only what a stranger would need to know in a hurry. Every number, dose and range is a blank line for you to fill in; nothing is printed that your own care team has not told you.',
    },
  },
  {
    // Built (interior, cover, companion workbook — see
    // Renovation_Repair_Log_Blueprint.md) and on sale on Amazon since
    // Oct 2026. UNLIKE the other three, this title's printed QR code
    // points at its own product page (blueprint §06, changed 2026-09-26),
    // so qrHref is this page's #companion section rather than a separate
    // reader-only page. That URL is printed on the cover: never change it.
    key: 'renovationLog',
    related: {
      slug: 'rental-property-record-book',
      eyebrow: 'Pairs well with',
      heading: 'Rental Property Record Book',
      blurb:
        'The day-to-day side of the same properties: rent, tenants and leases, maintenance, mileage and a year-end summary built for tax time. For a landlord with 1–6 properties.',
    },
    theme: 'earth',
    slug: 'renovation-repair-record-book',
    productHref: '/books/renovation-repair-record-book/',
    qrHref: '/books/renovation-repair-record-book/#companion',
    category: 'Log Book',
    title: 'The Renovation & Repair Record Book',
    tagline:
      'Track every contractor quote, permit, budget and repair across every rental property you own — one book, not a stack of notes per house.',
    description:
      'A record book for a landlord or small-scale investor who runs renovation and repair jobs across more than one property — contractor quotes, permits, budgets and materials, kept separate for each property.',
    specs: '8.5" × 11" · 108 pages · undated · up to 4 properties',
    cover: '/renovation-repair-log/cover-front.jpg',
    coverAlt: 'The Renovation & Repair Record Book cover',
    interior: '/renovation-repair-log/interior-page.jpg',
    interiorAlt: 'A sample interior page: the contractor and quote comparison table',
    video: '/renovation-repair-log/promo-video.mp4',
    videoPoster: '/renovation-repair-log/video-poster.jpg',
    inside: [
      'A portfolio summary for every property — year built, roof, heating, panel and water-heater age — repeated for four years, so you can see at a glance what needs attention',
      'A 15-page block for each of up to 4 properties: five projects each, with scope, dates and status',
      'A side-by-side contractor quote comparison, so the cheapest quote is never the only thing you looked at',
      'A permit and inspection tracker, and a budget-versus-actual table with a column for why it moved',
      'A materials and fixtures reference — the paint colour and part number you will want in two years — plus a before-and-after photo log',
      'Seasonal maintenance checklists, emergency shut-off details and a contractor performance review, so the next hiring decision has a paper trail',
      'A vendor and contractor directory across 24 trades, a capital improvements log and an annual budget planner',
      'A four-page guide to renovating a rental property — repair or capital improvement, renovating while tenanted, vetting a contractor, protecting your return',
    ],
    companion: {
      name: 'the digital renovation tracker',
      blurb:
        'An 18-tab spreadsheet that mirrors the tables in the book, with a live dashboard and the budget sums done for you.',
    },
    companionOffer: {
      cta: { href: REACH_FORMS.renovationLog, label: 'Send me the tracker →', note: SIGNUP_NOTE },
      contents: [
        'A portfolio summary and at-a-glance dashboard, with live totals',
        'A project tracker that links every log sheet to a property and project',
        'Contractor and quote comparison, permits, budget vs. actual, materials and photo log — per project',
        'Property systems and appliances, emergency contacts, and a seasonal maintenance checklist',
        'A vendor and contractor directory, spend-by-property rollups and an annual budget planner',
        'A capital improvements log and a repair-vs-capital reference page to fill in with your own accountant',
      ],
      steps: [
        'Tap the button and add your email — it takes about 10 seconds.',
        'We email you the download link right away. Open the workbook in Excel, Google Sheets or Numbers.',
        'Start on the Portfolio Summary tab and add your properties, then log each job on the Project Tracker tab.',
        'Every other tab picks up your property and project names from a dropdown — fill in the rest as you go, on paper or on screen.',
      ],
    },
    story: {
      quote: 'Organised by property, not by room.',
      body:
        'Homeowner planners ask which colour you picked for the guest room. A landlord asks which contractor quoted the roof at the North Bay unit, and whether that permit was ever closed out. This book is built for the second question.',
    },
  },
];

/** The titles shown on the homepage and /books/ — everything but the
    ones still being written. */
/** Small (640px) copy of a book's cover for shelves and cards, so a
    208px-wide card doesn't download the full 1082px print file. Made by
    hand next to each cover as cover-thumb.jpg — add one when you add a
    book, or this returns the full cover. */
export const coverThumb = (book: Book): string =>
  book.cover.endsWith('cover-front.jpg') ? book.cover.replace('cover-front.jpg', 'cover-thumb.jpg') : book.cover;

export const SHELF = BOOKS.filter((b) => !b.unreleased);

export const bookBySlug = (slug: string) => BOOKS.find((b) => b.slug === slug)!;

export const bookByKey = (key: Book['key']) => BOOKS.find((b) => b.key === key)!;

export const seriesBySlug = (slug: string) => SERIES.find((s) => s.slug === slug)!;

export type ShelfItem = { kind: 'book'; book: Book } | { kind: 'series'; series: BookSeries };

/** SHELF, but with every book listed in a SERIES collapsed into one
    series card at the position of its first member — so the homepage
    and /books/ show "The Heart Health Library" once instead of its two
    member titles separately. A book that isn't in any series passes
    through unchanged. index.astro and books.astro read this instead of
    SHELF directly; each book's own product page is unaffected and stays
    linked from the series page and from the "Also in this series" card
    (see `related` above). */
export const DISPLAY_SHELF: ShelfItem[] = (() => {
  const seriesByBookKey = new Map<Book['key'], BookSeries>();
  for (const series of SERIES) {
    for (const key of series.books) seriesByBookKey.set(key, series);
  }
  const seenSeries = new Set<string>();
  const items: ShelfItem[] = [];
  for (const book of SHELF) {
    const series = seriesByBookKey.get(book.key);
    if (series) {
      if (seenSeries.has(series.key)) continue;
      seenSeries.add(series.key);
      items.push({ kind: 'series', series });
    } else {
      items.push({ kind: 'book', book });
    }
  }
  return items;
})();
