import fs from 'fs';
import path from 'path';
import { AUTOMATION_LEAF_PAGES, automationSlug } from '@/lib/automation-pages';
import { sitemapLocs } from '../utils/sitemap-locs';

/**
 * What next-sitemap would emit in production.
 *
 * Nothing asserted on the sitemap's output before: the config walks the
 * filesystem and text-parses automation-pages.ts, so a rename or a guard
 * regression could drop whole sections with every other test green. This runs
 * the real `additionalPaths` (it only exists under NEXT_PUBLIC_ENV=prd) and
 * checks the pages the SEO plan depends on are in, and retired posts are out.
 */

type RetiredLocale = { noindex: string[]; merged: Record<string, string> };

describe('sitemap output (prd)', () => {
  let locs: Set<string>;

  beforeAll(async () => {
    locs = new Set(await sitemapLocs());
  });

  it('includes the automate index, hubs and every indexable leaf in both locales', () => {
    expect(locs.has('/automate')).toBe(true);
    // claude-desktop is served at /automate/claude; the id URL only 301s.
    expect(locs.has('/automate/claude')).toBe(true);
    expect(locs.has('/automate/claude-desktop')).toBe(false);
    expect(locs.has('/automate/chatgpt')).toBe(true);
    for (const { client, platform } of AUTOMATION_LEAF_PAGES) {
      expect(locs.has(`/automate/${automationSlug(client)}/${platform}`)).toBe(true);
      expect(locs.has(`/es/automate/${automationSlug(client)}/${platform}`)).toBe(true);
    }
  });

  it('includes every compare page', () => {
    expect(locs.has('/compare')).toBe(true);
    for (const locale of ['en', 'es']) {
      const dir = path.join(process.cwd(), 'content', 'compare', locale);
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.mdx'))) {
        const slug = file.replace(/\.mdx$/, '');
        const loc = locale === 'en' ? `/compare/${slug}` : `/${locale}/compare/${slug}`;
        expect({ loc, present: locs.has(loc) }).toEqual({ loc, present: true });
      }
    }
  });

  it('includes the free tools', () => {
    for (const loc of [
      '/tools/character-counter',
      '/tools/best-time-to-post',
      '/tools/image-size-guide',
      '/tools/image-size-guide/instagram',
      '/es/tools/image-size-guide/youtube',
      '/tools/image-size-guide/twitter',
      '/tools/character-counter/twitter',
      '/es/tools/character-counter/instagram',
      '/tools/hashtag-generator',
      '/es/tools/hashtag-generator',
    ]) {
      expect({ loc, present: locs.has(loc) }).toEqual({ loc, present: true });
    }
  });

  // The build-manifest half of the sitemap is filtered by `exclude`, not by
  // additionalPaths. Four signed-in pages reached it as `/es/...` noindexed URLs
  // because the exclusion list was hand-written (#3503).
  it('excludes every signed-in (app) page and the web manifest', () => {
    const previous = process.env.NEXT_PUBLIC_ENV;
    process.env.NEXT_PUBLIC_ENV = 'prd';
    let exclude: string[] = [];
    try {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        exclude = require('../../next-sitemap.config.js').exclude;
      });
    } finally {
      process.env.NEXT_PUBLIC_ENV = previous;
    }
    const appDir = path.join(process.cwd(), 'src', 'app', '[locale]', '(app)');
    const pages = (fs.readdirSync(appDir, { recursive: true }) as string[])
      .filter((f) => f.endsWith('page.tsx'))
      .map((f) => `/${path.dirname(f)}`.replace(/\\/g, '/'));
    expect(pages.length).toBeGreaterThan(5);
    for (const page of pages) {
      const dynamic = page.indexOf('/[');
      const pattern = dynamic === -1 ? page : `${page.slice(0, dynamic)}/*`;
      for (const loc of [pattern, `/es${pattern}`]) {
        expect({ loc, excluded: exclude.includes(loc) }).toEqual({ loc, excluded: true });
      }
    }
    expect(exclude).toEqual(expect.arrayContaining(['/es/agency', '/es/testimonial', '/manifest.webmanifest']));
    // /setup is public; only its signed-in child is excluded.
    expect(exclude).not.toContain('/es/setup');
    expect(exclude).not.toContain('/setup/*');
  });

  it('includes kept blog posts and excludes retired ones', () => {
    const retired = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'content', 'blog', 'retired.json'), 'utf8')
    ) as Record<string, RetiredLocale>;
    expect(locs.has('/blog/autonomous-ai-agents-for-social-media-management')).toBe(true);
    for (const locale of ['en', 'es'] as const) {
      const prefix = locale === 'en' ? '' : `/${locale}`;
      for (const slug of [...retired[locale].noindex, ...Object.keys(retired[locale].merged)]) {
        const loc = `${prefix}/blog/${slug}`;
        expect({ loc, present: locs.has(loc) }).toEqual({ loc, present: false });
      }
    }
  });
});
