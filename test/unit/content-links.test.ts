import fs from 'fs';
import path from 'path';

/**
 * Internal links inside MDX are plain hrefs rendered by `next/link` (see
 * `mdxComponents.a`), NOT next-intl's locale-aware Link — so the locale prefix
 * has to be written into the href by hand: `/blog/x` for English, `/es/blog/x`
 * for Spanish. Nothing enforced that, and Spanish posts ended up linking to
 * `/blog/<spanish-slug>`, which resolves to the English route and 404s.
 */

const LOCALES = ['en', 'es'] as const;
const COLLECTIONS = ['blog', 'compare'] as const;

const contentDir = (collection: string, locale: string) =>
  path.join(process.cwd(), 'content', collection, locale);

/** Slugs that actually exist on disk, keyed as `<collection>/<locale>`. */
const slugsOnDisk = new Map<string, Set<string>>();
for (const collection of COLLECTIONS) {
  for (const locale of LOCALES) {
    const dir = contentDir(collection, locale);
    const slugs = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((f) => f.endsWith('.mdx')).map((f) => f.replace(/\.mdx$/, ''))
      : [];
    slugsOnDisk.set(`${collection}/${locale}`, new Set(slugs));
  }
}

interface ContentLink {
  sourceLocale: string;
  sourceFile: string;
  href: string;
  collection: string;
  /** Locale the URL itself declares — `/es/blog/x` says "es", `/blog/x` says "en". */
  targetLocale: string;
  targetSlug: string;
}

// `(?<!!)` keeps image embeds out of it — `![alt](/blog/foo.webp)` is a public
// asset path, not a route, and must never be rewritten to carry a locale.
const LINK_RE = /(?<!!)\[[^\]]*\]\((\/(?:es\/)?(?:blog|compare)\/[^)\s#]+)[^)]*\)/g;

function collectLinks(): ContentLink[] {
  const links: ContentLink[] = [];
  for (const collection of COLLECTIONS) {
    for (const sourceLocale of LOCALES) {
      const dir = contentDir(collection, sourceLocale);
      if (!fs.existsSync(dir)) continue;
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.mdx'))) {
        const body = fs.readFileSync(path.join(dir, file), 'utf8');
        for (const match of body.matchAll(LINK_RE)) {
          const href = match[1];
          const segments = href.split('/').filter(Boolean);
          const targetLocale = segments[0] === 'es' ? 'es' : 'en';
          const rest = targetLocale === 'es' ? segments.slice(1) : segments;
          links.push({
            sourceLocale,
            sourceFile: `${collection}/${sourceLocale}/${file}`,
            href,
            collection: rest[0],
            targetLocale,
            targetSlug: rest.slice(1).join('/'),
          });
        }
      }
    }
  }
  return links;
}

describe('MDX internal content links', () => {
  const links = collectLinks();

  it('finds links to check (guards against the regex silently matching nothing)', () => {
    expect(links.length).toBeGreaterThan(20);
  });

  it('every internal /blog and /compare link resolves to a post that exists in the locale its URL declares', () => {
    const broken = links.filter((link) => {
      // Tag archives were removed 2026-08-12; they now 301 to /blog. Treat any
      // reintroduced link as broken rather than letting it back into content.
      if (link.targetSlug.startsWith('tags/')) return true;
      const known = slugsOnDisk.get(`${link.collection}/${link.targetLocale}`);
      return !known?.has(link.targetSlug);
    });

    expect(
      broken.map((b) => `${b.sourceFile} -> ${b.href}`).sort()
    ).toEqual([]);
  });

  it('Spanish posts do not link to unprefixed paths that resolve to the English route', () => {
    // The specific failure mode that caused the 404s: a Spanish slug written
    // without the /es prefix. `next/link` does not add it, so it 404s.
    const unprefixed = links.filter(
      (link) => link.sourceLocale === 'es' && link.targetLocale === 'en'
    );

    const spanishSlugMisses = unprefixed.filter((link) =>
      slugsOnDisk.get(`${link.collection}/es`)?.has(link.targetSlug)
    );

    expect(
      spanishSlugMisses.map((b) => `${b.sourceFile} -> ${b.href}`).sort()
    ).toEqual([]);
  });
});
