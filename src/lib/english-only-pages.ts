// Public pages written in English only. Every other page under
// `src/app/[locale]/(public)/` ships both locales; these do not, so:
//   - the sitemap lists their English URL only (`next-sitemap.config.js`
//     reads the array below out of this file's text);
//   - their metadata carries no hreflang set (`generatePageMetadata`'s
//     `englishOnly`);
//   - `/es/<page>` redirects to the Spanish `/socials` hub, the nearest page
//     that exists in Spanish (the page's own route does it);
//   - an unprefixed request from a Spanish cookie or browser is served in
//     English instead of being redirected to that `/es/` URL
//     (`englishOnlyPageRewrite`, wired into `src/proxy.ts` the way
//     `englishOnlyBlogRewrite` is for English-only posts).
// Keep each entry a quoted literal on its own: the sitemap config parses them.

export const ENGLISH_ONLY_PAGES: readonly string[] = [
  '/socials/all-at-once',
]

const PAGES = new Set(ENGLISH_ONLY_PAGES)

/**
 * The internal path to rewrite an unprefixed English-only page to, or null
 * when locale routing should handle the request as usual.
 */
export function englishOnlyPageRewrite(pathname: string): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  return PAGES.has(path) ? `/en${path}` : null
}
