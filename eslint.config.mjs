import { fixupConfigRules } from '@eslint/compat'
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import nextTypescript from 'eslint-config-next/typescript'

/**
 * ESLint flat config, replacing `.eslintrc.json`.
 *
 * Required, not cosmetic: Next 16 removed the `next lint` command, and
 * `eslint-config-next@16` peer-requires `eslint >= 9`, whose default format is
 * flat config. ESLint 10 drops eslintrc support entirely.
 *
 * These subpaths are imported DIRECTLY, not through `@eslint/eslintrc`'s
 * `FlatCompat`. `eslint-config-next@16` already ships native flat-config arrays
 * (`core-web-vitals` is 4 entries, `typescript` is 5). Wrapping them in
 * FlatCompat — the migration path documented for eslintrc-shaped configs — makes
 * ESLint die with "TypeError: Converting circular structure to JSON", because it
 * tries to validate an already-flat config as legacy data.
 *
 * `fixupConfigRules` is for ESLint 10, not eslintrc. `eslint-config-next@16.3`
 * still bundles eslint-plugin-react, -import and -jsx-a11y, whose latest
 * releases cap their peer at ESLint 9 and call context methods ESLint 10
 * removed (`context.getFilename`), so linting died loading
 * `react/display-name`. The shim restores those methods on the plugins' rules
 * without re-validating the flat arrays. Verified when adopted: identical
 * per-rule results to ESLint 9 over `src` and `packages/cli/src`. Drop it once
 * eslint-config-next ships plugins that support ESLint 10.
 */
export default fixupConfigRules([
  {
    // Flat config carries no implicit ignores beyond node_modules, so what
    // `.eslintignore` used to cover has to be stated. Build output and vendored
    // bundles are not ours to lint, and linting them is slow enough to look like
    // a hang.
    ignores: [
      '.next/**',
      'out/**',
      'build/**',
      'next-env.d.ts',
      'coverage/**',
      'agent-service/**',
      'public/**',
      '**/dist/**',
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    /**
     * React Compiler rules: WARN, not error — deliberately, and temporarily.
     *
     * `eslint-config-next@16` pulls in eslint-plugin-react-hooks v6, whose
     * React-Compiler-powered rules are new and enabled as errors. They fire 114
     * times across `src/` on code that has shipped and works — 60 of them
     * `set-state-in-effect` alone.
     *
     * These are real signals worth acting on, but fixing them changes runtime
     * behaviour (when state settles, what memoizes, how refs are read). Doing
     * that inside a framework upgrade would mix a mechanical version bump with a
     * behavioural refactor, and make a bisect useless if something regressed.
     *
     * So: visible as warnings, not blocking the build, cleaned up as its own
     * piece of work. Promote each back to `error` as it reaches zero.
     */
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/static-components': 'warn',
    },
  },
  {
    /**
     * Internal links go through the locale-aware `Link` from `@/i18n/routing`.
     * A plain `next/link` to `/home` on an `/es` page is a 307 from the locale
     * proxy, and Next replays a redirected RSC prefetch: one open "workspace not
     * found" tab requested /home about 6 times a second (#3575). A hand-built
     * `/${locale}/…` href is the same redirect in English (`/en/…`).
     *
     * Exempt: the root 404, which renders outside `[locale]` and has no locale
     * to read, and blog MDX, whose hrefs come from the content.
     */
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/layout/not-found-page.tsx', 'src/components/blog/mdx-components.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'next/link',
              importNames: ['default'],
              message: "Use `Link` from '@/i18n/routing': a plain next/link href is redirected by the locale proxy on /es pages, and Next replays a redirected prefetch (#3575).",
            },
          ],
        },
      ],
    },
  },
  {
    // A Node CLI, not a React app: the Next rule sets above assume JSX and an
    // app/ or pages/ tree, and fire spuriously on plain Node modules.
    files: ['packages/cli/src/**/*.ts'],
    rules: {
      '@next/next/no-html-link-for-pages': 'off',
      '@next/next/no-img-element': 'off',
    },
  },
])
