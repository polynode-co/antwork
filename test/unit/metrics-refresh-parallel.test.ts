/**
 * The metrics refresh measures due posts concurrently, bounded globally and
 * per platform, and still accounts for every one of them.
 *
 * One at a time, a post takes about a second, so a run cannot get through
 * every due post before the next tick.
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

import { createSemaphore } from '@/lib/semaphore'
import { fetchAllPostMetrics } from '@/lib/services/metrics-refresh-service'

describe('fetchAllPostMetrics refreshes due posts concurrently', () => {
  beforeAll(() => {
    const now = Date.now()
    const platforms = ['linkedin', 'facebook', 'instagram', 'threads', 'tiktok']
    // 40 posts an hour old and never measured, so all of them are due (X is
    // left out: a free X post is only due at its checkpoints).
    for (let i = 0; i < 40; i++) {
      const data = {
        status: 'published',
        publishedAt: new Date(now - 3_600_000 + i * 1000),
        platform: platforms[i % platforms.length],
        workspaceId: `w${i % 4}`,
      }
      docs.push({ id: `p${i}`, data: () => data, ref: { id: `p${i}` } })
    }
  })

  it('accounts for every due post and defers none', async () => {
    const result = await fetchAllPostMetrics(30)
    expect(result.total).toBe(40)
    expect(result.notDue).toBe(0)
    expect(result.skipped).toBe(40)
    expect(result.deferred).toBe(0)
    expect(result.truncated).toBe(false)
  })

  it('reads each workspace’s accounts once, however many of its posts run at once', () => {
    expect([...accountReads].sort()).toEqual(['w0', 'w1', 'w2', 'w3'])
  })
})

describe('createSemaphore', () => {
  it('never lets more than the limit run, and hands a freed slot to a waiter', async () => {
    const sem = createSemaphore(3)
    let active = 0
    let peak = 0
    const task = async () => {
      await sem.acquire()
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 5))
      active--
      sem.release()
    }
    await Promise.all(Array.from({ length: 20 }, task))
    expect(peak).toBe(3)
    expect(active).toBe(0)
  })
})
