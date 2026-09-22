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

jest.mock('@/lib/api-keys/verify', () => ({ verifyApiKey: jest.fn() }))
jest.mock('@/lib/api-auth', () => ({ verifySubscriptionAccess: jest.fn() }))

const keyCheck = verifyApiKey as jest.Mock
const subCheck = verifySubscriptionAccess as jest.Mock

const PRINCIPAL = { keyId: 'abc123', ownerId: 'user-1', scopes: ['write'], environment: 'live' }

const req = (authorization?: string) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ({ headers: new Headers(authorization ? { authorization } : {}) }) as any

const KEY = `ak_live_${'a'.repeat(16)}_${'b'.repeat(43)}`

beforeEach(() => {
  jest.clearAllMocks()
  keyCheck.mockResolvedValue({ ok: true, principal: PRINCIPAL })
  subCheck.mockResolvedValue({ hasAccess: true })
})

const bodyOf = async (auth: Awaited<ReturnType<typeof authenticateApiV1>>) => {
  if (auth.ok) throw new Error('expected a failure')
  return { status: auth.response.status, json: await auth.response.json() }
}

describe('a good key', () => {
  it('passes the principal through', async () => {
    const auth = await authenticateApiV1(req(`Bearer ${KEY}`))
    expect(auth).toEqual({ ok: true, principal: PRINCIPAL })
  })

  it('accepts any casing of the Bearer scheme', async () => {
    for (const scheme of ['Bearer', 'bearer', 'BEARER']) {
      const auth = await authenticateApiV1(req(`${scheme} ${KEY}`))
      expect(auth.ok).toBe(true)
    }
    expect(keyCheck).toHaveBeenCalledWith(KEY)
  })
})

describe('authentication failures all look the same', () => {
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
    // Nothing beyond the envelope. No hint about which part was wrong.
    expect(Object.keys(json)).toEqual(['error'])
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
