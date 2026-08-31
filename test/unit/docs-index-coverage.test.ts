/**
 * Every docs page is reachable from `/docs`.
 *
 * This index exists because `/docs` itself once 404'd while two pages lived
 * beneath it, and the file's own docblock lists three other times this repo
 * shipped a cluster outside its own link graph: the eight `/docs/mcp/<client>`
 * URLs that 404'd for the life of the welcome emails, the 119 `/blog/tags/*`
 * archives, and `/automate/<client>/<platform>` entirely.
 *
 * The index fixed the parent. It did not fix the recurrence — a fourth page
 * added under `/docs/` still reaches nobody until someone remembers this card
 * list, and nothing fails when they don't. This is that failure.
 *
 * Scoped to top-level `/docs/*` on purpose. `/docs/mcp/[client]` is reached
 * from the client grid inside `/docs/mcp`, which is the right place for it;
 * putting eight client cards on the index would bury the three surfaces.
 */

import fs from 'fs';
import path from 'path';

const DOCS_DIR = path.join(process.cwd(), 'src/app/[locale]/(public)/docs');
/**
 * The card list moved out of `docs/page.tsx` into `src/lib/docs-surfaces.ts`
 * when the section rail started reading it too — one list, two renderers. The
 * assertions are unchanged in substance: a directory under `docs/` with no
 * entry fails, and an entry with no directory fails.
 */
const INDEX = path.join(process.cwd(), 'src/lib/docs-surfaces.ts');

/** Top-level docs routes: a directory holding its own page.tsx. */
function topLevelDocsRoutes(): string[] {
  return fs
    .readdirSync(DOCS_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('['))
    .filter((e) => fs.existsSync(path.join(DOCS_DIR, e.name, 'page.tsx')))
    .map((e) => `/docs/${e.name}`)
    .sort();
}

describe('/docs links to every page beneath it', () => {
  const source = fs.readFileSync(INDEX, 'utf8');

  it('finds the routes it is meant to be checking', () => {
    // Vacuity guard: a glob that silently matches nothing would make every
    // assertion below pass on an empty set.
    expect(topLevelDocsRoutes().length).toBeGreaterThanOrEqual(3);
  });

  it.each(topLevelDocsRoutes())('has a card for %s', (route) => {
    expect(source).toContain(`href: '${route}'`);
  });

  it('points at nothing that does not exist', () => {
    // The other direction: a card left behind after a page is deleted sends
    // readers to a 404 from the one page whose job is to prevent that.
    const linked = [...source.matchAll(/href: '(\/docs\/[a-z-]+)'/g)].map((m) => m[1]);
    expect(linked.sort()).toEqual(topLevelDocsRoutes());
  });

  it('names and describes each surface in both locales', () => {
    // The cards read `docsIndex.surfaces.<key>.*`, and `createTranslator`
    // returns '' for a missing key — so an unnamed card renders as an empty
    // heading rather than an error.
    const keys = [...source.matchAll(/key: '([a-z]+)'/g)].map((m) => m[1]);
    expect(keys.length).toBe(topLevelDocsRoutes().length);

    for (const locale of ['en', 'es'] as const) {
      const messages = require(`@/messages/${locale}.json`) as {
        docsIndex: { surfaces: Record<string, { name: string; lede: string; meta: string }> };
      };
      for (const key of keys) {
        const surface = messages.docsIndex.surfaces[key];
        expect(surface).toBeDefined();
        for (const field of ['name', 'lede', 'meta'] as const) {
          expect(typeof surface[field]).toBe('string');
          expect(surface[field].length).toBeGreaterThan(0);
        }
      }
    }
  });
});
