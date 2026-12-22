import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Pages that must never appear in the sitemap: the printed-QR landing pages
// (for people who already own the book), the review-request pages, and the
// form thank-you page. Each of these also carries a noindex tag.
const NOT_IN_SITEMAP = [
  '/HeartHealthLog/',
  '/LeiaColoringBook/',
  '/RentalManagementLog/',
  '/familytablefavorites-vol1/',
  '/review/',
  '/thank-you/',
  '/links/',
  '/dont-count-me/',
  '/admin/',
  '/studio/',
];

// Full production site config.
// "site" is used by Astro to generate correct absolute URLs (sitemaps, canonical tags).
// Update this if the domain ever changes.
// The Publisher's Studio is built only for admin.logicmanse.ca
// (ADMIN_BUILD=1, see scripts/build-admin.mjs), never into the public site.
const adminStudio = {
  name: 'logicmanse-admin-studio',
  hooks: {
    'astro:config:setup': ({ injectRoute }) => {
      if (process.env.ADMIN_BUILD === '1') {
        injectRoute({ pattern: '/studio', entrypoint: './src/admin/studio.astro', prerender: true });
      }
    },
  },
};

export default defineConfig({
  site: 'https://www.logicmanse.ca',
  // Keep the spaces between words and links exactly as written. Newer Astro
  // versions drop some of them by default ("see every book" -> "seeevery book").
  compressHTML: true,
  integrations: [
    adminStudio,
    // Builds sitemap-index.xml + sitemap-0.xml from the real pages on every
    // build, so a new page (like /stories/) can never be left out again.
    sitemap({
      filter: (page) => !NOT_IN_SITEMAP.some((path) => new URL(page).pathname.startsWith(path)),
    }),
  ],
});
