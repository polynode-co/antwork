/**
 * The daily cap at commit time, not only at publish time.
 *
 * An AI could schedule a burst of posts in a minute, and the cap failed the excess hours
 * later at publish, on X and
 * Threads alike. The model never heard about the limit. Refused at commit, the
 * first post over the cap comes back with `daily_cap_reached`.
 */

let committedInWindow = 0
let queued = 0
let storedPost: Record<string, unknown> | undefined
let owner: Record<string, unknown> | undefined
let countFails = false
const filters: Array<[string, string, unknown]> = []

const query: Record<string, unknown> = {}
Object.assign(query, {
  where: (field: string, op: string, value: unknown) => {
    filters.push([field, op, value])
    return query
  },
  orderBy: () => query,
  count: () => ({
    get: async () => {
      if (countFails) throw new Error('FAILED_PRECONDITION: index')
      const lastStatus = [...filters].reverse().find(([f]) => f === 'status')
      const queueQuery = lastStatus?.[1] === '==' && lastStatus?.[2] === 'scheduled'
      return { data: () => ({ count: queueQuery ? queued : committedInWindow }) }
    },
  }),
})

jest.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: (name: string) => ({
      ...query,
      doc: () => ({ get: async () => ({ data: () => (name === 'users' ? owner : storedPost) }) }),
    }),
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import { assertDailyCapRoom, dailyCapRefusalPayload, isDailyCapRefusal, QUEUED_POST_CAPS } from '@/lib/posts/daily-cap'
import { reportServerError } from '@/lib/server-error-reporting'

const AT = new Date('2026-10-15T12:00:00Z')

async function refusal(input: Partial<Parameters<typeof assertDailyCapRoom>[0]> = {}) {
  try {
    await assertDailyCapRoom({ ownerId: 'u1', workspaceId: 'ws1', accountId: 'acc-x', platform: 'x', deliverAt: AT, ...input })
    return null
  } catch (error) {
    if (isDailyCapRefusal(error)) return error
    throw error
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  committedInWindow = 0
  queued = 0
  storedPost = undefined
  owner = {}
  countFails = false
  filters.length = 0
})

describe('assertDailyCapRoom', () => {
  it('lets the 15th X post of the day through and refuses the 16th on a free account', async () => {
    committedInWindow = 14
    expect(await refusal()).toBeNull()
    committedInWindow = 15
    const r = await refusal()
    expect(r).not.toBeNull()
    expect(dailyCapRefusalPayload(r!)).toMatchObject({ error: 'daily_cap_reached', dailyCap: 15, capTier: 'free', platform: 'x' })
  })

  it('gives a paying account the higher cap', async () => {
    owner = { accountSubscriptionId: 'sub_1' }
    committedInWindow = 15
    expect(await refusal()).toBeNull()
  })

  it('counts the 24 hours before delivery, on committed posts of this account only', async () => {
    await refusal()
    expect(filters).toEqual(
      expect.arrayContaining([
        ['accountId', '==', 'acc-x'],
        ['status', 'in', ['scheduled', 'published']],
        ['workspaceId', '==', 'ws1'],
      ])
    )
  })

  it('does not count a post against itself when it is rescheduled inside the window', async () => {
    storedPost = { status: 'scheduled', scheduledFor: new Date(AT.getTime() - 60 * 60 * 1000), accountId: 'acc-x', platform: 'x' }
    committedInWindow = 15
    expect(await refusal({ postId: 'p1', accountId: undefined, platform: undefined })).toBeNull()
  })

  it('reads the account and platform off the stored post when the caller sends neither', async () => {
    storedPost = { status: 'draft', accountId: 'acc-x', platform: 'x' }
    committedInWindow = 15
    expect(await refusal({ postId: 'p1', accountId: undefined, platform: undefined })).not.toBeNull()
  })

  it('fails open, and reports, when the count cannot be read', async () => {
    countFails = true
    expect(await refusal()).toBeNull()
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'commit.daily_cap_count')
  })

  it('skips a post with no account', async () => {
    committedInWindow = 999
    expect(await refusal({ accountId: undefined })).toBeNull()
  })

  it('refuses a post when the account already has a full queue, with its own code', async () => {
    queued = QUEUED_POST_CAPS.free
    const r = await refusal()
    expect(r).not.toBeNull()
    expect(dailyCapRefusalPayload(r!)).toMatchObject({ error: 'schedule_queue_full', dailyCap: 100, capTier: 'free' })
    // The AI must hear that retrying is pointless, and what a paid plan allows.
    expect(dailyCapRefusalPayload(r!)).toMatchObject({ retryable: false })
    expect(dailyCapRefusalPayload(r!).message).toMatch(/do not retry/)
    expect(dailyCapRefusalPayload(r!).message).toMatch(/1000 scheduled|1,000 scheduled/)
  })

  it('lets a paid account queue far more', async () => {
    owner = { accountSubscriptionId: 'sub_1' }
    queued = QUEUED_POST_CAPS.free
    expect(await refusal()).toBeNull()
  })

  it('does not count a post that is already scheduled against the queue when it moves', async () => {
    storedPost = { status: 'scheduled', scheduledFor: new Date(AT.getTime() - 48 * 60 * 60 * 1000), accountId: 'acc-x', platform: 'x' }
    queued = QUEUED_POST_CAPS.free
    expect(await refusal({ postId: 'p1', accountId: undefined, platform: undefined })).toBeNull()
  })
})
