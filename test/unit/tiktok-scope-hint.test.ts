/**
 * #2702: a TikTok token connected before Antwork asked for `video.list` reads every
 * engagement cell as `requires_elevated_scope`. `get_performance` and
 * `get_post` say so, with the reconnect, instead of null cells alone.
 */

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })) }))
jest.mock('@/lib/metrics/performance', () => ({ buildWorkspacePerformance: jest.fn() }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ get: async () => ({ data: () => ({ ownerId: 'owner-1' }) }) }) }),
    getAll: async () => [],
  }),
}))
jest.mock('@/lib/billing/analytics-access', () => ({ ownerHasAnalytics: jest.fn(async () => true) }))
jest.mock('@/lib/connections/connect-links', () => ({
  buildConnectLinks: jest.fn(async () => ({ urls: { tiktok: 'https://antwork.io/connect/tiktok?t=1' } })),
}))

import { POST } from '@/app/api/internal/workspace/[workspaceId]/performance-table/route'
import { buildWorkspacePerformance } from '@/lib/metrics/performance'
import { buildConnectLinks } from '@/lib/connections/connect-links'
import { TIKTOK_SCOPE_REASON, tiktokPostScopeHint, tiktokScopeGaps } from '@/lib/metrics/tiktok-scope-hint'

const scoped = { value: null, state: 'unsupported', reason: 'requires_elevated_scope' }
const measured = (value: number) => ({ value, state: 'measured' })

const tiktokRow = {
  postId: 'p1',
  platform: 'tiktok',
  accountId: 'acc_tt',
  publishedAt: '2026-11-08T10:00:00Z',
  metrics: { likes: scoped, comments: scoped, shares: scoped, impressions: scoped },
}
const linkedinRow = {
  postId: 'p2',
  platform: 'linkedin',
  accountId: 'acc_li',
  publishedAt: '2026-11-08T10:00:00Z',
  metrics: { likes: measured(3), comments: measured(1), shares: measured(0), impressions: measured(90) },
}
const report = (rows: unknown[]) => ({
  window: { from: '2026-10-13T00:00:00.000Z', to: '2026-11-11T12:00:00.000Z' },
  accounts: [
    { id: 'acc_tt', platform: 'tiktok', name: 'Shop TikTok', handle: 'shop', isActive: true, postCount: 1, connectedAt: '2026-10-23T09:00:00Z' },
    { id: 'acc_li', platform: 'linkedin', name: 'Shop', handle: 'shop', isActive: true, postCount: 1 },
  ],
  platforms: [],
  rows,
})

const call = (body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body } as any, { params: Promise.resolve({ workspaceId: 'ws-1' }) })

describe('tiktokScopeGaps', () => {
  it('names a TikTok account whose read cells need video.list, with the fields', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gaps = tiktokScopeGaps(report([tiktokRow, linkedinRow]) as any)
    expect(gaps).toEqual([
      expect.objectContaining({
        accountId: 'acc_tt',
        accountName: 'Shop TikTok',
        reason: TIKTOK_SCOPE_REASON,
        fields: ['likes', 'comments', 'shares', 'impressions'],
      }),
    ])
    expect(gaps[0].message).toMatch(/reconnect/i)
  })

  it('says nothing for a post not read yet, or a measured TikTok post', () => {
    const neverRead = { ...tiktokRow, metrics: { ...tiktokRow.metrics, likes: { value: null, state: 'never_fetched' } } }
    const live = { ...tiktokRow, metrics: linkedinRow.metrics }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(tiktokScopeGaps(report([neverRead]) as any)).toEqual([])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(tiktokScopeGaps(report([live]) as any)).toEqual([])
  })
})

describe('get_performance (performance-table route)', () => {
  it('carries the reconnect hint and link for a tiktok:basic account', async () => {
    ;(buildWorkspacePerformance as jest.Mock).mockResolvedValueOnce(report([tiktokRow, linkedinRow]))
    const res = await call({ actorId: 'user-1', days: 30, limit: 30 })
    const body = (await res.json()) as Record<string, unknown>
    expect(res.status).toBe(200)
    expect(body.accessGaps).toEqual([expect.objectContaining({ accountId: 'acc_tt', reason: TIKTOK_SCOPE_REASON })])
    expect(body.reconnectUrl).toBe('https://antwork.io/connect/tiktok?t=1')
    expect(body.nextStep).toMatch(/reconnectUrl/)
    expect(buildConnectLinks).toHaveBeenCalledWith('user-1', 'ws-1')
  })

  it('adds nothing, and builds no link, when every account is measured', async () => {
    ;(buildConnectLinks as jest.Mock).mockClear()
    ;(buildWorkspacePerformance as jest.Mock).mockResolvedValueOnce(report([linkedinRow]))
    const body = (await (await call({ actorId: 'user-1', days: 30, limit: 30 })).json()) as Record<string, unknown>
    expect(body).not.toHaveProperty('accessGaps')
    expect(body).not.toHaveProperty('reconnectUrl')
    expect(buildConnectLinks).not.toHaveBeenCalled()
  })
})

describe('get_post (tiktokPostScopeHint)', () => {
  it('explains a read TikTok post whose cells need video.list', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hint = tiktokPostScopeHint({ platform: 'tiktok', metrics: tiktokRow.metrics as any, fetchedAt: '2026-11-10T06:00:00Z' })
    expect(hint).toEqual(expect.objectContaining({ reason: TIKTOK_SCOPE_REASON, fields: ['likes', 'comments', 'shares', 'impressions'] }))
    expect(hint?.nextStep).toMatch(/get_connection_urls/)
  })

  it('is null for another platform, an unread post, or measured cells', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m = tiktokRow.metrics as any
    expect(tiktokPostScopeHint({ platform: 'youtube', metrics: m, fetchedAt: '2026-11-10T06:00:00Z' })).toBeNull()
    expect(tiktokPostScopeHint({ platform: 'tiktok', metrics: m, fetchedAt: null })).toBeNull()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(tiktokPostScopeHint({ platform: 'tiktok', metrics: linkedinRow.metrics as any, fetchedAt: '2026-11-10T06:00:00Z' })).toBeNull()
  })
})
