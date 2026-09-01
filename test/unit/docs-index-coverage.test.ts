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

/**
 * Every docs route: any directory under `docs/` holding its own page.tsx, at
 * any depth.
 *
 * It walked one level until `/docs/mcp` was split into four pages. A one-level
 * walk would have found `/docs/mcp` and missed its three children entirely —
 * the exact orphan-cluster shape this file's docblock lists happening four
 * times, reintroduced by the test meant to prevent it.
 */
function docsRoutes(dir: string = DOCS_DIR, prefix = '/docs'): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('[')) continue;
    const child = path.join(dir, e.name);
    const route = `${prefix}/${e.name}`;
    if (fs.existsSync(path.join(child, 'page.tsx'))) out.push(route);
    out.push(...docsRoutes(child, route));
  }
  return out.sort();
}

describe('/docs links to every page beneath it', () => {
  const source = fs.readFileSync(INDEX, 'utf8');

  it('finds the routes it is meant to be checking', () => {
    // Vacuity guard: a glob that silently matches nothing would make every
    // assertion below pass on an empty set.
    expect(docsRoutes().length).toBeGreaterThanOrEqual(3);
  });

  it.each(docsRoutes())('is in the nav for %s', (route) => {
    expect(source).toContain(`href: '${route}'`);
  });

  it('points at nothing that does not exist', () => {
    // The other direction: an entry left behind after a page is deleted sends
    // readers to a 404 from the one list whose job is to prevent that.
    // `/docs` itself is excluded — it is the index, which has no directory.
    const linked = [
      ...new Set([...source.matchAll(/href: '(\/docs(?:\/[a-z-]+)+)'/g)].map((m) => m[1])),
    ];
    expect(linked.sort()).toEqual(docsRoutes());
  });

  it('names and describes each surface in both locales', () => {
    // The cards read `docsIndex.surfaces.<key>.*`, and `createTranslator`
    // returns '' for a missing key — so an unnamed card renders as an empty
    // heading rather than an error. Cards need all three fields; a sidebar row
    // needs only a name, so the child keys are checked separately below.
    // A card is an entry that carries an icon — the index renders those. The
    // nested children and the reading-order entries have a key and no icon,
    // and need only a name.
    const cardKeys = [...source.matchAll(/key: '([a-zA-Z]+)',\s*icon:/g)].map((m) => m[1]);
    expect(cardKeys.length).toBeGreaterThanOrEqual(4);

    for (const locale of ['en', 'es'] as const) {
      const messages = require(`@/messages/${locale}.json`) as {
        docsIndex: { surfaces: Record<string, { name: string; lede: string; meta: string }> };
      };
      for (const key of cardKeys) {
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
