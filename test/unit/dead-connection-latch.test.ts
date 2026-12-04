/**
 * A connection the platform refused for good is reported once, then stays
 * quiet until the user reconnects.
 *
 * Two leaks reopened it every night. Pinterest's "Refresh token is expired."
 * (code 28) read as a retryable failure, so the account was saved `expired`
 * and refreshed again. And the health check rewrote `needs_reconnection` as
 * `expired` for an X account whose access token had lapsed, which put it back
 * in front of both crons.
 */
import type { SocialAccount } from '@/types/database'

const update = jest.fn(async () => {})
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: () => ({ toDate: () => new Date() }), fromDate: (d: Date) => ({ toDate: () => d }) },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: () => ({ doc: () => ({ update }) }) })),
}))
jest.mock('@/lib/webhooks/emit', () => ({ emitAccountEvent: jest.fn(async () => {}) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => {}) }))
jest.mock('@/lib/platforms/x/token', () => ({ isXTokenExpired: jest.fn(() => true) }))

import { checkAccountHealth } from '@/lib/services/connection-health-service'
import { isPinterestRefreshRefusedForGood, refreshPinterestToken } from '@/lib/platforms/pinterest/token'
import { isXTokenExpired } from '@/lib/platforms/x/token'

const DAY = 24 * 60 * 60 * 1000
const CODE_28 = JSON.stringify({ code: 28, message: 'Refresh token is expired.' })

function account(overrides: Partial<SocialAccount>): SocialAccount {
  return {
    id: 'acc1',
    accountName: 'Example',
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresAt: new Date(Date.now() + 365 * DAY),
    ...overrides,
  } as SocialAccount
}

beforeEach(() => {
  update.mockClear()
  ;(isXTokenExpired as jest.Mock).mockReturnValue(true)
})

describe('the health check holds needs_reconnection', () => {
  it('keeps a refused X account needs_reconnection when its access token has lapsed', async () => {
    const r = await checkAccountHealth(account({ platform: 'x', tokenHealthStatus: 'needs_reconnection' }))
    expect(r.tokenHealthStatus).toBe('needs_reconnection')
    expect(r.isHealthy).toBe(false)
  })

  it('still reads a lapsed X account that was never refused as expired, so it is refreshed', async () => {
    const r = await checkAccountHealth(account({ platform: 'x', tokenHealthStatus: 'healthy' }))
    expect(r.tokenHealthStatus).toBe('expired')
  })

  it('keeps it on X even when the access token reads fresh, because X is never asked', async () => {
    ;(isXTokenExpired as jest.Mock).mockReturnValue(false)
    const r = await checkAccountHealth(account({ platform: 'x', tokenHealthStatus: 'needs_reconnection' }))
    expect(r.tokenHealthStatus).toBe('needs_reconnection')
  })

  it('lifts it when a platform that is really probed answers', async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch
    const r = await checkAccountHealth(
      account({ platform: 'pinterest', tokenHealthStatus: 'needs_reconnection', expiresAt: new Date(Date.now() + 20 * DAY) }),
    )
    expect(r.tokenHealthStatus).toBe('healthy')
    expect(r.isHealthy).toBe(true)
  })

  it('holds it when that probe fails', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 401 })) as unknown as typeof fetch
    const r = await checkAccountHealth(
      account({ platform: 'pinterest', tokenHealthStatus: 'needs_reconnection', expiresAt: new Date(Date.now() - DAY) }),
    )
    expect(r.tokenHealthStatus).toBe('needs_reconnection')
  })
})

describe("Pinterest's final refusals", () => {
  it.each([
    [CODE_28, true],
    [JSON.stringify({ code: 283, message: 'The authorization grant is invalid' }), true],
    [JSON.stringify({ code: 8, message: 'Internal error' }), false],
    ['<html>502 Bad Gateway</html>', false],
    ['', false],
  ])('%s → %s', (body, final) => {
    expect(isPinterestRefreshRefusedForGood(body)).toBe(final)
  })

  it('flags code 28 for reconnection and throws the message the refresh service treats as final', async () => {
    process.env.PINTEREST_CLIENT_ID = 'id'
    process.env.PINTEREST_CLIENT_SECRET = 'secret'
    global.fetch = jest.fn(async () => ({ ok: false, status: 400, text: async () => CODE_28 })) as unknown as typeof fetch
    await expect(refreshPinterestToken(account({ platform: 'pinterest', tokenHealthStatus: 'expired' }))).rejects.toThrow(
      'Please reconnect',
    )
    expect(update).toHaveBeenCalledWith({ tokenHealthStatus: 'needs_reconnection' })
  })
})
