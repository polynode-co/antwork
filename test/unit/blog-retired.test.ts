import fs from 'fs';
import path from 'path';
import { getAllPosts } from '@/lib/blog';
import { isNoindexPost, isRetiredPost, mergedInto } from '@/lib/blog-retired';

/**
 * content/blog/retired.json is read by three places (blog listing, next.config
 * redirects, the sitemap). These checks keep it internally consistent, and keep
 * any redirect from landing on a post that has itself been retired — a chain
 * Google follows at a cost and a dead end for the reader.
 */

type LocaleRetirement = { noindex: string[]; merged: Record<string, string> };
const RETIRED = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'content', 'blog', 'retired.json'), 'utf8')
) as Record<string, LocaleRetirement | string>;
const LOCALES = ['en', 'es'] as const;

const mdxExists = (locale: string, slug: string) =>
  fs.existsSync(path.join(process.cwd(), 'content', 'blog', locale, `${slug}.mdx`));

describe('content/blog/retired.json', () => {
  for (const locale of LOCALES) {
    const entry = RETIRED[locale] as LocaleRetirement;

    it(`${locale}: every retired slug is a real post`, () => {
      for (const slug of [...entry.noindex, ...Object.keys(entry.merged)]) {
        expect({ slug, exists: mdxExists(locale, slug) }).toEqual({ slug, exists: true });
      }
    });

    it(`${locale}: every merge target exists and is itself kept`, () => {
      for (const [from, to] of Object.entries(entry.merged)) {
        expect({ from, to, exists: mdxExists(locale, to) }).toEqual({ from, to, exists: true });
        expect({ to, retired: isRetiredPost(to, locale) }).toEqual({ to, retired: false });
      }
    });

    it(`${locale}: a post is noindexed or merged, never both`, () => {
      const overlap = entry.noindex.filter((s) => s in entry.merged);
      expect(overlap).toEqual([]);
    });

    it(`${locale}: retired posts are absent from the listing`, async () => {
      const listed = new Set((await getAllPosts(locale)).map((p) => p.slug));
      for (const slug of [...entry.noindex, ...Object.keys(entry.merged)]) {
        expect(listed.has(slug)).toBe(false);
      }
      expect(listed.size).toBeGreaterThan(0);
    });
  }

  it('helpers read the file', () => {
    expect(isNoindexPost('how-to-measure-social-media-roi-a-complete-guide', 'en')).toBe(true);
    expect(mergedInto('what-is-an-mcp-server-guide-to-ai-model-context-protocol', 'en')).toBe(
      'model-context-protocol-for-social-media-claude-cursor'
    );
    expect(isRetiredPost('autonomous-ai-agents-for-social-media-management', 'en')).toBe(false);
  });

  it('no redirect in next.config.mjs lands on a retired post', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'next.config.mjs'), 'utf8');
    const destinations = [...src.matchAll(/destination:\s*'([^']*\/blog\/[^']+)'/g)].map((m) => m[1]);
    const retiredSlugs = new Set(
      LOCALES.flatMap((l) => {
        const e = RETIRED[l] as LocaleRetirement;
        return [...e.noindex, ...Object.keys(e.merged)];
      })
    );
    const offenders = destinations.filter((d) => retiredSlugs.has(d.split('/blog/')[1]));
    expect(offenders).toEqual([]);
  });
});
