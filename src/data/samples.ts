// The free sample for each book: a printable PDF in public/samples/.
// Generated from the sample builder's settings (samples/gen/books.json);
// change the pages there and rebuild, then copy the labels here.
// Each book page shows this as its "Free sample" section, and
// /free-samples/ lists them all.

export interface FreeSample {
  /** Book slug, the same as in books.ts. */
  slug: string;
  /** The printable PDF, served from public/. */
  pdf: string;
  /** One line saying what the sample is for. */
  hook: string;
  /** Size of the PDF, shown on the button. */
  size: string;
  /** How to print it. */
  printTip: string;
  /** The book pages it contains, in order, with a preview image each. */
  pages: { label: string; why: string; image: string }[];
}

export const FREE_SAMPLES: FreeSample[] = [
  {
    slug: "leia-coloring-book",
    pdf: '/samples/leia-coloring-book-free-sample.pdf',
    hook: "Five real pages from the coloring and activity book starring Leia, a real dog. Print them tonight for crayons, puzzles and a story or two.",
    size: '1.3 MB',
    printTip: "Print on US Letter paper at Actual Size (100%). Black-and-white is perfect: every page is made for crayons, markers or colored pencils.",
    pages: [
      { label: "Coloring Page: Puppy Days", why: "Leia as a puppy, with thick, clear outlines that are easy to stay inside.", image: '/samples/leia-coloring-book/page-1.jpg' },
      { label: "Leia's Story Page", why: "Big-print story text, a “Leia says” quote and a fun dog fact.", image: '/samples/leia-coloring-book/page-2.jpg' },
      { label: "Dot-to-Dot: Leia's Birthday Bone", why: "Counting practice hidden inside a puzzle.", image: '/samples/leia-coloring-book/page-3.jpg' },
      { label: "Word Search: Meet Leia's World", why: "Large-print letters with the puzzle filling the page.", image: '/samples/leia-coloring-book/page-4.jpg' },
      { label: "Maze: Help Leia Get to the Door", why: "A maze that makes a child plan ahead before the pencil moves.", image: '/samples/leia-coloring-book/page-5.jpg' },
    ],
  },
  {
    slug: "leia-kindergarten-workbook",
    pdf: '/samples/leia-kindergarten-workbook-free-sample.pdf',
    hook: "Five real activity pages from the 110-page kindergarten workbook, one from each corner of Leia’s world. Try a page a day this week.",
    size: '1.4 MB',
    printTip: "Print on US Letter paper at Actual Size (100%). Black-and-white is perfect. Each page has a short grown-up tip at the bottom.",
    pages: [
      { label: "Alphabet Forest: Aa & Bb", why: "Letters traced from the first dot, big and little, then a sort-by-sound game.", image: '/samples/leia-kindergarten-workbook/page-1.jpg' },
      { label: "Echo Pond: the /s/ sound", why: "Hop across the pond on pictures that start like snake.", image: '/samples/leia-kindergarten-workbook/page-2.jpg' },
      { label: "Number Meadow: 4 & 5", why: "Trace, count with ten-frames, then color that many stars.", image: '/samples/leia-kindergarten-workbook/page-3.jpg' },
      { label: "Shape Town: Shape Safari", why: "Spot the shape hiding in everyday things and sort it into the right basket.", image: '/samples/leia-kindergarten-workbook/page-4.jpg' },
      { label: "Puzzle Market: Rainbow Stall", why: "Read the color key, then color every balloon and flag by its number.", image: '/samples/leia-kindergarten-workbook/page-5.jpg' },
    ],
  },
  {
    slug: "rental-property-record-book",
    pdf: '/samples/rental-property-record-book-free-sample.pdf',
    hook: "Five real pages from the record book built for a landlord with 1 to 6 properties. Print them, fill them in for one property this month, and see if the system fits you.",
    size: '0.4 MB',
    printTip: "Print on US Letter paper at Actual Size (100%). Black-and-white printing works fine. These are exactly the pages in the book, so anything you fill in now can be clipped inside your copy later.",
    pages: [
      { label: "Property Profile", why: "The facts that rarely change: address, purchase, financing and key contacts for one property.", image: '/samples/rental-property-record-book/page-1.jpg' },
      { label: "Tenant & Lease Log", why: "Who lives there, lease dates, rent amount and deposit, for each unit.", image: '/samples/rental-property-record-book/page-2.jpg' },
      { label: "Rent Payment Tracker", why: "A full year of rent for one unit at a glance, so a late month never slips by.", image: '/samples/rental-property-record-book/page-3.jpg' },
      { label: "Monthly Income & Expense Tracker", why: "Every receipt gets a line with its property and category, and the month adds up to income, expenses and net.", image: '/samples/rental-property-record-book/page-4.jpg' },
      { label: "Annual Summary", why: "The year's totals for one property on one page, ready for tax time.", image: '/samples/rental-property-record-book/page-5.jpg' },
    ],
  },
  {
    slug: "renovation-repair-record-book",
    pdf: '/samples/renovation-repair-record-book-free-sample.pdf',
    hook: "Five real pages from the record book for landlords running repairs and renovations across more than one property. Try them on your next job.",
    size: '0.5 MB',
    printTip: "Print on US Letter paper at Actual Size (100%). These are exactly the pages in the book.",
    pages: [
      { label: "Property Portfolio Summary", why: "Year built, roof, heating, panel and water-heater age for every property, so you see what needs attention next.", image: '/samples/renovation-repair-record-book/page-1.jpg' },
      { label: "Contractor & Quote Comparison", why: "Quotes side by side, with references checked, so the cheapest quote is never the only thing you look at.", image: '/samples/renovation-repair-record-book/page-2.jpg' },
      { label: "Budget vs. Actual", why: "Every line item, what it cost, and a column for why it moved.", image: '/samples/renovation-repair-record-book/page-3.jpg' },
      { label: "Seasonal Maintenance Checklist", why: "The small jobs that prevent big ones, by season, for each property.", image: '/samples/renovation-repair-record-book/page-4.jpg' },
      { label: "Repair or Capital Improvement?", why: "The first page of the four-page guide, with the questions worth bringing to your accountant.", image: '/samples/renovation-repair-record-book/page-5.jpg' },
    ],
  },
  {
    slug: "heart-health-log-book",
    pdf: '/samples/heart-health-log-book-free-sample.pdf',
    hook: "Five real pages from the large-print record book for living with a heart condition. Fill in a week and see how it feels to have everything in one place.",
    size: '0.4 MB',
    printTip: "Print on US Letter paper at Actual Size (100%). This book is a blank record: it gives no medical advice, target values or doses. Fill it in from what your own doctor, clinic or pharmacist tells you.",
    pages: [
      { label: "One-Page Summary", why: "Everything someone unfamiliar would need in ninety seconds. Worth photographing once it is filled in.", image: '/samples/heart-health-log-book/page-1.jpg' },
      { label: "Master Medicine List", why: "Names, strengths and what each one is for, to hold up at a pharmacy counter.", image: '/samples/heart-health-log-book/page-2.jpg' },
      { label: "Blood Thinner Schedule", why: "For a dose that changes with the day of the week, written down exactly as your clinic gives it.", image: '/samples/heart-health-log-book/page-3.jpg' },
      { label: "Weekly Tracking Page", why: "A whole week at a glance: blood pressure, pulse, weight and medicines morning to bedtime.", image: '/samples/heart-health-log-book/page-4.jpg' },
      { label: "Monthly Review", why: "The month's weight, blood pressure, test results and questions for your next appointment.", image: '/samples/heart-health-log-book/page-5.jpg' },
    ],
  },
  {
    slug: "heart-health-pocket-companion",
    pdf: '/samples/heart-health-pocket-companion-free-sample.pdf',
    hook: "Five real pages from the slim pocket record you carry to appointments and the pharmacy. Each page prints at its true pocket size.",
    size: '0.3 MB',
    printTip: "Print on US Letter paper at Actual Size (100%). Each pocket-size page sits in the middle of the sheet; cut along the dashed line. This book gives no medical advice: fill it in from what your own care team tells you.",
    pages: [
      { label: "Medical ID & Emergency Contact Card", why: "One of the four cut-out cards to keep in your wallet.", image: '/samples/heart-health-pocket-companion/page-1.jpg' },
      { label: "Master Medication List", why: "Everything you take, in one place, with dose and prescriber.", image: '/samples/heart-health-pocket-companion/page-2.jpg' },
      { label: "Visit Log", why: "What was discussed, what changed and what happens next, for every appointment.", image: '/samples/heart-health-pocket-companion/page-3.jpg' },
      { label: "Questions for the Doctor", why: "Jot a question the moment you think of it, then tick it off once it is asked.", image: '/samples/heart-health-pocket-companion/page-4.jpg' },
      { label: "My Last 10 Readings", why: "A quick snapshot of blood pressure, pulse and weight to show a doctor.", image: '/samples/heart-health-pocket-companion/page-5.jpg' },
    ],
  },
  {
    slug: "family-table-favorites-vol1",
    pdf: '/samples/family-table-favorites-vol1-free-sample.pdf',
    hook: "Three complete family recipes to cook this week, each with its full-page photo: crispy Masala Dosa, Chicken Biriyani and Banana Bread. Plus a sweet peek at what else is inside.",
    size: '2.3 MB',
    printTip: "Print on US Letter paper in color to see the photos at their best, or keep it on a tablet in the kitchen.",
    pages: [
      { label: "Photo: Masala Dosa", why: "The full-page photo that opens the dish.", image: '/samples/family-table-favorites-vol1/page-1.jpg' },
      { label: "Masala Dosa (page 1)", why: "Ingredients, servings, cook time and the story behind it.", image: '/samples/family-table-favorites-vol1/page-2.jpg' },
      { label: "Masala Dosa (page 2)", why: "Numbered steps and cook's notes.", image: '/samples/family-table-favorites-vol1/page-3.jpg' },
      { label: "Photo: Chicken Biriyani", why: "The Sunday-lunch showstopper.", image: '/samples/family-table-favorites-vol1/page-4.jpg' },
      { label: "Chicken Biriyani (page 1)", why: "The full ingredient list, spices included.", image: '/samples/family-table-favorites-vol1/page-5.jpg' },
      { label: "Chicken Biriyani (page 2)", why: "Layering and dum steps, start to finish.", image: '/samples/family-table-favorites-vol1/page-6.jpg' },
      { label: "Photo: Banana Bread", why: "A family favorite for the lunchbox.", image: '/samples/family-table-favorites-vol1/page-7.jpg' },
      { label: "Banana Bread", why: "A complete one-page recipe.", image: '/samples/family-table-favorites-vol1/page-8.jpg' },
      { label: "Photo: Caramel Pudding", why: "A taste of the sweets section; the recipe is in the full book.", image: '/samples/family-table-favorites-vol1/page-9.jpg' },
    ],
  },
];

export const sampleFor = (slug: string) => FREE_SAMPLES.find((s) => s.slug === slug);
