/**
 * The daily cap at commit time, not only at publish time.
 *
 * An AI could schedule a burst of posts in a minute, and the cap failed the excess hours
 * later at publish, on X and
 * Threads alike. The model never heard about the limit. Refused at commit, the
 * first post over the cap comes back with `daily_cap_reached`.
 *
 * An account scheduling a full day on the same hours each day could still
 * lose one post a day: the commit check left out the post
 * exactly 24 hours earlier, and the publish check, which counts `publishedAt`
 * a second or two after `scheduledFor`, counted it. The commit window now
 * carries publish slack and also checks the posts after the new one.
 */

type Doc = { id: string; at: Date }

let committed: Doc[] = []
let queued = 0
let storedPost: Record<string, unknown> | undefined
let owner: Record<string, unknown> | undefined
let readFails = false
let filters: Array<[string, string, unknown]> = []
const allFilters: Array<Array<[string, string, unknown]>> = []

function makeQuery() {
  const mine: Array<[string, string, unknown]> = []
  const q: Record<string, unknown> = {}
  Object.assign(q, {
    where: (field: string, op: string, value: unknown) => {
      mine.push([field, op, value])
      filters = mine
      return q
    },
    orderBy: () => q,
    select: () => q,
    get: async () => {
      allFilters.push(mine)
      if (readFails) throw new Error('FAILED_PRECONDITION: index')
      const ms = (v: unknown) => (v as { toMillis: () => number }).toMillis()
      const from = mine.find(([f, op]) => f === 'scheduledFor' && op === '>=')
      const to = mine.find(([f, op]) => f === 'scheduledFor' && op === '<=')
      const docs = committed
        .filter((d) => (!from || d.at.getTime() >= ms(from[2])) && (!to || d.at.getTime() <= ms(to[2])))
        .map((d) => ({ id: d.id, get: () => ({ toDate: () => d.at }) }))
      return { docs }
    },
    count: () => ({
      get: async () => {
        if (readFails) throw new Error('FAILED_PRECONDITION: index')
        return { data: () => ({ count: queued }) }
      },
    }),
  })
  return q
}

jest.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: (name: string) => ({
      where: (...args: [string, string, unknown]) => (makeQuery().where as (...a: unknown[]) => unknown)(...args),
      doc: () => ({ get: async () => ({ data: () => (name === 'users' ? owner : storedPost) }) }),
    }),
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import {
  assertDailyCapRoom,
  dailyCapConflict,
  dailyCapMessage,
  dailyCapRefusalPayload,
  isDailyCapRefusal,
  nextFreeSlot,
  PUBLISH_SLACK_MS,
  QUEUED_POST_CAPS,
} from '@/lib/posts/daily-cap'
import { reportServerError } from '@/lib/server-error-reporting'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const AT = new Date('2026-10-15T12:00:00Z')

// The mechanics below were written on a 15-a-day grid. Free X is 5 a
// day, so they run on TikTok, whose free cap is 15; `keeps free X at 5` pins X itself.
const P = 'tiktok'

async function refusal(input: Partial<Parameters<typeof assertDailyCapRoom>[0]> = {}) {
  try {
    await assertDailyCapRoom({ ownerId: 'u1', workspaceId: 'ws1', accountId: 'acc-x', platform: P, deliverAt: AT, ...input })
    return null
  } catch (error) {
    if (isDailyCapRefusal(error)) return error
    throw error
  }
}

/** `n` posts spread over the hours before AT, all inside its 24 hours. */
function before(n: number): Doc[] {
  return Array.from({ length: n }, (_, i) => ({ id: `b${i}`, at: new Date(AT.getTime() - (i + 1) * HOUR) }))
}

/** A full day: 15 posts at the same UTC hours every day. */
const GRID_HOURS = [0, 2, 3, 5, 6, 8, 10, 11, 12, 14, 16, 17, 19, 21, 22]
function grid(fromDay: string, days: number): Doc[] {
  const start = new Date(`${fromDay}T00:00:00Z`).getTime()
  const out: Doc[] = []
  for (let d = 0; d < days; d++) for (const h of GRID_HOURS) out.push({ id: `g${d}-${h}`, at: new Date(start + d * DAY + h * HOUR) })
  return out
}

