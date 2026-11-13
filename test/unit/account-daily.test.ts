/**
 * `get_performance(account_id=...)`'s daily table when two accounts share a
 * platform (#2892): each account answers with its own posts' days, never the
 * platform's sum under its name.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }))

import { getAdminDb } from '@/lib/firebase-admin'
import { accountDailyRows } from '@/lib/metrics/account-daily'

type Doc = Record<string, unknown>
const serve = (docs: Doc[]) => {
  const query = {
    where: () => query,
    orderBy: () => query,
    get: async () => ({ docs: docs.map((d) => ({ data: () => d })) }),
  }
  ;(getAdminDb as jest.Mock).mockReturnValue({ collection: () => query })
}

const snap = (postId: string, accountId: string, date: string, likes: number, impressions: number, extra: Doc = {}): Doc => ({
  workspaceId: 'ws', postId, accountId, platform: 'linkedin', date, ageDays: 5, likes, impressions, ...extra,
})

// The rollup's platform rows: both accounts summed.
const platformRows = ['2026-11-10', '2026-11-11', '2026-11-12'].map((date) => ({
  date, platform: 'linkedin', likes: 99, comments: null, shares: null, impressions: 999, reachBasis: 'impressions',
  reach: null, saves: null, clicks: null, bookmarks: null, linkClicks: null, profileVisits: null, follows: null,
  watchTimeSeconds: null, degraded: null, awaitingPermission: null,
}))

const twoAccounts = [
  // Polynode: one post, +2 likes / +100 impressions on the 11th, +1 / +50 on the 12th.
  snap('p1', 'acc_polynode', '2026-11-09', 10, 1000),
  snap('p1', 'acc_polynode', '2026-11-11', 12, 1100),
  snap('p1', 'acc_polynode', '2026-11-12', 13, 1150),
  // Iker: one post, +5 likes / +400 impressions on the 10th, nothing read after.
  snap('p2', 'acc_iker', '2026-11-08', 20, 2000),
  snap('p2', 'acc_iker', '2026-11-10', 25, 2400),
  // Another platform never counts.
  { ...snap('p3', 'acc_x', '2026-11-11', 500, 50000), platform: 'x' },
]

describe('accountDailyRows', () => {
  it('gives each of two accounts on one platform only its own numbers', async () => {
    serve(twoAccounts)
    const polynode = await accountDailyRows('ws', { id: 'acc_polynode', platform: 'linkedin' }, platformRows)
    serve(twoAccounts)
    const iker = await accountDailyRows('ws', { id: 'acc_iker', platform: 'linkedin' }, platformRows)

    const cells = (r: Doc[]) => r.map((x) => [x.date, x.likes, x.impressions])
    expect(cells(polynode!.rows)).toEqual([
      ['2026-11-10', null, null],
      ['2026-11-11', 2, 100],
      ['2026-11-12', 1, 50],
    ])
    expect(cells(iker!.rows)).toEqual([
      ['2026-11-10', 5, 400],
      ['2026-11-11', null, null],
      ['2026-11-12', null, null],
    ])
    expect(polynode!.changeTotals).toEqual({ linkedin: { likes: 3, comments: 0, shares: 0, impressions: 150 } })
    expect(iker!.changeTotals).toEqual({ linkedin: { likes: 5, comments: 0, shares: 0, impressions: 400 } })
    // Same columns as the platform rows, so the tool's shape is unchanged.
    expect(Object.keys(polynode!.rows[0]).sort()).toEqual(Object.keys(platformRows[0]).sort())
  })

  it('keeps the platform rows when no other account posted on that platform', async () => {
    serve(twoAccounts.filter((d) => d.accountId !== 'acc_iker'))
    expect(await accountDailyRows('ws', { id: 'acc_polynode', platform: 'linkedin' }, platformRows)).toBeNull()
  })

  it('carries a day the account read degraded, and withholds a field awaiting permission', async () => {
    serve([
      ...twoAccounts,
      snap('p1', 'acc_polynode', '2026-11-12', 13, 1150, { degradedFields: ['impressions'] }),
    ].filter((d, i, all) => !(d.postId === 'p1' && d.date === '2026-11-12' && i < all.length - 1)))
    const rows = platformRows.map((r) => (r.date === '2026-11-11' ? { ...r, awaitingPermission: 'likes' } : r))
    const out = await accountDailyRows('ws', { id: 'acc_polynode', platform: 'linkedin' }, rows)
    const by = Object.fromEntries(out!.rows.map((r) => [r.date as string, r]))
    expect(by['2026-11-11'].likes).toBeNull()
    expect(by['2026-11-11'].impressions).toBe(100)
    expect(by['2026-11-12'].impressions).toBeNull()
    expect(by['2026-11-12'].degraded).toBe('impressions')
  })
})
