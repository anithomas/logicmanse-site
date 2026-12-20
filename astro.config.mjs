import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';

// Pages that must never appear in the sitemap: the printed-QR landing pages
// (for people who already own the book), the review-request pages, and the
// form thank-you page. Each of these also carries a noindex tag.
const NOT_IN_SITEMAP = [
  '/HeartHealthLog/',
  '/LeiaColoringBook/',
  '/RentalManagementLog/',
  '/review/',
  '/thank-you/',
  '/links/',
  '/dont-count-me/',
  '/admin/',
];

// Full production site config.
// "site" is used by Astro to generate correct absolute URLs (sitemaps, canonical tags).
// Update this if the domain ever changes.
export default defineConfig({
  site: 'https://www.logicmanse.ca',
  integrations: [
    tailwind({ applyBaseStyles: false }),
    // Builds sitemap-index.xml + sitemap-0.xml from the real pages on every
    // build, so a new page (like /stories/) can never be left out again.
    sitemap({
      filter: (page) => !NOT_IN_SITEMAP.some((path) => new URL(page).pathname.startsWith(path)),
    }),
  ],
});
