/**
 * `get_performance`'s `coverage.notThroughAntwork`: how many posts the platform
 * listed that the report does not count, from reads Antwork already holds
 * (2026-11-06: TikTok listed 10, the report counted the 5 Antwork published).
 */
const docs: Record<string, unknown> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id: string) => `${name}/${id}` }),
    getAll: async (...refs: string[]) => refs.map((ref) => ({ data: () => docs[ref] })),
  }),
}))

import { loadReadbackGaps, readbackGap } from '@/lib/metrics/readback-gap'

const window = { from: '2026-10-08T00:00:00.000Z', to: '2026-11-06T23:59:59.999Z' }
const account = { id: 'tt1', platform: 'tiktok' }
const at = (day: number) => `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`
const read = (days: number[], fetchedAt = Date.parse('2026-11-06T12:00:00Z'), capped = false) => ({
  posts: days.map((d) => ({ publishedAt: at(d) })),
  fetchedAt,
  capped,
})

beforeEach(() => {
  for (const k of Object.keys(docs)) delete docs[k]
})

describe('readbackGap', () => {
  it('counts the listed posts in the window that Antwork did not publish', () => {
    const gap = readbackGap(account, read([1, 2, 3, 4, 5, 6]), [at(2), at(4)], window)
    expect(gap).toEqual({ accountId: 'tt1', platform: 'tiktok', posts: 4, atLeast: false, readAt: '2026-11-06T12:00:00.000Z' })
  })

  it('counts neither side after the read was made', () => {
    // The read is from Nov 3: the Antwork posts of Nov 5 and 6 are not in it.
    const gap = readbackGap(account, read([1, 2, 3], Date.parse('2026-11-03T12:00:00Z')), [at(1), at(5), at(6)], window)
    expect(gap?.posts).toBe(2)
  })

  it('says "at least" when a full read did not reach the window start', () => {
    expect(readbackGap(account, read([4, 5, 6], undefined, true), [], window)?.atLeast).toBe(true)
  })

  it('answers null when every listed post is Antwork\'s', () => {
    expect(readbackGap(account, read([2, 3]), [at(2), at(3)], window)).toBeNull()
  })
})

describe('loadReadbackGaps', () => {
  it('uses the newer of Home\'s and the drafting read', async () => {
    docs['account_recent_posts/tt1'] = { posts: read([1]).posts, fetchedAt: Date.parse('2026-11-02T00:00:00Z') }
    docs['account_draft_posts/tt1'] = { posts: read([1, 2, 3]).posts, fetchedAt: Date.parse('2026-11-05T00:00:00Z'), requested: 10 }
    const gaps = await loadReadbackGaps([account], [{ accountId: 'tt1', publishedAt: at(1) }], window)
    expect(gaps).toEqual([expect.objectContaining({ accountId: 'tt1', posts: 2, atLeast: false })])
  })

  it('knows nothing about an account without a stored read', async () => {
    expect(await loadReadbackGaps([account], [], window)).toEqual([])
  })
})
