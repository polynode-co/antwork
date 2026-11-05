/**
 * One metrics run reads at most MAX_X_READS_PER_RUN X posts, newest first.
 * X bills every post a read returns; without the cap, a catch-up that finds a
 * backlog of X posts due at once reads them all in one run.
 */

type Doc = { id: string; data: () => Record<string, unknown>; ref: { id: string } }

const docs: Doc[] = []

function makeQuery(filters: Array<(d: Doc) => boolean>, after?: Doc, limit?: number) {
  return {
    where(field: string, op: string, value: unknown) {
      const f = (d: Doc) => {
        const v = d.data()[field] as Date | string
        if (op === '==') return v === value
        const t = (v as Date).getTime()
        const w = (value as Date).getTime()
        return op === '>=' ? t >= w : op === '<=' ? t <= w : op === '<' ? t < w : true
      }
      return makeQuery([...filters, f], after, limit)
    },
    orderBy() {
      return makeQuery(filters, after, limit)
    },
    startAfter(doc: Doc) {
      return makeQuery(filters, doc, limit)
    },
    limit(n: number) {
      return makeQuery(filters, after, n)
    },
    async get() {
      let rows = docs.filter((d) => filters.every((f) => f(d)))
      if (after) rows = rows.slice(rows.indexOf(after) + 1)
      return { docs: rows.slice(0, limit ?? rows.length) }
    },
  }
}

const accountReads: string[] = []

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collectionGroup: () => makeQuery([]),
    // social_accounts for a workspace: none active, so every due post is
    // skipped without reaching a platform.
    collection: () => ({
      where: (_f: string, _op: string, workspaceId: string) => ({
        where: () => ({
          get: async () => {
            accountReads.push(workspaceId)
            return { docs: [] }
          },
        }),
      }),
      doc: () => ({ get: async () => ({ data: () => ({}) }) }),
    }),
  }),
}))

import { fetchAllPostMetrics } from '@/lib/services/metrics-refresh-service'
import { MAX_X_READS_PER_RUN } from '@/lib/metrics/refresh-cadence'

describe('X reads per metrics run are capped', () => {
  const extra = 15

  beforeAll(() => {
    const now = Date.now()
    // X posts four days old and never read: every one is past its 3-day checkpoint.
    for (let i = 0; i < MAX_X_READS_PER_RUN + extra; i++) {
      const data = {
        status: 'published',
        publishedAt: new Date(now - 4 * 86_400_000 + i * 60_000),
        platform: 'x',
        workspaceId: 'w1',
      }
      docs.push({ id: `x${i}`, data: () => data, ref: { id: `x${i}` } })
    }
    // A LinkedIn post is never held back by the X cap.
    const li = { status: 'published', publishedAt: new Date(now - 3_600_000), platform: 'linkedin', workspaceId: 'w1' }
    docs.push({ id: 'li', data: () => li, ref: { id: 'li' } })
  })

  it('reads the cap, newest first, and leaves the rest for the next run', async () => {
    const result = await fetchAllPostMetrics(30)
    expect(result.total).toBe(MAX_X_READS_PER_RUN + extra + 1)
    expect(result.xDeferred).toBe(extra)
    // Every read post is skipped here (no active accounts), so skipped counts the reads.
    expect(result.skipped).toBe(MAX_X_READS_PER_RUN + 1)
  })
})
