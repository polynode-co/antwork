// Jest setup file
// This file runs before each test file

// Mock environment variables for testing
process.env.NODE_ENV = 'test'
process.env.NEXT_PUBLIC_ENV = 'dev'

// The access lists (internal and tester accounts) come from env in the app
// (src/lib/access-lists.ts). Tests read fake ones, never the real lists.
process.env.NEXT_PUBLIC_ACCESS_LISTS = Buffer.from(
  JSON.stringify(require('./test/fixtures/access-lists.json'))
).toString('base64')

// `next/jest` loads .env into the test environment (see the note in
// jest.config.js), and .env is gitignored. So any test reading an env var got
// a developer's real value locally and `undefined` in Cloud Build — the suite
// was not reproducible between the two, and nothing said so.
//
// It cost a deploy: #1018's `reconnect-is-a-purchase` tests passed for everyone
// who ran them and failed the dev build with
// `URL is malformed "undefined/workspace/ws-1/connections?..."`, because
// `NextResponse.redirect` needs an absolute URL and `${process.env.APP_URL}`
// was empty. Dev only deploys when someone asks, so it sat on the branch.
//
// Stubbed here rather than per file: 142 call sites in src/ read APP_URL, so
// the next test to touch a redirect would hit exactly the same wall.
// `account-subscription-reuse.test.ts` already set this itself — that is why it
// was the one billing suite that survived CI.
//
// Set unconditionally, NOT `||`-defaulted. Falling back only when unset would
// leave a developer's real value in place locally and the stub in CI, which is
// the exact split this exists to close.
process.env.APP_URL = 'https://app.test'

// Suppress console logs during tests unless DEBUG is set
if (!process.env.DEBUG) {
  global.console = {
    ...console,
    log: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }
}

// Set test timeout
jest.setTimeout(30000)
