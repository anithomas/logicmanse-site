// Where the Publisher's Studio lives. The studio page (src/admin/studio.astro)
// is added to the build only when ADMIN_BUILD=1 (scripts/build-admin.mjs),
// so the public site's build carries no admin code at all; there,
// /admin/ and /admin/dashboard/ are short pages that forward here.
export const ADMIN_ORIGIN = 'https://admin.logicmanse.ca';

/** The public site. The studio runs on another host, so its links to book
    pages and covers (stored as /paths) must name this origin. */
export const PUBLIC_ORIGIN = 'https://www.logicmanse.ca';

export const onPublicSite = (path: string) => (path.startsWith('/') && !path.startsWith('//') ? `${PUBLIC_ORIGIN}${path}` : path);
