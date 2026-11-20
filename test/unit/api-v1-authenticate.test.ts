/**
 * The `/api/v1/*` guard.
 *
 * Two things are being held here. Every authentication failure answers the
 * same 401 with the same shape, so a caller cannot learn from the response
 * whether a key ID exists, whether a secret was close, or which environment it
 * belonged to. And the subscription check is the SAME function the app routes
 * use, because a lapsed card has to close the API door exactly as it closes
 * the app door — two implementations is how those drift and one keeps serving
 * an account that stopped paying.
 */

import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { verifyApiKey } from '@/lib/api-keys/verify'
import { verifySubscriptionAccess } from '@/lib/api-auth'
import { burstLimitMessage, checkApiRateLimit } from '@/lib/api-v1/rate-limit'

jest.mock('@/lib/api-keys/verify', () => ({ verifyApiKey: jest.fn() }))
jest.mock('@/lib/api-auth', () => ({ verifySubscriptionAccess: jest.fn() }))
jest.mock('@/lib/api-v1/rate-limit', () => ({
  ...jest.requireActual('@/lib/api-v1/rate-limit'),
  checkApiRateLimit: jest.fn(),
}))

const keyCheck = verifyApiKey as jest.Mock
const subCheck = verifySubscriptionAccess as jest.Mock
const limiter = checkApiRateLimit as jest.Mock

const ALLOWED = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-09-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}

const PRINCIPAL = { keyId: 'abc123', ownerId: 'user-1', scopes: ['write'], environment: 'live' }

const req = (authorization?: string) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ({ headers: new Headers(authorization ? { authorization } : {}) }) as any

const KEY = `ak_live_${'a'.repeat(16)}_${'b'.repeat(43)}`

beforeEach(() => {
  jest.clearAllMocks()
  keyCheck.mockResolvedValue({ ok: true, principal: PRINCIPAL })
  subCheck.mockResolvedValue({ hasAccess: true })
  limiter.mockResolvedValue(ALLOWED)
})

const bodyOf = async (auth: Awaited<ReturnType<typeof authenticateApiV1>>) => {
  if (auth.ok) throw new Error('expected a failure')
  return { status: auth.response.status, json: await auth.response.json() }
}

describe('a good key', () => {
  it('passes the principal through', async () => {
    const auth = await authenticateApiV1(req(`Bearer ${KEY}`))
    expect(auth).toEqual({ ok: true, principal: PRINCIPAL, rateLimit: ALLOWED })
  })

  it('accepts any casing of the Bearer scheme', async () => {
    for (const scheme of ['Bearer', 'bearer', 'BEARER']) {
      const auth = await authenticateApiV1(req(`${scheme} ${KEY}`))
      expect(auth.ok).toBe(true)
    }
    expect(keyCheck).toHaveBeenCalledWith(KEY)
  })
})

describe('authentication failures share one envelope', () => {
  it.each([
    ['missing', 'api_key_missing'],
    ['malformed', 'api_key_malformed'],
    ['unknown', 'api_key_unknown'],
    ['revoked', 'api_key_revoked'],
  ])('%s answers 401 with an authentication_error envelope', async (reason, code) => {
    keyCheck.mockResolvedValue({ ok: false, reason })

    const { status, json } = await bodyOf(await authenticateApiV1(req('Bearer whatever')))

    expect(status).toBe(401)
    expect(json.error.type).toBe('authentication_error')
    expect(json.error.code).toBe(code)
    expect(typeof json.error.message).toBe('string')
    // Nothing beyond the envelope.
    expect(Object.keys(json)).toEqual(['error'])
  })

  it('tells the caller a revoked key was revoked, on purpose', async () => {
    // The one failure that does confirm the ID existed. The ID half is
    // public, and the alternative is an integrator debugging "Invalid API
    // key." against a key they can see in their settings.
    keyCheck.mockResolvedValue({ ok: false, reason: 'revoked' })
    const revoked = (await bodyOf(await authenticateApiV1(req('Bearer whatever')))).json

    keyCheck.mockResolvedValue({ ok: false, reason: 'unknown' })
    const unknown = (await bodyOf(await authenticateApiV1(req('Bearer whatever')))).json

    expect(revoked.error.message).not.toBe(unknown.error.message)
    expect(revoked.error.message).toMatch(/revoked/i)
  })

  it('does not consult the subscription when the key is bad', async () => {
    keyCheck.mockResolvedValue({ ok: false, reason: 'unknown' })
    await authenticateApiV1(req('Bearer whatever'))
    expect(subCheck).not.toHaveBeenCalled()
  })

  it('treats an absent header as a missing key', async () => {
    keyCheck.mockResolvedValue({ ok: false, reason: 'missing' })
    const { status } = await bodyOf(await authenticateApiV1(req()))
    expect(status).toBe(401)
    expect(keyCheck).toHaveBeenCalledWith(null)
  })
})

describe('scope', () => {
  it('403s when the key lacks the scope the route asked for', async () => {
    const { status, json } = await bodyOf(
      await authenticateApiV1(req(`Bearer ${KEY}`), { scope: 'publish' }),
    )

    expect(status).toBe(403)
    expect(json.error.type).toBe('permission_error')
    expect(json.error.code).toBe('insufficient_scope')
  })

  it('allows an implied scope', async () => {
    // The key holds `write`, which implies `read`.
    const auth = await authenticateApiV1(req(`Bearer ${KEY}`), { scope: 'read' })
    expect(auth.ok).toBe(true)
  })

  it('checks scope before billing, so a wrong-scope call is not also a billing read', async () => {
    await authenticateApiV1(req(`Bearer ${KEY}`), { scope: 'publish' })
    expect(subCheck).not.toHaveBeenCalled()
  })
})

