// Jest setup file
// This file runs before each test file

// Mock environment variables for testing
process.env.NODE_ENV = 'test'
process.env.NEXT_PUBLIC_ENV = 'dev'

// The holiday sale (src/lib/billing/holiday-offer.ts) is a dated window in
// plans.json, so every suite that opens a yearly checkout or reads a plans
// summary would change its answer with the calendar. Off by default here; the
// tests of the sale turn it on with their own window.
process.env.HOLIDAY_OFFER = '{"enabled":false}'

// The access lists (internal and tester accounts) come from env in the app
// (src/lib/access-lists.ts). Tests read fake ones, never the real lists.
process.env.ACCESS_LISTS = Buffer.from(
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

// No unit test reaches real Cloud Storage. An unmocked `getAdminStorage()`
// call used to pass locally (stale ADC fails in seconds) and hang past the
// 30 s timeout in Cloud Build, where the metadata server hands out real
// credentials: #3602's existence check in `mediaOutsideWorkspace` hung the
// build that way (#3621). Pointing STORAGE_EMULATOR_HOST at a
// dead port is no fence: the client retries ECONNREFUSED for ~15 s.
//
// So `getStorage()` (the one import src/ makes, in `@/lib/firebase-admin`)
// answers a stand-in: any call chain on it (`bucket().file().exists()`,
// `.save()`, ...) rejects the moment it is awaited, naming the fix. Code that
// fails open on a storage error still does, instantly. A test that mocks
// `@/lib/firebase-admin` or `firebase-admin/storage` itself overrides this.
// E2E runs against real services, so it keeps the real client.
//
// Firestore gets the same stand-in, for the same reason. With credentials on
// the machine an unmocked `getAdminDb()` read real Firestore; without them
// (GitHub Actions) the client's credential lookup rejected outside any
// `await`, so a route that already failed open on the read still failed its
// test with "Could not load the default credentials". TikTok's last-settings
// read and the referral and partner credits on a paid invoice did that.
// `FieldValue`, `Timestamp` and the rest stay real; only `getFirestore()` is
// stood in for. A test that mocks `@/lib/firebase-admin` or
// `firebase-admin/firestore` itself overrides this.
if (process.env.RUN_E2E_TESTS !== 'true') {
  // The real module with one export replaced. It copies property descriptors,
  // not values: `{ ...actual }` reads every getter, and firebase-admin/firestore
  // re-exports `v1` and `GrpcStatus` as lazy getters that load the generated
  // gRPC clients. Spread, they loaded in every suite that touches Firestore and
  // again after every `jest.resetModules()`, which added about a gigabyte to an
  // in-band run: enough to stall the 2-vCPU build machine, where tsc, eslint,
  // knip and `next build` run next to the tests.
  const mockReplacingExport = (actual, name, value) =>
    Object.defineProperties({}, {
      ...Object.getOwnPropertyDescriptors(actual),
      [name]: { value, enumerable: true },
    })
  jest.mock('firebase-admin/storage', () => {
    const offline = () =>
      new Proxy(function () {}, {
        get: (_target, prop) =>
          prop === 'then'
            ? (resolve, reject) =>
                Promise.reject(
                  new Error(
                    'Unit tests may not reach Cloud Storage: mock getAdminStorage (@/lib/firebase-admin) in this test.'
                  )
                ).then(resolve, reject)
            : offline(),
        apply: () => offline(),
      })
    return mockReplacingExport(jest.requireActual('firebase-admin/storage'), 'getStorage', () => offline())
  })
  jest.mock('firebase-admin/firestore', () => {
    const offline = () =>
      new Proxy(function () {}, {
        get: (_target, prop) =>
          prop === 'then'
            ? (resolve, reject) =>
                Promise.reject(
                  new Error('Unit tests may not reach Firestore: mock getAdminDb (@/lib/firebase-admin) in this test.')
                ).then(resolve, reject)
            : offline(),
        apply: () => offline(),
      })
    return mockReplacingExport(jest.requireActual('firebase-admin/firestore'), 'getFirestore', () => offline())
  })
}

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
