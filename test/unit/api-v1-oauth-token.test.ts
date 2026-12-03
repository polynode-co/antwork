/**
 * OAuth access tokens on `/api/v1` (partner apps that sign users in).
 *
 * The token format is the agent service's (`app/oauth/jwt_utils.py`), so the
 * tokens here are minted the same way it mints them. Held: only allowlisted
 * clients get in (an MCP token stays an MCP token), a token passes through the
 * same scope / subscription / rate-limit checks as a key.
 */

import { createHmac } from 'node:crypto'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { apiV1OAuthClients, looksLikeAccessToken, verifyOAuthAccessToken } from '@/lib/api-v1/oauth-token'
import { verifyApiKey } from '@/lib/api-keys/verify'
import { verifySubscriptionAccess } from '@/lib/api-auth'
import { checkApiRateLimit } from '@/lib/api-v1/rate-limit'
import { isOAuthGrantLive } from '@/lib/api-v1/oauth-grant'

jest.mock('@/lib/api-keys/verify', () => ({ verifyApiKey: jest.fn() }))
jest.mock('@/lib/api-v1/oauth-grant', () => ({ isOAuthGrantLive: jest.fn() }))
jest.mock('@/lib/api-auth', () => ({ verifySubscriptionAccess: jest.fn() }))
jest.mock('@/lib/api-v1/rate-limit', () => ({
  ...jest.requireActual('@/lib/api-v1/rate-limit'),
  checkApiRateLimit: jest.fn(),
}))

const SECRET = 'test-signing-secret'
const NOW = 1_800_000_000

const b64url = (value: string | Buffer) => Buffer.from(value).toString('base64url')

function mint(claims: Record<string, unknown>, { secret = SECRET, alg = 'HS256' } = {}) {
  const header = b64url(JSON.stringify({ alg, typ: 'JWT' }))
  const payload = b64url(JSON.stringify({ iss: 'https://api.antwork.io', iat: NOW, exp: NOW + 3600, ...claims }))
  const sig = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url')
  return `${header}.${payload}.${sig}`
}

const PARTNER = { sub: 'user-1', client_id: 'partner-app', scope: 'read write publish media offline_access', rt: 'grant-1' }

const CLIENT_IDS = process.env.API_V1_OAUTH_CLIENT_IDS
beforeEach(() => {
  process.env.API_V1_OAUTH_CLIENT_IDS = 'other-app, partner-app'
})
afterEach(() => {
  if (CLIENT_IDS === undefined) delete process.env.API_V1_OAUTH_CLIENT_IDS
  else process.env.API_V1_OAUTH_CLIENT_IDS = CLIENT_IDS
})

describe('apiV1OAuthClients', () => {
  it('reads a comma-separated list, ignoring blanks', () => {
    expect([...apiV1OAuthClients(' a-app ,, b-app ')]).toEqual(['a-app', 'b-app'])
  })

  it('is empty when unset', () => {
    delete process.env.API_V1_OAUTH_CLIENT_IDS
    expect(apiV1OAuthClients().size).toBe(0)
    expect(apiV1OAuthClients('').size).toBe(0)
  })
})