beforeEach(() => {
  jest.clearAllMocks()
  committed = []
  queued = 0
  storedPost = undefined
  owner = {}
  readFails = false
  filters = []
  allFilters.length = 0
})

describe('assertDailyCapRoom', () => {
  it('keeps free X at 5 a day: the 6th is refused', async () => {
    committed = before(4)
    expect(await refusal({ platform: 'x' })).toBeNull()
    committed = before(5)
    expect(dailyCapRefusalPayload((await refusal({ platform: 'x' }))!)).toMatchObject({ dailyCap: 5, platform: 'x' })
  })

  it('lets the 15th post of the day through and refuses the 16th on a free account', async () => {
    committed = before(14)
    expect(await refusal()).toBeNull()
    committed = before(15)
    const r = await refusal()
    expect(r).not.toBeNull()
    expect(dailyCapRefusalPayload(r!)).toMatchObject({ error: 'daily_cap_reached', dailyCap: 15, capTier: 'free', platform: P })
  })

  it('gives a paying account the higher cap', async () => {
    owner = { accountSubscriptionId: 'sub_1' }
    committed = before(15)
    expect(await refusal({ platform: 'linkedin' })).toBeNull()
  })

  // #3631: TikTok's own per-creator limit is "typically around 15 posts per
  // day", shared by every app, so a paid plan gets no more than Free there.
  it("refuses a paid account's 16th TikTok post in 24 hours with the next free time, and offers no upgrade", async () => {
    owner = { accountSubscriptionId: 'sub_1' }
    committed = before(14)
    expect(await refusal()).toBeNull()
    committed = before(15)
    const r = await refusal()
    expect(r).not.toBeNull()
    const payload = dailyCapRefusalPayload(r!)
    expect(payload).toMatchObject({ error: 'daily_cap_reached', dailyCap: 15, capTier: 'paid', platform: 'tiktok', retryable: false })
    expect(payload.nextFreeAt).toBe(new Date(AT.getTime() - 15 * HOUR + DAY + PUBLISH_SLACK_MS + 60 * 1000).toISOString())
    expect(payload).not.toHaveProperty('upgradeUrl')
    expect(payload.message).not.toMatch(/paid plan|upgrade/i)
  })

  it('offers a free TikTok account no paid plan for more TikToks either', async () => {
    committed = before(15)
    const r = await refusal()
    const payload = dailyCapRefusalPayload(r!)
    expect(payload).toMatchObject({ dailyCap: 15, capTier: 'free' })
    expect(payload).not.toHaveProperty('upgradeUrl')
    expect(dailyCapMessage(r!)).not.toMatch(/paid plan/)
  })

  it('reads committed posts of this account only, a day either side of delivery', async () => {
    await refusal()
    const first = allFilters[0]
    expect(first).toEqual(
      expect.arrayContaining([
        ['accountId', '==', 'acc-x'],
        ['status', 'in', ['scheduled', 'published']],
        ['workspaceId', '==', 'ws1'],
      ])
    )
    const ms = (op: string) => (first.find(([f, o]) => f === 'scheduledFor' && o === op)![2] as { toMillis: () => number }).toMillis()
    expect(ms('>=')).toBe(AT.getTime() - DAY - PUBLISH_SLACK_MS)
    expect(ms('<=')).toBe(AT.getTime() + DAY + PUBLISH_SLACK_MS)
  })

  it('counts a post exactly 24 hours earlier, which is still in the publish window when this one fires', async () => {
    // A real case: 14 posts in the day before, plus the one at
    // the same hour yesterday, published 1.7s late.
    committed = [...before(14), { id: 'yesterday', at: new Date(AT.getTime() - DAY) }]
    const r = await refusal()
    expect(r?.side).toBe('before')
  })

  it('refuses a post that would push a post already scheduled after it over the cap', async () => {
    // 14 posts between AT-8h and AT-1.5h: AT itself sees 14, so its own day
    // has room. The post at AT+2h sees the same 14, and AT would be its 15th.
    const later = { id: 'later', at: new Date(AT.getTime() + 2 * HOUR) }
    const spanOfLater = Array.from({ length: 14 }, (_, i) => ({ id: `l${i}`, at: new Date(AT.getTime() - HOUR - (i + 1) * 30 * 60 * 1000) }))
    committed = [...spanOfLater, later]
    const r = await refusal()
    expect(r?.side).toBe('after')
    expect(dailyCapMessage(r!)).toMatch(/after this time/)
  })

  it('names the earliest free time in the refusal', async () => {
    committed = before(15)
    const r = await refusal()
    // The oldest of the 15 is AT-15h; it leaves the span at AT+9h+slack.
    const expected = new Date(AT.getTime() - 15 * HOUR + DAY + PUBLISH_SLACK_MS + 60 * 1000)
    expect(r?.nextFreeAt?.toISOString()).toBe(expected.toISOString())
    expect(dailyCapRefusalPayload(r!)).toMatchObject({ nextFreeAt: expected.toISOString(), retryable: false })
    expect(dailyCapMessage(r!)).toContain('2026-10-15 21:11 UTC')
  })

  it('a full 15-a-day grid is refused at schedule time with no slot in two days', async () => {
    committed = grid('2026-10-20', 8)
    const target = new Date('2026-10-22T05:00:00Z')
    // Re-committing the 05:00 post that failed at publish on 2026-10-22.
    storedPost = { status: 'scheduled', accountId: 'acc-x', platform: P, scheduledFor: target }
    const r = await refusal({ postId: 'g2-5', accountId: undefined, platform: undefined, deliverAt: target })
    expect(r).not.toBeNull()
    expect(r!.nextFreeAt).toBeNull()
    expect(dailyCapMessage(r!)).toMatch(/spread them out so no 24 hours holds more than 15/)
  })

  it('does not count a post against itself when it is rescheduled inside the window', async () => {
    committed = [...before(14), { id: 'p1', at: new Date(AT.getTime() - 30 * 60 * 1000) }]
    storedPost = { status: 'scheduled', scheduledFor: new Date(AT.getTime() - 30 * 60 * 1000), accountId: 'acc-x', platform: P }
    expect(await refusal({ postId: 'p1', accountId: undefined, platform: undefined })).toBeNull()
  })

  it('reads the account and platform off the stored post when the caller sends neither', async () => {
    storedPost = { status: 'draft', accountId: 'acc-x', platform: P }
    committed = before(15)
    expect(await refusal({ postId: 'p1', accountId: undefined, platform: undefined })).not.toBeNull()
  })

  it('fails open, and reports, when the posts cannot be read', async () => {
    readFails = true
    expect(await refusal()).toBeNull()
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'commit.daily_cap_count')
  })

  it('skips a post with no account', async () => {
    committed = before(99)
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
    storedPost = { status: 'scheduled', scheduledFor: new Date(AT.getTime() - 48 * HOUR), accountId: 'acc-x', platform: P }
    queued = QUEUED_POST_CAPS.free
    expect(await refusal({ postId: 'p1', accountId: undefined, platform: undefined })).toBeNull()
  })
})

describe('dailyCapConflict / nextFreeSlot', () => {
  const t = AT.getTime()

  it('allows a post just outside the slack, refuses one inside it', () => {
    const fourteen = before(14).map((d) => d.at.getTime())
    expect(dailyCapConflict([...fourteen, t - DAY - PUBLISH_SLACK_MS - 1], t, 15)).toBeNull()
    expect(dailyCapConflict([...fourteen, t - DAY - PUBLISH_SLACK_MS], t, 15)).toBe('before')
  })

  it('finds a slot only where both the span before and the posts after have room', () => {
    // 15 posts in the hours before t: the first free minute is when the oldest leaves the span.
    const times = before(15).map((d) => d.at.getTime())
    const slot = nextFreeSlot(times, t, t + 2 * DAY, 15)
    expect(slot?.getTime()).toBe(t - 15 * HOUR + DAY + PUBLISH_SLACK_MS + 60 * 1000)
  })
})
