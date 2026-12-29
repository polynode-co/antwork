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

import { DAILY_POST_CAPS, capTierFromUser, countRecentPublishes, dailyCapFor, dailyCapForPost } from '@/lib/posts/daily-cap'

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8')
const PUBLISH = read('src/app/api/posts/publish/[platform]/route.ts')
const INDEXES = JSON.parse(read('firestore.indexes.json')) as {
  indexes: Array<{ collectionGroup: string; queryScope: string; fields: Array<{ fieldPath: string }> }>
}

beforeEach(() => {
  jest.clearAllMocks()
  where.mockReturnValue(query)
})

describe('DAILY_POST_CAPS', () => {
  const PLATFORMS = ['x', 'threads', 'instagram', 'linkedin', 'facebook', 'tiktok', 'pinterest', 'youtube', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack'] as const

  it('caps every platform on both tiers', () => {
    for (const tier of ['free', 'paid'] as const) {
      expect(Object.keys(DAILY_POST_CAPS[tier]).sort()).toEqual([...PLATFORMS].sort())
    }
  })

  it('never gives a paying account less than a free one', () => {
    for (const p of PLATFORMS) expect(dailyCapFor(p, 'paid')).toBeGreaterThanOrEqual(dailyCapFor(p, 'free'))
  })

  it("holds TikTok to 15 on every plan, TikTok's own usual per-creator limit (#3631)", () => {
    expect(dailyCapFor('tiktok', 'free')).toBe(15)
    expect(dailyCapFor('tiktok', 'paid')).toBe(15)
  })

  it('leaves the other paid caps where they were before #3631', () => {
    expect(DAILY_POST_CAPS.paid).toMatchObject({
      x: 50, threads: 150, instagram: 50, linkedin: 50, facebook: 35, pinterest: 25, youtube: 25,
      bluesky: 150, discord: 150, mastodon: 150, telegram: 150, google_business: 25, slack: 150,
    })
  })

  it('keeps X tight on free, where the shared API quota is', () => {
    expect(dailyCapFor('x', 'free')).toBe(5)
  })

  it('leaves free Instagram room for 50 posts a day', () => {
    expect(dailyCapFor('instagram', 'free')).toBeGreaterThanOrEqual(50)
  })
})

describe('dailyCapForPost', () => {
  // Free X went from 15 to 5 on 2026-11-02 (#2397); posts queued before that
  // then failed at publish, one an hour, for a free account.
  const before = Date.parse('2026-11-02T09:00:00Z')
  const after = Date.parse('2026-11-02T15:00:00Z')

  it('keeps the old cap for a post created before the cap was lowered', () => {
    expect(dailyCapForPost('x', 'free', before)).toBe(15)
  })

  it("uses today's cap for a post created after", () => {
    expect(dailyCapForPost('x', 'free', after)).toBe(dailyCapFor('x', 'free'))
  })

  it("uses today's cap when the creation time is unknown", () => {
    expect(dailyCapForPost('x', 'free', null)).toBe(dailyCapFor('x', 'free'))
  })

  it('leaves platforms and tiers whose cap was not lowered alone', () => {
    expect(dailyCapForPost('x', 'paid', before)).toBe(dailyCapFor('x', 'paid'))
    expect(dailyCapForPost('linkedin', 'free', before)).toBe(dailyCapFor('linkedin', 'free'))
  })

  // #3631: paid TikTok went from 25 to 15. A TikTok queued under 25 still
  // publishes under 25 (TikTok decides on it); a new one is held to 15.
  it('keeps 25 for a paid TikTok queued before the cap was lowered, and 15 after', () => {
    expect(dailyCapFor('tiktok', 'paid')).toBe(15)
    expect(dailyCapForPost('tiktok', 'paid', Date.parse('2026-11-30T09:00:00Z'))).toBe(25)
    expect(dailyCapForPost('tiktok', 'paid', Date.parse('2026-12-22T00:00:00Z'))).toBe(15)
    expect(dailyCapForPost('tiktok', 'paid', null)).toBe(15)
    expect(dailyCapForPost('tiktok', 'free', Date.parse('2026-11-30T09:00:00Z'))).toBe(15)
  })

  it('is what the publish route enforces', () => {
    expect(PUBLISH).toMatch(/dailyCapForPost\(platform, tier, createdAt\)/)
  })
})

describe('capTierFromUser', () => {
  it('is paid with an account subscription', () => {
    expect(capTierFromUser({ accountSubscriptionId: 'sub_1' })).toBe('paid')
  })
  it('is paid when comped (unlimited allowance)', () => {
    expect(capTierFromUser({ accountAllowance: null })).toBe('paid')
  })
  it('is free otherwise, and when the document is missing', () => {
    expect(capTierFromUser({ plan: 'free', subscriptionStatus: 'active' })).toBe('free')
    expect(capTierFromUser(undefined)).toBe('free')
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
  const capAt = PUBLISH.indexOf('const recent = await countRecentPublishes(accountId);')

  it('checks the cap after the account checks and before publishing', () => {
    expect(capAt).toBeGreaterThan(PUBLISH.indexOf('if (!accountUsable) {'))
    expect(capAt).toBeLessThan(PUBLISH.indexOf('result = await publishWithPlatform('))
  })

  it('treats an unreadable count as under the cap', () => {
    expect(PUBLISH.slice(capAt, capAt + 200)).toMatch(/if \(recent !== null\) \{/)
  })

  it('fails the post as daily_cap, not retryable, and says to schedule later', () => {
    const branch = PUBLISH.slice(capAt, capAt + 3000)
    expect(branch).toMatch(/'daily_cap'/)
    expect(branch).toMatch(/retryable: false/)
    expect(branch).toMatch(/status: 'failed'/)
    expect(branch).toMatch(/Schedule this post for later/)
  })

  it('answers 200 so Cloud Tasks does not count a refusal as a failed attempt', () => {
    const branch = PUBLISH.slice(capAt, capAt + 3000)
    expect(branch).toMatch(/\{ status: 200 \}/)
    expect(branch).not.toMatch(/status: 429/)
  })

  it('logs a capped post outside the publish-failure metric', () => {
    expect(PUBLISH).toMatch(/outcome: reason === 'daily_cap' \|\| reason === 'youtube_upload_reserve' \|\| reason === 'youtube_already_approved' \? 'capped' : 'failed'/)
  })
})
