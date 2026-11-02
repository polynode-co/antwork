/**
 * The 6-hourly metrics refresh reads the whole 30-day window, not its oldest
 * 1,500 posts.
 *
 * With more published posts in the window than the read's limit, the single
 * `.limit(1500)` read ordered `publishedAt` ASC dropped the newest:
 * every post published after the cutoff stayed unmeasured.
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

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collectionGroup: () => makeQuery([]) }),
}))

import { fetchAllPostMetrics } from '@/lib/services/metrics-refresh-service'

describe('fetchAllPostMetrics paging', () => {
  beforeAll(() => {
    const now = Date.now()
    // 2,600 posts between 20 and 5 days old (past the every-tick tier), oldest first (the index order), all
    // measured a moment ago so none is due and nothing reaches a platform.
    for (let i = 0; i < 2600; i++) {
      const publishedAt = new Date(now - 20 * 86_400_000 + i * 500_000)
      const data = { status: 'published', publishedAt, metricsUpdatedAt: new Date(now), platform: 'linkedin', workspaceId: 'w' }
      docs.push({ id: `p${i}`, data: () => data, ref: { id: `p${i}` } })
    }
  })

  it('matches every post in the window, past the old 1,500 cap', async () => {
    const result = await fetchAllPostMetrics(30)
    expect(result.total).toBe(2600)
    expect(result.truncated).toBe(false)
    expect(result.notDue).toBe(2600)
  })
})
