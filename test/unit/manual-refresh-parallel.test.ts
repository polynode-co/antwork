/**
 * `manualRefreshAccounts` (the analytics page's Refresh, `get_performance(refresh=true)`)
 * reads every account in view at once under one deadline: one after the other,
 * a workspace with several accounts took the sum of their reads, and the
 * accounts still waiting when the budget ran out were put to rest unread.
 */
const MIN = 60_000
const now = Date.parse('2026-12-12T12:00:00Z')

let inTransaction = 0
let mostAtOnce = 0

const accountDocs = ['acc-ig', 'acc-tt', 'acc-fb'].map((id, i) => ({
  id,
  data: () => ({ workspaceId: 'ws-1', isActive: true, platform: ['instagram', 'tiktok', 'facebook'][i] }),
}))

jest.mock('@/lib/firebase-admin', () => {
  const query = { where: () => query, get: async () => ({ docs: accountDocs }) }
  const db = {
    collection: () => ({ ...query, doc: (id: string) => ({ id }) }),
    // Every account was refreshed five minutes ago, so each claim answers
    // `resting` and no network is read: what is measured is how many claims
    // are open together.
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      inTransaction++
      mostAtOnce = Math.max(mostAtOnce, inTransaction)
      await new Promise((resolve) => setTimeout(resolve, 20))
      try {
        return await fn({
          get: async () => ({ data: () => ({ platform: 'instagram', metricsRefreshRequestedAt: new Date(now - 5 * MIN) }) }),
          update: () => undefined,
        })
      } finally {
        inTransaction--
      }
    },
  }
  return { getAdminDb: () => db, getAdminStorage: () => ({ bucket: () => ({}) }), adminDb: db }
})

import { manualRefreshAccounts } from '@/lib/services/metrics-refresh-service'

describe('manualRefreshAccounts', () => {
  it('claims every account in view at once, and answers each in order', async () => {
    const results = await manualRefreshAccounts('ws-1', { from: new Date(now - 30 * 24 * 60 * MIN), to: new Date(now), now })
    expect(mostAtOnce).toBe(3)
    expect(results.map((r) => [r.accountId, r.outcome])).toEqual([
      ['acc-ig', 'resting'],
      ['acc-tt', 'resting'],
      ['acc-fb', 'resting'],
    ])
  })
})
