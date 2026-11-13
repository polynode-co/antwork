/**
 * The published version of the `antwork` CLI, for the docs page's header chip.
 *
 * Mirrored here rather than imported from `packages/cli/package.json`, which is
 * what the page did until it broke every image build: `.dockerignore` excludes
 * `packages`, so the import resolves locally and in the verify step — both of
 * which run in the repo checkout — and is missing in the only place that
 * matters. Turbopack cannot resolve it, `build-app` exits 1, and dev and prd
 * both stop at the build with no deploy.
 *
 * `test/unit/cli-version.test.ts` reads the real package.json and fails if this
 * drifts, so the copy cannot go stale unnoticed.
 *
 * Bump all three together (this file, `packages/cli/package.json` and
 * `CLIENT_VERSION` in `packages/cli/src/config.ts`) in the same change that
 * publishes to npm, so the chip never names a version `npm install` cannot get.
 */
export const CLI_VERSION = '0.2.0'
