/**
 * An Instagram connection the person removed is marked for reconnect on the
 * first refusal, and every dead connection is counted once.
 *
 * "The user has not authorized application" (code 190) says neither "expired"
 * nor "invalid", so it was saved `expired` and refreshed again every night, and
 * the cron recorded `social_account_token_expired` for each failed refresh.
 * A checkpoint keeps its token and is retried, but is not news every night.
 */
const store = new Map<string, Record<string, unknown>>()
const DELETE = Symbol('delete')

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: () => ({ toDate: () => new Date() }) },
  FieldValue: { delete: () => DELETE },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        update: async (data: Record<string, unknown>) => {
          const next: Record<string, unknown> = { ...store.get(id), ...data }
          for (const key of Object.keys(next)) if (next[key] === DELETE) delete next[key]
          store.set(id, next)
        },
      }),
      where: () => ({
        get: async () => ({ docs: [...store].map(([id, data]) => ({ id, data: () => data })) }),
      }),
    }),
  }),
}))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

const emitAccountEvent = jest.fn(async (..._args: unknown[]) => {})
jest.mock('@/lib/webhooks/emit', () => ({ emitAccountEvent: (...a: unknown[]) => emitAccountEvent(...a) }))
const captureServer = jest.fn(async (..._args: unknown[]) => {})
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => captureServer(...a) }))

import { refreshExpiringTokens } from '@/lib/services/token-refresh-service'
import { refreshInstagramToken } from '@/lib/platforms/instagram/token'
import { isMetaRefreshRevoked } from '@/lib/platforms/common/error-parser'
import type { SocialAccount } from '@/types/database'

const graph = (message: string, extra: object = {}) =>
  JSON.stringify({ error: { message, type: 'OAuthException', code: 190, ...extra } })
const REVOKED = graph('Error validating access token: The user has not authorized application 123.')
const CHECKPOINT = graph(
  'Error validating access token: You cannot access the app till you log in to www.instagram.com and follow the instructions given.',
  { error_subcode: 0 },
)

const fetchMock = jest.fn()
const refuseWith = (body: string) => fetchMock.mockImplementation(async () => new Response(body, { status: 400 }))
const timestamp = (date: Date) => ({ toDate: () => date })

beforeEach(() => {
  jest.clearAllMocks()
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  process.env.INSTAGRAM_CLIENT_SECRET = 'x'
  for (const method of ['log', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => {})
  store.clear()
  store.set('a1', {
    platform: 'instagram',
    accountName: 'example',
    ownerId: 'u1',
    workspaceId: 'w1',
    accessToken: 'IGAA-token',
    isActive: true,
    tokenHealthStatus: 'healthy',
    expiresAt: timestamp(new Date(Date.now() + 3 * 86_400_000)),
  })
})

describe('access removed on Instagram', () => {
  it('needs a reconnect on the first refusal, and the next run skips the account', async () => {
    refuseWith(REVOKED)

    expect(await refreshExpiringTokens()).toMatchObject({ failed: 1, skipped: 0 })
    expect(store.get('a1')!.tokenHealthStatus).toBe('needs_reconnection')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    expect(await refreshExpiringTokens()).toMatchObject({ failed: 0, skipped: 1 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('is announced and counted once', async () => {
    refuseWith(REVOKED)
    await refreshExpiringTokens()
    await refreshExpiringTokens()

    expect(emitAccountEvent.mock.calls).toEqual([['account.needs_reconnect', 'a1', 'w1']])
    expect(captureServer).toHaveBeenCalledTimes(1)
    expect(captureServer).toHaveBeenCalledWith('u1', 'social_account_token_expired', {
      platform: 'instagram',
      account_id: 'a1',
      workspace_id: 'w1',
      reason: expect.stringContaining('has not authorized application'),
    })
  })

  it('is counted when a read meets it before the nightly run does', async () => {
    refuseWith(REVOKED)
    await expect(refreshInstagramToken({ id: 'a1', ...store.get('a1') } as unknown as SocialAccount)).rejects.toThrow(
      'Please reconnect',
    )
    await refreshExpiringTokens()

    expect(captureServer).toHaveBeenCalledTimes(1)
    expect(emitAccountEvent).toHaveBeenCalledTimes(1)
  })
})

describe('a checkpoint', () => {
  it('stays publishable, is retried, and is counted once', async () => {
    refuseWith(CHECKPOINT)
    await refreshExpiringTokens()
    await refreshExpiringTokens()

    expect(store.get('a1')!.tokenHealthStatus).toBe('healthy')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(captureServer).toHaveBeenCalledTimes(1)
    expect(emitAccountEvent).not.toHaveBeenCalled()
  })

  it('is counted again when a new one follows a refresh that worked', async () => {
    const nearExpiry = store.get('a1')!.expiresAt
    refuseWith(CHECKPOINT)
    await refreshExpiringTokens()

    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ access_token: 'IGAA-new', expires_in: 5184000 })))
    await refreshExpiringTokens()
    expect(store.get('a1')).not.toHaveProperty('instagramCheckpointAt')

    store.set('a1', { ...store.get('a1'), expiresAt: nearExpiry, lastSyncAt: undefined, lastHealthCheckAt: undefined })
    refuseWith(CHECKPOINT)
    await refreshExpiringTokens()
    expect(captureServer).toHaveBeenCalledTimes(2)
  })
})

describe('isMetaRefreshRevoked', () => {
  it.each([
    ['access removed', REVOKED, true],
    ['the same with subcode 0', graph('The user has not authorized application 123.', { error_subcode: 0 }), true],
    ['a changed password', graph('localised', { error_subcode: 460 }), true],
    ['an Instagram checkpoint', CHECKPOINT, false],
    ['a Facebook checkpoint', graph('localised', { error_subcode: 459 }), false],
    ['a subcode we do not know', graph('localised', { error_subcode: 999 }), false],
    ['a rate limit', '{"error":{"message":"Application request limit reached","code":4}}', false],
    ['an outage page', '<html>502 Bad Gateway</html>', false],
  ])('%s → %s', (_name, body, revoked) => {
    expect(isMetaRefreshRevoked(body)).toBe(revoked)
  })
})
