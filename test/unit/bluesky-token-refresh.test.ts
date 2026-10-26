/**
 * Bluesky's refreshSession ROTATES the refresh token: the one presented is
 * retired, and both new tokens must be persisted or the next refresh fails.
 */
const update = jest.fn(async () => undefined)
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update }) }) }),
}))

import type { SocialAccount } from '@/types/database'
import {
  getBlueskyAccessToken,
  isBlueskyAccessExpired,
  refreshBlueskyToken,
  withBlueskySession,
} from '@/lib/platforms/bluesky/token'
import { BlueskyApiError } from '@/lib/platforms/bluesky/api'

function jwt(expSeconds: number, tag = 'x'): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b64({ alg: 'ES256K' })}.${b64({ exp: expSeconds, tag })}.sig`
}

const now = Math.floor(Date.now() / 1000)

function account(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: 'acc1',
    workspaceId: 'ws',
    ownerId: 'u',
    platform: 'bluesky',
    accountId: 'did:plc:abc',
    accountName: 'Iker',
    accountHandle: 'example.bsky.social',
    pdsUrl: 'https://pds.example.com',
    accessToken: jwt(now - 60, 'old-access'),
    refreshToken: jwt(now + 30 * 86400, 'old-refresh'),
    isActive: true,
    connectedAt: new Date(),
    ...overrides,
  } as SocialAccount
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

const fetchMock = jest.fn()
beforeEach(() => {
  update.mockClear()
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

describe('refreshBlueskyToken', () => {
  it('presents the refresh JWT to the account PDS and persists BOTH rotated tokens', async () => {
    const newAccess = jwt(now + 7200, 'new-access')
    const newRefresh = jwt(now + 60 * 86400, 'new-refresh')
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { did: 'did:plc:abc', handle: 'example.bsky.social', accessJwt: newAccess, refreshJwt: newRefresh }),
    )
    const acc = account()
    const oldRefresh = acc.refreshToken

    const token = await refreshBlueskyToken(acc)

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('https://pds.example.com/xrpc/com.atproto.server.refreshSession')
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe(`Bearer ${oldRefresh}`)

    expect(token).toBe(newAccess)
    expect(update).toHaveBeenCalledTimes(1)
    const written = (update.mock.calls[0] as unknown[])[0] as Record<string, unknown>
    expect(written.accessToken).toBe(newAccess)
    expect(written.refreshToken).toBe(newRefresh)
    // `expiresAt` is the refresh JWT's expiry, not the access token's 2 hours.
    expect((written.expiresAt as { toDate: () => Date }).toDate().getTime()).toBe((now + 60 * 86400) * 1000)
    expect(written).not.toHaveProperty('appPassword')

    // The in-memory account is the one the caller keeps using.
    expect(acc.accessToken).toBe(newAccess)
    expect(acc.refreshToken).toBe(newRefresh)
  })

  it('keeps a handle change Bluesky reports', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { did: 'did:plc:abc', handle: 'example.dev', accessJwt: jwt(now + 7200), refreshJwt: jwt(now + 86400) }),
    )
    const acc = account()
    await refreshBlueskyToken(acc)
    expect(acc.accountHandle).toBe('example.dev')
    expect((update.mock.calls[0] as unknown[])[0]).toMatchObject({ accountHandle: 'example.dev' })
  })

  it.each(['ExpiredToken', 'InvalidToken'])('flags the account for reconnection on %s', async (code) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(400, { error: code, message: 'Token has expired' }))

    const err = await refreshBlueskyToken(account()).catch((e: Error) => e)

    expect(err).toBeInstanceOf(Error)
    // The strings the refresh cron and the publish route classify on.
    expect((err as Error).message).toContain('Please reconnect')
    expect((err as Error).message).toContain('(401)')
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ tokenHealthStatus: 'needs_reconnection' }))
    // Flag, never dismantle: the Reconnect button lives on an active account.
    expect((update.mock.calls[0] as unknown[])[0]).not.toHaveProperty('isActive')
  })

  it('rethrows a transient PDS failure without condemning the account', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(502, { error: 'UpstreamFailure', message: 'bad gateway' }))
    await expect(refreshBlueskyToken(account())).rejects.toBeInstanceOf(BlueskyApiError)
    expect(update).not.toHaveBeenCalled()
  })
})

describe('using the session', () => {
  it('reuses an access token with time left', async () => {
    const acc = account({ accessToken: jwt(now + 3600) })
    expect(isBlueskyAccessExpired(acc)).toBe(false)
    expect(await getBlueskyAccessToken(acc)).toBe(acc.accessToken)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refreshes an access token inside the five-minute margin', () => {
    expect(isBlueskyAccessExpired(account({ accessToken: jwt(now + 120) }))).toBe(true)
  })

  it('refreshes once and retries when the PDS says the access token expired', async () => {
    const acc = account({ accessToken: jwt(now + 3600, 'looks-fine') })
    const fresh = jwt(now + 7200, 'fresh')
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { did: 'did:plc:abc', handle: 'example.bsky.social', accessJwt: fresh, refreshJwt: jwt(now + 86400) }),
    )
    const call = jest
      .fn()
      .mockRejectedValueOnce(new BlueskyApiError(400, 'ExpiredToken', 'com.atproto.repo.createRecord', 'expired'))
      .mockResolvedValueOnce('ok')

    await expect(withBlueskySession(acc, call)).resolves.toBe('ok')
    expect(call).toHaveBeenNthCalledWith(2, fresh)
  })
})