describe('subscription', () => {
  it('403s when the account behind the key is not active', async () => {
    subCheck.mockResolvedValue({ hasAccess: false, reason: 'Subscription status: canceled' })

    const { status, json } = await bodyOf(await authenticateApiV1(req(`Bearer ${KEY}`)))

    expect(status).toBe(403)
    expect(json.error.type).toBe('permission_error')
    expect(json.error.code).toBe('subscription_inactive')
    // The internal reason string stays internal.
    expect(JSON.stringify(json)).not.toContain('canceled')
  })

  it('checks the key owner, not the caller', async () => {
    await authenticateApiV1(req(`Bearer ${KEY}`))
    expect(subCheck).toHaveBeenCalledWith('user-1')
  })
})

describe('rate limiting', () => {
  it('429s with the envelope and the standard headers', async () => {
    limiter.mockResolvedValue({
      allowed: false, limit: 120, remaining: 0,
      resetAt: new Date('2026-09-22T10:01:00Z'), retryAfterSeconds: 42, scope: 'burst',
    })

    const auth = await authenticateApiV1(req(`Bearer ${KEY}`))
    if (auth.ok) throw new Error('expected a refusal')

    expect(auth.response.status).toBe(429)
    expect((await auth.response.json()).error).toMatchObject({
      type: 'rate_limit_error',
      code: 'rate_limit_burst',
    })
    expect(auth.response.headers.get('Retry-After')).toBe('42')
    expect(auth.response.headers.get('X-RateLimit-Remaining')).toBe('0')
  })

  it('says how long to wait in the body of the per-minute 429, the same number as Retry-After (#3095)', async () => {
    // Scripts and AI-written loops read the body, not the headers, and keep
    // calling at the same rate through refusals that only set the header.
    limiter.mockResolvedValue({
      allowed: false, limit: 120, remaining: 0,
      resetAt: new Date('2026-09-22T10:01:00Z'), retryAfterSeconds: 42, scope: 'burst',
    })

    const auth = await authenticateApiV1(req(`Bearer ${KEY}`))
    if (auth.ok) throw new Error('expected a refusal')
    const { message } = (await auth.response.json()).error
    const header = auth.response.headers.get('Retry-After')
    expect(header).toBe('42')
    expect(message).toBe(
      'Too many requests. This key allows 120 per minute; retry in 42 seconds (also in the `Retry-After` header). ' +
        // The way out as well as the wait (#3096): a caller sending one request per post.
        'If you send one request per post, use a batch endpoint instead: it takes many posts and counts as one request (https://antwork.io/docs/api/batch).',
    )
    expect(message).toContain(`retry in ${header} seconds`)
  })

  it('never tells a caller to retry in 0 seconds, and says "1 second" in the singular', async () => {
    expect(burstLimitMessage({ limit: 120, retryAfterSeconds: 1 })).toContain('retry in 1 second (')
    expect(burstLimitMessage({ limit: 120, retryAfterSeconds: 0 })).toContain('retry in 1 second (')
    expect(burstLimitMessage({ limit: 120, retryAfterSeconds: 12.2 })).toContain('retry in 13 seconds (')
  })

  it('leaves the daily 429 naming its reset time, as before', async () => {
    limiter.mockResolvedValue({
      allowed: false, limit: 10000, remaining: 0,
      resetAt: new Date('2026-09-23T00:00:00Z'), retryAfterSeconds: 3600, scope: 'daily',
    })
    const auth = await authenticateApiV1(req(`Bearer ${KEY}`))
    if (auth.ok) throw new Error('expected a refusal')
    expect((await auth.response.json()).error.message).toBe(
      'Daily request limit reached. This key allows 10000 per day, resetting at 2026-09-23T00:00:00.000Z.',
    )
    expect(auth.response.headers.get('Retry-After')).toBe('3600')
  })

  it('names the daily ceiling separately from the burst one', async () => {
    limiter.mockResolvedValue({
      allowed: false, limit: 10000, remaining: 0,
      resetAt: new Date('2026-09-23T00:00:00Z'), retryAfterSeconds: 3600, scope: 'daily',
    })

    const auth = await authenticateApiV1(req(`Bearer ${KEY}`))
    if (auth.ok) throw new Error('expected a refusal')
    expect((await auth.response.json()).error.code).toBe('rate_limit_daily')
  })

  it('does not count a request that failed authentication', async () => {
    // A bad key did no work; charging it against the budget would let anyone
    // exhaust a stranger's allowance by guessing at their key id.
    keyCheck.mockResolvedValue({ ok: false, reason: 'unknown' })
    await authenticateApiV1(req('Bearer nope'))
    expect(limiter).not.toHaveBeenCalled()
  })

  it('does not count a request refused for an inactive subscription', async () => {
    subCheck.mockResolvedValue({ hasAccess: false })
    await authenticateApiV1(req(`Bearer ${KEY}`))
    expect(limiter).not.toHaveBeenCalled()
  })
})
