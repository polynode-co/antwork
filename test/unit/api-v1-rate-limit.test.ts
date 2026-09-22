/**
 * Per-key rate limiting and the usage counter behind it.
 *
 * The properties that matter are the cost ones, and they are invisible: a
 * limiter that read the counter on every call would behave identically and
 * quietly spend a fifth of the daily Firestore free tier proving it. So the
 * read count and the write count are asserted, not just the verdict.
 */

import {
  checkApiRateLimit,
  clearApiUsageCache,
  rateLimitHeaders,
  BURST_PER_MINUTE,
  DAILY_CALL_LIMIT,
} from '@/lib/api-v1/rate-limit'

let stored: Map<string, number>
let reads = 0
let writes = 0
let failReads = false

jest.mock('@/lib/firebase-admin', () => {
  const adminDb = {
    collection: () => ({
      doc: (id: string) => ({
        get: jest.fn(async () => {
          reads += 1
          if (failReads) throw new Error('firestore unavailable')
          const count = stored.get(id)
          return { exists: count !== undefined, data: () => ({ count }) }
        }),
        set: jest.fn(async () => {
          writes += 1
          stored.set(id, (stored.get(id) ?? 0) + 1)
        }),
      }),
    }),
  }
  return {
    getAdminDb: () => adminDb,
    adminDb,
    admin: {
      firestore: {
        FieldValue: { increment: (n: number) => ({ __inc: n }) },
        Timestamp: { fromDate: (d: Date) => ({ toDate: () => d }) },
      },
    },
  }
})

/** The in-process burst limiter keeps state across tests; vary the key. */
let seq = 0
const freshKey = () => `key-${++seq}`

const flush = () => new Promise(r => setTimeout(r, 0))

beforeEach(() => {
  stored = new Map()
  reads = 0
  writes = 0
  failReads = false
  clearApiUsageCache()
})

describe('the cost shape', () => {
  it('reads once and writes once for the first call', async () => {
    await checkApiRateLimit(freshKey())
    await flush()

    expect(reads).toBe(1)
    expect(writes).toBe(1)
  })

  it('writes per call but does not read again inside the cache window', async () => {
    const key = freshKey()
    for (let i = 0; i < 5; i++) await checkApiRateLimit(key)
    await flush()

    // One read, five increments. The alternative — a read per call — is what
    // makes a Firestore counter too expensive to use here.
    expect(reads).toBe(1)
    expect(writes).toBe(5)
  })

  it('counts the calls it allows, not the ones it refuses', async () => {
    const key = freshKey()
    stored.set(`${key}_${new Date().toISOString().slice(0, 10)}`, DAILY_CALL_LIMIT)

    const verdict = await checkApiRateLimit(key)
    await flush()

    expect(verdict.allowed).toBe(false)
    expect(writes).toBe(0)
  })
})

describe('the daily ceiling', () => {
  it('allows a call below the limit and reports what is left', async () => {
    const key = freshKey()
    stored.set(`${key}_${new Date().toISOString().slice(0, 10)}`, 10)

    const verdict = await checkApiRateLimit(key)

    expect(verdict.allowed).toBe(true)
    expect(verdict.limit).toBe(DAILY_CALL_LIMIT)
    expect(verdict.remaining).toBe(DAILY_CALL_LIMIT - 11)
  })

  it('refuses at the limit and resets at UTC midnight', async () => {
    const key = freshKey()
    stored.set(`${key}_${new Date().toISOString().slice(0, 10)}`, DAILY_CALL_LIMIT)

    const verdict = await checkApiRateLimit(key)

    expect(verdict.allowed).toBe(false)
    expect(verdict.scope).toBe('daily')
    expect(verdict.resetAt.toISOString()).toMatch(/T00:00:00\.000Z$/)
    expect(verdict.retryAfterSeconds).toBeGreaterThan(0)
  })

  it('counts this instance\'s own calls against a stale cached total', async () => {
    // Without the local delta, an instance could serve the whole daily budget
    // inside one 60s cache window.
    const key = freshKey()
    stored.set(`${key}_${new Date().toISOString().slice(0, 10)}`, DAILY_CALL_LIMIT - 2)

    expect((await checkApiRateLimit(key)).allowed).toBe(true)
    expect((await checkApiRateLimit(key)).allowed).toBe(true)
    expect((await checkApiRateLimit(key)).allowed).toBe(false)
    expect(reads).toBe(1)
  })

  it('keeps separate budgets per key', async () => {
    const a = freshKey()
    const b = freshKey()
    stored.set(`${a}_${new Date().toISOString().slice(0, 10)}`, DAILY_CALL_LIMIT)

    expect((await checkApiRateLimit(a)).allowed).toBe(false)
    expect((await checkApiRateLimit(b)).allowed).toBe(true)
  })
})

describe('the burst ceiling', () => {
  it('refuses past the per-minute allowance without touching Firestore', async () => {
    const key = freshKey()
    for (let i = 0; i < BURST_PER_MINUTE; i++) await checkApiRateLimit(key)
    await flush()
    const before = reads

    const verdict = await checkApiRateLimit(key)

    expect(verdict.allowed).toBe(false)
    expect(verdict.scope).toBe('burst')
    expect(verdict.retryAfterSeconds).toBeGreaterThan(0)
    // The burst check is first precisely so a runaway loop costs nothing.
    expect(reads).toBe(before)
  })
})

describe('failing open on the counter', () => {
  it('serves the request when the counter cannot be read', async () => {
    // A fair-use counter must not be able to take the API down.
    failReads = true
    const verdict = await checkApiRateLimit(freshKey())

    expect(verdict.allowed).toBe(true)
  })
})

describe('headers', () => {
  it('reports limit, remaining and reset on an allowed call', async () => {
    const verdict = await checkApiRateLimit(freshKey())
    const headers = rateLimitHeaders(verdict)

    expect(headers['X-RateLimit-Limit']).toBe(String(DAILY_CALL_LIMIT))
    expect(headers['X-RateLimit-Remaining']).toBe(String(DAILY_CALL_LIMIT - 1))
    expect(headers['X-RateLimit-Reset']).toMatch(/^\d+$/)
    // Only present when the caller has to wait.
    expect(headers['Retry-After']).toBeUndefined()
  })

  it('adds Retry-After once refused', async () => {
    const key = freshKey()
    stored.set(`${key}_${new Date().toISOString().slice(0, 10)}`, DAILY_CALL_LIMIT)

    const headers = rateLimitHeaders(await checkApiRateLimit(key))
    expect(headers['Retry-After']).toMatch(/^\d+$/)
  })

  it('produces nothing for an absent verdict rather than throwing', () => {
    expect(rateLimitHeaders(undefined)).toEqual({})
  })
})
