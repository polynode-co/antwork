import fs from 'fs';
import path from 'path';
import en from '@/messages/en.json';
import es from '@/messages/es.json';

/**
 * Every message key a public surface reads must exist in both locales.
 *
 * `i18n-parity` compares en against es, so it passes when a key is dropped
 * from both at once — which is exactly what happens when a concurrent branch
 * rewrites `src/messages/*.json` from a stale base. This has now happened
 * three times: #964 took 28 `docsCli` keys and the CLI hero rendered four
 * empty boxes; #967 took `contact.form.rateLimited` two hours after #965 added
 * it, so a rate-limited visitor would have been shown a raw key. Each time the
 * clobbering branch was green, because nothing it touched was the thing it
 * broke.
 *
 * Neither translator fails loudly on a missing path — `createTranslator`
 * returns '' — so this test is the loud part. It covers `useTranslations` as
 * well as `createTranslator`, because the second regression was in a client
 * component and the docs-only scan could not see it.
 */

const PAGES = [
  'src/app/[locale]/(public)/docs/mcp/page.tsx',
  'src/app/[locale]/(public)/docs/mcp/auth/page.tsx',
  'src/app/[locale]/(public)/docs/mcp/tools/page.tsx',
  'src/app/[locale]/(public)/docs/mcp/troubleshooting/page.tsx',
  'src/app/[locale]/(public)/docs/cli/page.tsx',
  'src/app/[locale]/(public)/docs/platforms/page.tsx',
  'src/app/[locale]/(public)/docs/limits/page.tsx',
  'src/app/[locale]/(public)/docs/zapier/page.tsx',
  'src/components/contact/contact-form.tsx',
];

/** Files that read fewer keys than the docs pages, so the scan-sanity floor
 *  below would fail them for no reason. `/docs/mcp/troubleshooting` renders one
 *  array of items through a loop, so almost all of its content is one key. */
const SMALL_SURFACES = new Set([
  'src/components/contact/contact-form.tsx',
  'src/app/[locale]/(public)/docs/mcp/troubleshooting/page.tsx',
  // The docs layout builds the breadcrumb and previous/next itself now, so the
  // tool reference reads only its own title, lede and catalogue strings.
  'src/app/[locale]/(public)/docs/mcp/tools/page.tsx',
]);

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
  // One blurb per platform, keyed off the rules file rather than this list —
  // see `docs-platform-coverage.test.ts`, which fails if the two disagree.
  // One entry per post status, iterated from a literal tuple in the page.
  'docsLimits.lifecycle.status': ['draft', 'scheduled', 'published', 'failed'],
  'docsPlatforms.platform.blurb': [
    'x',
    'linkedin',
    'facebook',
    'instagram',
    'threads',
    'youtube',
    'tiktok',
    'pinterest',
  ],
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
    ...source.matchAll(/useTranslations\(\s*'([A-Za-z0-9_.]+)'\s*\)/g),
  ].map((m) => m[1]);
  if (found.length === 0) throw new Error('no translator namespace found');
  return [...new Set(found)];
}

describe('public message keys', () => {
  const locales = { en, es };

  for (const page of PAGES) {
    describe(page, () => {
      const source = fs.readFileSync(path.join(process.cwd(), page), 'utf8');
      const namespaces = namespacesOf(source);
      const keys = literalKeys(source);

      it('reads keys the scan can still see', () => {
        // Guards the guard: a refactor that changes how keys are written would
        // otherwise leave this file passing while checking nothing.
        expect(keys.length).toBeGreaterThan(SMALL_SURFACES.has(page) ? 8 : 12);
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
