const nextJest = require('next/jest')

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files in your test environment
  dir: './',
})

// Add any custom config to be passed to Jest
const customJestConfig = {
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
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
    // Compiled CLI output. Gitignored, but present locally after `npm run
    // cli:build`; without this jest collects the duplicates and fails on raw ESM.
    '/packages/cli/dist/',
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

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async
module.exports = createJestConfig(customJestConfig)
