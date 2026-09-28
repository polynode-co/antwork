// Blog posts taken out of search. The list lives in content/blog/retired.json so
// next.config.mjs (the merge 301s) and next-sitemap.config.js (the exclusion)
// read the same one this module does — three copies would drift, and a post that
// is noindexed here but still in the sitemap is a contradiction Google reports.
import retired from '../../content/blog/retired.json';

type LocaleRetirement = { noindex: string[]; merged: Record<string, string> };

function forLocale(locale: string): LocaleRetirement {
  const entry = (retired as unknown as Record<string, LocaleRetirement | string>)[locale];
  return typeof entry === 'object' ? entry : { noindex: [], merged: {} };
}

/** Still served, but robots noindex and absent from /blog, related posts and the sitemap. */
export function isNoindexPost(slug: string, locale: string): boolean {
  return forLocale(locale).noindex.includes(slug);
}

/** The post this one 301s to, if it was merged. */
export function mergedInto(slug: string, locale: string): string | undefined {
  return forLocale(locale).merged[slug];
}

/** Hidden from every listing: noindexed or merged away. */
export function isRetiredPost(slug: string, locale: string): boolean {
  return isNoindexPost(slug, locale) || mergedInto(slug, locale) !== undefined;
}
