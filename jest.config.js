const nextJest = require('next/jest')

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files in your test environment
  dir: './',
})

// Add any custom config to be passed to Jest
const customJestConfig = {
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  // On the 2-vCPU build machine jest picks one worker, and with one worker it
  // runs every suite in its own process, which only grows. A memory limit
  // makes jest use a worker process even then, and replace it once it is past
  // the limit after a suite, so a leak in one suite cannot take the machine's
  // memory from tsc, eslint, knip and `next build` running next to it.
  workerIdleMemoryLimit: '1GB',
  // Fail a hang instead of waiting for the build's timeout: a run past its
  // deadline exits (test/utils/jest-run-deadline.js), and a finished run exits
  // even if a suite left a handle open.
  globalSetup: '<rootDir>/test/utils/jest-run-deadline.js',
  forceExit: true,
  testEnvironment: 'jest-environment-node',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // packages/cli compiles with `module: nodenext`, so its relative imports
    // carry `.js` extensions. Jest does not substitute `.js` -> `.ts`, so strip
    // it. Harmless for src/: Next code never writes extensions on relative
    // imports, so this pattern cannot match there.
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  testMatch: [
    '**/__tests__/**/*.[jt]s?(x)',
    '**/?(*.)+(spec|test).[jt]s?(x)',
  ],
  testPathIgnorePatterns: [
    '/node_modules/',
    '/.next/',
    // Sibling worktrees live under `.claude/worktrees/<branch>/`, INSIDE this
    // tree, so jest's glob walked into every one of them and ran that branch's
    // copy of the suite. With 44 checked out that turned `npm test` into 41,969
    // tests across 44 branches — most of them old, many legitimately failing —
    // instead of this tree's 1,827.
    //
    // The failure mode is worse than the noise: the run reports thousands of
    // failures that have nothing to do with your change, so the only safe
    // reading of a red `npm test` was to ignore it. `test:rules` already hit
    // this and it was written off as "phantom failures"; it was never phantom,
    // it was other branches.
    // ANCHORED to `<rootDir>`, and it has to be. A bare `/.claude/worktrees/`
    // also matches the worktree's OWN path — every worktree lives under that
    // directory — so it excluded everything and `npm test` from a worktree ran
    // 0 tests. Since CLAUDE.md says to work in a worktree, that would have
    // silently disabled testing exactly where the work happens.
    //
    // `<rootDir>` is the tree jest was started in, so from the main checkout
    // this excludes the nested worktrees, and from inside a worktree it
    // resolves to that worktree's own (empty) `.claude/worktrees/` and matches
    // nothing.
    '<rootDir>/.claude/worktrees/',
    // Compiled CLI output. Gitignored, but present locally after `npm run
    // cli:build`; without this jest collects the duplicates and fails on raw ESM.
    '/packages/cli/dist/',
    // The Zapier app has its own package, jest and node_modules
    // (`cd integrations/zapier && npm test`).
    '<rootDir>/integrations/',
    // E2E tests are only run when RUN_E2E_TESTS=true
    ...(process.env.RUN_E2E_TESTS === 'true' ? [] : ['/test/e2e/']),
    // Rules tests need the Firestore emulator. `npm run test:rules` starts it
    // and sets RUN_RULES_TESTS=true; a bare `npm test` skips them.
    ...(process.env.RUN_RULES_TESTS === 'true' ? [] : ['/test/rules/']),
  ],
  collectCoverageFrom: [
    'src/services/**/*.{ts,tsx}',
    'src/app/api/stripe/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/**/*.stories.{ts,tsx}',
  ],
  // Ratchet, not an aspiration. These are the current real numbers rounded down.
  // `npm run test:coverage` used to fail on every run against a 70% target that
  // nothing was close to (actual: ~13%), so the gate told you nothing. Raise
  // these as coverage improves; never lower them to make a red build pass.
  coverageThreshold: {
    global: {
      branches: 9,
      functions: 6,
      lines: 13,
      statements: 13,
    },
  },
}

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async.
//
// `jose` is ESM-only (v6) and arrives through firebase-admin 14 -> jwks-rsa, so
// any test that loads `firebase-admin/auth` needs it transformed. Node itself
// loads it fine via require(esm); only jest's CJS loader cannot. next/jest owns
// `transformIgnorePatterns`, so its first pattern is widened here rather than
// replaced. htmlparser2 12 and the dom* packages and `entities` it brings
// (nested under it too, hence each name) are ESM-only for the same reason.
const esmOnly = 'jose|htmlparser2|domhandler|domutils|domelementtype|dom-serializer|entities'
module.exports = async () => {
  const config = await createJestConfig(customJestConfig)()
  // E2E reaches real Google APIs through firebase-admin 14, whose gaxios
  // loads `node-fetch` with a dynamic `import()` that jest's CJS loader
  // refuses ("Unexpected Gaxios Error" on every Firestore call). Transforming
  // gaxios turns that into a require, and the shim answers it with Node's own
  // fetch. Unit tests never call Google, so they are left as they were.
  const e2e = process.env.RUN_E2E_TESTS === 'true'
  config.transformIgnorePatterns = config.transformIgnorePatterns.map((pattern) =>
    pattern.startsWith('/node_modules/(?!.pnpm)(?!(')
      // gaxios also sits nested (google-auth-library/node_modules/gaxios), so
      // e2e also skips any path with a gaxios directory further down.
      ? pattern.replace('(?!(', e2e ? `(?!.*/node_modules/gaxios/)(?!(${esmOnly}|gaxios|` : `(?!(${esmOnly}|`)
      : pattern
  )
  if (e2e) config.moduleNameMapper = { '^node-fetch$': '<rootDir>/test/utils/node-fetch-shim.js', ...config.moduleNameMapper }
  return config
}
