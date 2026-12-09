/**
 * A Facebook Page token Facebook revoked (Graph code 190 with no subcode, or
 * 460, 463, 467, 492) marks the account for reconnect, from the health check
 * and from the post fetcher, instead of only being logged.
 */
const writes: Array<[string, Record<string, unknown>]> = []
let accountDocs: Array<{ id: string; data: () => Record<string, unknown> }> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({ update: async (d: Record<string, unknown>) => void writes.push([id, d]) }),
      where: () => ({ get: async () => ({ docs: accountDocs }) }),
    }),
  }),
}))
const emitAccountEvent = jest.fn(async () => undefined)
jest.mock('@/lib/webhooks/emit', () => ({ emitAccountEvent: (...a: unknown[]) => emitAccountEvent(...(a as [])) }))
const captureServer = jest.fn(async () => undefined)
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => captureServer(...(a as [])) }))

import { facebookRevokedTokenReason, markFacebookTokenRevoked } from '@/lib/platforms/facebook/token-revoked'
import { fetchHistoricalPosts } from '@/lib/platforms/facebook/fetcher'
import { checkAccountHealth, checkAllAccountsHealth } from '@/lib/services/connection-health-service'
import { EVENTS } from '@/lib/events'
import type { SocialAccount } from '@/types/database'

const graph = (code: number, subcode?: number, message = 'Error validating access token') =>
  JSON.stringify({ error: { message, type: 'OAuthException', code, ...(subcode !== undefined ? { error_subcode: subcode } : {}) } })

const REVOKED: Array<[string, number | undefined, string]> = [
  ['no subcode', undefined, '190'],
  ['460, password changed', 460, '190/460'],
  ['463, session expired', 463, '190/463'],
  ['467, logged out', 467, '190/467'],
  ['492, no longer a Page admin', 492, '190/492'],
]

const account = (over: Partial<SocialAccount> = {}) =>
  ({
    id: 'fb1',
    platform: 'facebook',
    accountId: 'P1',
    accountName: 'Page',
    ownerId: 'u1',
    workspaceId: 'w1',
    accessToken: 'page-token',
    tokenHealthStatus: 'healthy',
    expiresAt: new Date(Date.now() + 300 * 24 * 3600 * 1000),
    ...over,
  }) as unknown as SocialAccount

const fetchMock = jest.fn()
beforeEach(() => {
  writes.length = 0
  accountDocs = []
  emitAccountEvent.mockClear()
  captureServer.mockClear()
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

describe('facebookRevokedTokenReason', () => {
  it.each(REVOKED)('190 with %s is revoked', (_, subcode, reason) => {
    expect(facebookRevokedTokenReason(graph(190, subcode))).toBe(reason)
  })

  it('is not the checkpoint, which the owner clears on facebook.com', () => {
    expect(facebookRevokedTokenReason(graph(190, 459, 'You cannot access the app till you log in to www.facebook.com and follow the instructions given.'))).toBeNull()
    expect(facebookRevokedTokenReason(graph(190, undefined, 'Error validating access token: log in to www.facebook.com'))).toBeNull()
  })

  it('is not another 190 subcode, another code, or a body that is not Graph JSON', () => {
    expect(facebookRevokedTokenReason(graph(190, 464))).toBeNull()
    expect(facebookRevokedTokenReason(graph(4))).toBeNull()
    expect(facebookRevokedTokenReason(graph(200))).toBeNull()
    expect(facebookRevokedTokenReason('<html>Service Unavailable</html>')).toBeNull()
  })
})

describe('the health check on a Page whose token Facebook revoked', () => {
  it.each(REVOKED)('190 with %s reads needs_reconnection, whatever expiresAt says', async (_, subcode, reason) => {
    fetchMock.mockResolvedValue(new Response(graph(190, subcode), { status: 400 }))
    expect(await checkAccountHealth(account())).toMatchObject({
      isHealthy: false,
      tokenHealthStatus: 'needs_reconnection',
      revoked: reason,
    })
  })

  it('leaves a rate limit to the old judgement, not a reconnect', async () => {
    fetchMock.mockResolvedValue(new Response(graph(4, undefined, 'Application request limit reached'), { status: 400 }))
    const result = await checkAccountHealth(account())
    expect(result.tokenHealthStatus).not.toBe('needs_reconnection')
    expect(result.revoked).toBeUndefined()
  })

  it('writes the status and announces it once, on the move into needs_reconnection', async () => {
    fetchMock.mockResolvedValue(new Response(graph(190, 460), { status: 400 }))
    const expiresAt = new Date(Date.now() + 300 * 24 * 3600 * 1000)
    const stored: Record<string, unknown> = { ...account() }
    delete stored.id
    const data = { ...stored, expiresAt: { toDate: () => expiresAt } }
    accountDocs = [{ id: 'fb1', data: () => data }]
    await checkAllAccountsHealth()
    expect(writes).toEqual([['fb1', expect.objectContaining({ tokenHealthStatus: 'needs_reconnection' })]])
    expect(emitAccountEvent).toHaveBeenCalledWith('account.needs_reconnect', 'fb1', 'w1')
    expect(captureServer).toHaveBeenCalledWith('u1', EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRED, expect.objectContaining({
      platform: 'facebook', account_id: 'fb1', reason: 'facebook_token_revoked:190/460',
    }))

    // Already marked: the next night writes the same status and says nothing.
    emitAccountEvent.mockClear()
    captureServer.mockClear()
    fetchMock.mockResolvedValue(new Response(graph(190, 460), { status: 400 }))
    const marked = { ...data, tokenHealthStatus: 'needs_reconnection' }
    accountDocs = [{ id: 'fb1', data: () => marked }]
    await checkAllAccountsHealth()
    expect(emitAccountEvent).not.toHaveBeenCalled()
    expect(captureServer).not.toHaveBeenCalled()
  })
})

describe('the post fetcher meeting a revoked Page token', () => {
  it.each(REVOKED)('190 with %s marks the account for reconnect', async (_, subcode, reason) => {
    fetchMock.mockResolvedValue(new Response(graph(190, subcode), { status: 400 }))
    expect(await fetchHistoricalPosts(account())).toEqual([])
    expect(writes).toEqual([['fb1', expect.objectContaining({ tokenHealthStatus: 'needs_reconnection' })]])
    expect(emitAccountEvent).toHaveBeenCalledWith('account.needs_reconnect', 'fb1', 'w1')
    expect(captureServer).toHaveBeenCalledWith('u1', EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRED, expect.objectContaining({
      reason: `facebook_token_revoked:${reason}`,
    }))
  })

  it('only logs any other error', async () => {
    fetchMock.mockResolvedValue(new Response(graph(190, 459, 'log in to www.facebook.com'), { status: 400 }))
    await fetchHistoricalPosts(account())
    fetchMock.mockResolvedValue(new Response('oops', { status: 500 }))
    await fetchHistoricalPosts(account())
    expect(writes).toEqual([])
    expect(captureServer).not.toHaveBeenCalled()
  })

  it('does not re-announce an account already marked', async () => {
    await markFacebookTokenRevoked(account({ tokenHealthStatus: 'needs_reconnection' }), '190')
    expect(writes).toEqual([])
    expect(emitAccountEvent).not.toHaveBeenCalled()
  })
})
