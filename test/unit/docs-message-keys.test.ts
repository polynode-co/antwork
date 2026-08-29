import fs from 'fs';
import path from 'path';
import en from '@/messages/en.json';
import es from '@/messages/es.json';

/**
 * Every message key a docs page reads must exist in both locales.
 *
 * `i18n-parity` compares en against es, so it passes when a key is dropped
 * from both at once — which is exactly what happens when a concurrent branch
 * rewrites `src/messages/*.json` from a stale base. #964 did that and took 28
 * `docsCli` keys with it; the CLI hero rendered four boxes with nothing in
 * them, and nothing in the gate noticed.
 *
 * `createTranslator` returns '' for a missing path rather than throwing, so
 * the page cannot fail loudly on its own. This test is the loud part.
 */

const PAGES = [
  'src/app/[locale]/(public)/docs/mcp/page.tsx',
  'src/app/[locale]/(public)/docs/mcp/[client]/page.tsx',
  'src/app/[locale]/(public)/docs/cli/page.tsx',
];

/**
 * Keys built by interpolation, which the literal scan below cannot see.
 * Each entry is expanded against the ids the page iterates.
 */
const DYNAMIC_KEYS: Record<string, string[]> = {
  'docsMcp.tools.categories': [
    'identity',
    'social',
    'postsRead',
    'postsWrite',
    'publishing',
    'analytics',
    'media',
  ].flatMap((id) => [`${id}.title`, `${id}.tab`, `${id}.rows`]),
};

function resolve(messages: unknown, dotted: string): unknown {
  let cur: unknown = messages;
  for (const part of dotted.split('.')) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

/** `t('a.b')` and `t.raw('a.b')` — single-quoted literals only, which is what
 *  the docs pages use. A template literal is dynamic and belongs above. */
function literalKeys(source: string): string[] {
  const found = new Set<string>();
  for (const m of source.matchAll(/\bt(?:\.raw)?\(\s*'([A-Za-z0-9_.]+)'/g)) {
    found.add(m[1]);
  }
  return [...found];
}

/**
 * Every namespace the file translates under. Each page has two: the `.meta`
 * one inside `generateMetadata` and the page's own.
 *
 * A key is required to resolve under at least one of them rather than under
 * the lexically-scoped one, because pinning each call site to its translator
 * means parsing the file. The weaker check still fails on the bug it exists
 * for — a key that is gone from the catalogue entirely.
 */
function namespacesOf(source: string): string[] {
  const found = [
    ...source.matchAll(/createTranslator\(\s*messages\s*,\s*'([A-Za-z0-9_.]+)'\s*\)/g),
  ].map((m) => m[1]);
  if (found.length === 0) throw new Error('no createTranslator namespace found');
  return [...new Set(found)];
}

describe('docs message keys', () => {
  const locales = { en, es };

  for (const page of PAGES) {
    describe(page, () => {
      const source = fs.readFileSync(path.join(process.cwd(), page), 'utf8');
      const namespaces = namespacesOf(source);
      const keys = literalKeys(source);

      it('reads at least a dozen keys (the scan still matches this file)', () => {
        expect(keys.length).toBeGreaterThan(12);
      });

      for (const [locale, messages] of Object.entries(locales)) {
        it(`resolves every key it reads in ${locale}`, () => {
          const missing = keys.filter((key) =>
            namespaces.every((ns) => {
              const value = resolve(messages, `${ns}.${key}`);
              return value === undefined || value === '';
            }),
          );
          expect(missing).toEqual([]);
        });
      }
    });
  }

  for (const [prefix, suffixes] of Object.entries(DYNAMIC_KEYS)) {
    for (const [locale, messages] of Object.entries(locales)) {
      it(`resolves the interpolated ${prefix} keys in ${locale}`, () => {
        const missing = suffixes
          .map((s) => `${prefix}.${s}`)
          .filter((dotted) => {
            const value = resolve(messages, dotted);
            return value === undefined || value === '';
          });
        expect(missing).toEqual([]);
      });
    }
  }
});
