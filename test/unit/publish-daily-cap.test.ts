import fs from 'node:fs'
import path from 'node:path'

/**
 * The per-account daily cap on X (2026-10-13).
 *
 * All X posts share one app-wide API quota, so one account can spend it for everyone.
 */

const where = jest.fn()
const count = jest.fn()
const query = { where, count }
where.mockReturnValue(query)

jest.mock('@/lib/firebase-admin', () => ({
  adminDb: { collection: jest.fn(() => query) },
}))

import { DAILY_POST_CAP, countRecentPublishes } from '@/lib/posts/daily-cap'

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8')
const PUBLISH = read('src/app/api/posts/publish/[platform]/route.ts')
const INDEXES = JSON.parse(read('firestore.indexes.json')) as {
  indexes: Array<{ collectionGroup: string; queryScope: string; fields: Array<{ fieldPath: string }> }>
}

beforeEach(() => {
  jest.clearAllMocks()
  where.mockReturnValue(query)
})

describe('DAILY_POST_CAP', () => {
  it('caps X and nothing else', () => {
    expect(DAILY_POST_CAP).toEqual({ x: 15 })
  })
})

describe('countRecentPublishes', () => {
  it("counts this account's published posts over the last 24 hours", async () => {
    count.mockReturnValue({ get: () => Promise.resolve({ data: () => ({ count: 7 }) }) })
    const now = Date.UTC(2026, 9, 13, 12)
    expect(await countRecentPublishes('acc-1', now)).toBe(7)

    expect(where).toHaveBeenNthCalledWith(1, 'accountId', '==', 'acc-1')
    expect(where).toHaveBeenNthCalledWith(2, 'status', '==', 'published')
    const [field, op, since] = where.mock.calls[2]
    expect([field, op]).toEqual(['publishedAt', '>='])
    expect(since.toMillis()).toBe(now - 24 * 60 * 60 * 1000)
  })

  it('fails open when the count cannot be read', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    count.mockReturnValue({ get: () => Promise.reject(new Error('FAILED_PRECONDITION: index building')) })
    expect(await countRecentPublishes('acc-1')).toBeNull()
  })

  it('has the composite index its query needs', () => {
    const match = INDEXES.indexes.find(
      (i) =>
        i.collectionGroup === 'posts' &&
        i.queryScope === 'COLLECTION' &&
        i.fields.map((f) => f.fieldPath).join(',') === 'accountId,status,publishedAt'
    )
    expect(match).toBeDefined()
  })
})

describe('the publish route', () => {
  const capAt = PUBLISH.indexOf('const dailyCap = DAILY_POST_CAP[platform];')

  it('checks the cap after the account checks and before publishing', () => {
    expect(capAt).toBeGreaterThan(PUBLISH.indexOf('if (!accountUsable) {'))
    expect(capAt).toBeLessThan(PUBLISH.indexOf('result = await publishWithPlatform('))
  })

  it('treats an unreadable count as under the cap', () => {
    expect(PUBLISH.slice(capAt, capAt + 400)).toMatch(/recent !== null && recent >= dailyCap/)
  })

  it('fails the post as daily_cap, not retryable, and says to schedule later', () => {
    const branch = PUBLISH.slice(capAt, capAt + 2000)
    expect(branch).toMatch(/'daily_cap'/)
    expect(branch).toMatch(/retryable: false/)
    expect(branch).toMatch(/status: 'failed'/)
    expect(branch).toMatch(/Schedule this post for later/)
  })
})