describe('verifyOAuthAccessToken', () => {
  const verify = (token: string) => verifyOAuthAccessToken(token, { secret: SECRET, now: NOW })

  it('accepts an allowlisted client and keeps only known scopes', () => {
    expect(verify(mint(PARTNER))).toEqual({
      ok: true,
      principal: {
        keyId: 'oauth_partner-app_user-1',
        ownerId: 'user-1',
        scopes: ['read', 'write', 'publish', 'media'],
        oauthClientId: 'partner-app',
      },
      grant: 'grant-1',
    })
  })

  it('accepts a five-minute token minted before tokens named a grant', () => {
    const verdict = verify(mint({ ...PARTNER, rt: undefined, exp: NOW + 300 }))
    expect(verdict).toMatchObject({ ok: true, grant: null })
  })

  it.each([
    ['an MCP client', mint({ ...PARTNER, client_id: 'mcp_abc' })],
    ['a wrong signature', mint(PARTNER, { secret: 'other' })],
    ['an expired token', mint({ ...PARTNER, exp: NOW - 1 })],
    ['another algorithm', mint(PARTNER, { alg: 'none' })],
    ['no subject', mint({ ...PARTNER, sub: '' })],
    ['garbage', 'a.b.c'],
    ['an hour-long token without a grant', mint({ ...PARTNER, rt: undefined })],
  ])('refuses %s', (_label, token) => {
    expect(verify(token)).toEqual({ ok: false })
  })

  it('refuses every client while none is configured', () => {
    delete process.env.API_V1_OAUTH_CLIENT_IDS
    expect(verify(mint(PARTNER))).toEqual({ ok: false })
  })

  it('refuses everything while the service has no secret', () => {
    expect(verifyOAuthAccessToken(mint(PARTNER), { secret: '', now: NOW })).toEqual({ ok: false })
  })

  it('tells a token from a key', () => {
    expect(looksLikeAccessToken(mint(PARTNER))).toBe(true)
    expect(looksLikeAccessToken(`ak_live_${'a'.repeat(16)}_${'b'.repeat(43)}`)).toBe(false)
    expect(looksLikeAccessToken(null)).toBe(false)
  })
})

describe('authenticateApiV1 with an access token', () => {
  const req = (authorization: string) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ({ headers: new Headers({ authorization }) }) as any
  const ALLOWED = {
    allowed: true, limit: 10000, remaining: 9999,
    resetAt: new Date('2026-09-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
  }

  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers().setSystemTime(NOW * 1000)
    process.env.OAUTH_JWT_SECRET = SECRET
    ;(verifySubscriptionAccess as jest.Mock).mockResolvedValue({ hasAccess: true })
    ;(checkApiRateLimit as jest.Mock).mockResolvedValue(ALLOWED)
    ;(isOAuthGrantLive as jest.Mock).mockResolvedValue(true)
  })
  afterEach(() => {
    jest.useRealTimers()
    delete process.env.OAUTH_JWT_SECRET
  })

  it('runs the same subscription and rate-limit checks as a key, never the key lookup', async () => {
    const auth = await authenticateApiV1(req(`Bearer ${mint(PARTNER)}`), { scope: 'publish' })
    expect(auth.ok).toBe(true)
    expect(verifyApiKey).not.toHaveBeenCalled()
    expect(verifySubscriptionAccess).toHaveBeenCalledWith('user-1')
    expect(checkApiRateLimit).toHaveBeenCalledWith('oauth_partner-app_user-1')
  })

  it('answers access_token_invalid for a bad token', async () => {
    const auth = await authenticateApiV1(req(`Bearer ${mint({ ...PARTNER, client_id: 'mcp_abc' })}`))
    if (auth.ok) throw new Error('expected a failure')
    expect(auth.response.status).toBe(401)
    expect((await auth.response.json()).error.code).toBe('access_token_invalid')
  })

  it('refuses a token whose grant was revoked, before its hour is up', async () => {
    ;(isOAuthGrantLive as jest.Mock).mockResolvedValue(false)
    const auth = await authenticateApiV1(req(`Bearer ${mint(PARTNER)}`))
    if (auth.ok) throw new Error('expected a failure')
    expect(isOAuthGrantLive).toHaveBeenCalledWith('grant-1')
    expect(auth.response.status).toBe(401)
    expect((await auth.response.json()).error.code).toBe('access_token_invalid')
    expect(verifySubscriptionAccess).not.toHaveBeenCalled()
  })

  it('refuses a scope the grant lacks', async () => {
    const auth = await authenticateApiV1(req(`Bearer ${mint({ ...PARTNER, scope: 'read' })}`), { scope: 'publish' })
    if (auth.ok) throw new Error('expected a failure')
    expect(auth.response.status).toBe(403)
    expect((await auth.response.json()).error.code).toBe('insufficient_scope')
  })
})
