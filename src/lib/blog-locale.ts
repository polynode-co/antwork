// Blog posts have no translation pairs: each slug lives in one locale. The
// locale middleware does not know that, so a visitor whose cookie or browser
// says Spanish was redirected from `/blog/<slug>` to `/es/blog/<slug>`, which
// 404s for every English-only post (#3260). Those paths skip locale detection
// and are served in English.

// Built in next.config.mjs from content/blog/{en,es}.
const EN_ONLY_SLUGS = new Set((process.env.BLOG_EN_ONLY_SLUGS ?? '').split(',').filter(Boolean))

const UNPREFIXED_BLOG_POST = /^\/blog\/([a-z0-9-]+)\/?$/

/**
 * The internal path to rewrite an unprefixed English-only blog post to, or null
 * when locale routing should handle the request as usual.
 */
export function englishOnlyBlogRewrite(
  pathname: string,
  enOnlySlugs: ReadonlySet<string> = EN_ONLY_SLUGS
): string | null {
  const slug = UNPREFIXED_BLOG_POST.exec(pathname)?.[1]
  return slug && enOnlySlugs.has(slug) ? `/en/blog/${slug}` : null
}
