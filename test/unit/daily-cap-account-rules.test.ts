/**
 * The account owner's own posting rules (`posting` on the account), held by
 * the same commit check as the platform caps, and the next free weekly slot.
 *
 * Without them an agent has to enforce limits Antwork does not know about (a
 * maximum of posts per rolling day) and pick the first slot under the daily
 * cap by hand.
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

import { DAILY_POST_CAPS } from '@/lib/posts/daily-cap-limits'
import {
  assertDailyCapRoom,
  capRefusal,
  capRuleBroken,
  dailyCapMessage,
  dailyCapRefusalPayload,
  findNextPostingSlot,
  gapConflict,
  isDailyCapRefusal,
  nextFreeSlot,
  proposedTimeConflict,
  queueStatus,
} from '@/lib/posts/daily-cap'

const MIN = 60 * 1000
const HOUR = 60 * MIN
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

const hoursBefore = (...hs: number[]) => hs.map((h, i) => ({ id: `b${i}`, at: new Date(AT.getTime() - h * HOUR) }))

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

describe('maxPostsPerDay', () => {
  it('refuses the 5th post in 24 hours with account_limit_reached when the owner set 4', async () => {
    committed = hoursBefore(1, 2, 3)
    expect(await refusal({ posting: { maxPostsPerDay: 4 } })).toBeNull()
    committed = hoursBefore(1, 2, 3, 4)
    const r = await refusal({ posting: { maxPostsPerDay: 4 } })
    expect(r).not.toBeNull()
    const body = dailyCapRefusalPayload(r!)
    expect(body).toMatchObject({ error: 'account_limit_reached', reason: 'per_day', dailyCap: 4, retryable: false })
    // Free again once the oldest of the four leaves the 24 hours (plus slack).
    expect(typeof body.nextFreeAt).toBe('string')
    expect(dailyCapMessage(r!)).toContain("owner set a limit of 4 posts")
  })

  it('reports the platform cap, not the owner limit, when the platform is what is full', async () => {
    committed = Array.from({ length: 15 }, (_, i) => ({ id: `p${i}`, at: new Date(AT.getTime() - (i + 1) * 30 * MIN) }))
    const r = await refusal({ posting: { maxPostsPerDay: 20 } })
    expect(dailyCapRefusalPayload(r!)).toMatchObject({ error: 'daily_cap_reached', dailyCap: DAILY_POST_CAPS.free.x })
  })

  it('without settings behaves exactly as before', async () => {
    committed = hoursBefore(1, 2, 3, 4)
    expect(await refusal({ posting: null })).toBeNull()
  })
})

describe('minGapMinutes', () => {
  it('refuses a post closer than the gap, either side, and names the gap', async () => {
    committed = [{ id: 'near', at: new Date(AT.getTime() - 20 * MIN) }]
    const r = await refusal({ posting: { minGapMinutes: 60 } })
    expect(dailyCapRefusalPayload(r!)).toMatchObject({ error: 'account_limit_reached', reason: 'min_gap', minGapMinutes: 60 })
    expect(dailyCapRefusalPayload(r!).nextFreeAt).toBe(new Date(AT.getTime() + 40 * MIN).toISOString())
    committed = [{ id: 'after', at: new Date(AT.getTime() + 59 * MIN) }]
    expect(await refusal({ posting: { minGapMinutes: 60 } })).not.toBeNull()
    committed = [{ id: 'far', at: new Date(AT.getTime() - 60 * MIN) }]
    expect(await refusal({ posting: { minGapMinutes: 60 } })).toBeNull()
  })

  it('gapConflict and nextFreeSlot agree on the edge', () => {
    const t = AT.getTime()
    expect(gapConflict([t], t + 30 * MIN, 30 * MIN)).toBe(false)
    expect(gapConflict([t], t + 29 * MIN, 30 * MIN)).toBe(true)
    expect(nextFreeSlot([t], t, t + 2 * HOUR, 15, 30 * MIN)?.toISOString()).toBe(new Date(t + 30 * MIN).toISOString())
  })
})

describe('#3482: both owner limits broken at once', () => {
  // Owner limits: 3 a day and 240 minutes apart. Three posts in the 24 hours
  // before, the last 20 minutes ago: this post breaks both.
  const posting = { maxPostsPerDay: 3, minGapMinutes: 240 }
  const both = () => [...hoursBefore(10, 15), { id: 'near', at: new Date(AT.getTime() - 20 * MIN) }]

  it('names each limit in the message and lifts both in the hint', async () => {
    committed = both()
    const r = await refusal({ platform: 'facebook', posting })
    expect(r).not.toBeNull()
    expect(r!.reasons).toEqual(['per_day', 'min_gap'])
    const body = dailyCapRefusalPayload(r!)
    expect(body).toMatchObject({ error: 'account_limit_reached', reason: 'per_day', reasons: ['per_day', 'min_gap'], minGapMinutes: 240, dailyCap: 3 })
    const message = dailyCapMessage(r!)
    expect(message).toContain('a limit of 3 posts in any 24 hours')
    expect(message).toContain('at least 240 minutes between its posts')
    expect(body.cadenceHint).toContain('"maxPostsPerDay": null, "minGapMinutes": null')
    expect(body.message).toContain('"maxPostsPerDay": null, "minGapMinutes": null')
  })

  it('the proposed-time warning names both too', async () => {
    committed = both()
    // `posting` passes through to assertDailyCapRoom; the mock cannot serve the account read.
    const input = { ownerId: 'u1', workspaceId: 'ws1', accountId: 'acc-x', platform: 'facebook', at: AT, posting }
    const warning = await proposedTimeConflict(input as Parameters<typeof proposedTimeConflict>[0])
    expect(warning).toMatchObject({ code: 'account_limit_reached' })
    expect(warning!.message).toContain('"maxPostsPerDay": null, "minGapMinutes": null')
  })

  it('the batch preflight refusal (capRefusal on a final layout) names both', () => {
    const times = both().map((d) => d.at.getTime())
    const rules = { platform: 'facebook', tier: 'paid' as const, posting }
    const broken = capRuleBroken(times, AT.getTime(), rules)
    expect(broken).toMatchObject({ platformSide: null, gapHit: true })
    expect(capRefusal(broken!, times, AT.getTime(), rules).reasons).toEqual(['per_day', 'min_gap'])
  })

  it('one limit broken still names only that one', async () => {
    committed = hoursBefore(5, 10, 15)
    const perDay = await refusal({ posting })
    expect(perDay!.reasons).toEqual(['per_day'])
    expect(dailyCapRefusalPayload(perDay!).cadenceHint).toContain('{"maxPostsPerDay": null}')
    expect(dailyCapMessage(perDay!)).not.toContain('minutes between')
    committed = [{ id: 'near', at: new Date(AT.getTime() - 20 * MIN) }]
    const gap = await refusal({ posting })
    expect(gap!.reasons).toEqual(['min_gap'])
    expect(dailyCapRefusalPayload(gap!).cadenceHint).toContain('{"minGapMinutes": null}')
    expect(dailyCapMessage(gap!)).not.toContain('posts in any 24 hours')
  })
})

describe('a batch held to its final layout (movingPostIds)', () => {
  it('leaves out the times of posts still to move, and counts the rest', async () => {
    // Owner limit 4 a day, four posts in the 24 hours before: full, unless one of them is moving out.
    committed = hoursBefore(1, 2, 3, 4)
    expect(await refusal({ posting: { maxPostsPerDay: 4 } })).not.toBeNull()
    expect(await refusal({ posting: { maxPostsPerDay: 4 }, movingPostIds: ['b0'] })).toBeNull()
    expect(await refusal({ posting: { maxPostsPerDay: 4 }, movingPostIds: ['other'] })).not.toBeNull()
  })

  it('applies to the minimum gap too', async () => {
    committed = [{ id: 'near', at: new Date(AT.getTime() - 20 * MIN) }]
    expect(await refusal({ posting: { minGapMinutes: 60 }, movingPostIds: ['near'] })).toBeNull()
  })
})

describe('findNextPostingSlot', () => {
  // Thursday 2026-10-15 12:00 UTC = 14:00 in Madrid (CEST, +2).
  const base = {
    accountId: 'acc-x',
    workspaceId: 'ws1',
    platform: 'x',
    ownerId: 'u1',
    horizonMs: 30 * 24 * HOUR,
    now: AT.getTime(),
  }

  it('refuses with no_posting_slots when the account has none', async () => {
    const r = await findNextPostingSlot({ ...base, posting: { maxPostsPerDay: 3 } })
    expect(r).toMatchObject({ ok: false, code: 'no_posting_slots' })
  })

  // An agent asking for the next available slot after the daily cap, on an
  // account with no slots, gets a time it can use.
  it('names the soonest time the limits allow when there are no slots', async () => {
    const free = await findNextPostingSlot({ ...base, posting: null })
    expect(free).toMatchObject({ ok: false, code: 'no_posting_slots', soonestAt: new Date(AT.getTime() + MIN).toISOString() })
    committed = hoursBefore(1, 2, 3)
    const full = await findNextPostingSlot({ ...base, posting: { maxPostsPerDay: 3 } })
    expect(full.ok).toBe(false)
    if (!full.ok) {
      // The oldest of the three (3h ago) leaves the span 21h from now, plus slack.
      expect(full.soonestAt).toBe(new Date(AT.getTime() + 21 * HOUR + 10 * MIN + MIN).toISOString())
      expect(full.message).toContain('`soonestAt`')
    }
  })

  it('picks the next slot in the account zone, skipping one already taken', async () => {
    const posting = { timezone: 'Europe/Madrid', slots: [{ day: 4, time: '19:30' }, { day: 5, time: '09:00' }] }
    let r = await findNextPostingSlot({ ...base, posting })
    expect(r).toMatchObject({ ok: true, slot: { day: 4, time: '19:30' } })
    if (r.ok) expect(r.at.toISOString()).toBe('2026-10-15T17:30:00.000Z')
    committed = [{ id: 'taken', at: new Date('2026-10-15T17:30:00Z') }]
    r = await findNextPostingSlot({ ...base, posting })
    if (r.ok) expect(r.at.toISOString()).toBe('2026-10-16T07:00:00.000Z')
    expect(r.ok).toBe(true)
  })

  it('falls back to the workspace zone, then UTC', async () => {
    const slots = [{ day: 4, time: '19:30' }]
    const ws = await findNextPostingSlot({ ...base, posting: { slots }, workspaceTimeZone: 'America/New_York' })
    if (ws.ok) expect(ws.at.toISOString()).toBe('2026-10-15T23:30:00.000Z')
    const utc = await findNextPostingSlot({ ...base, posting: { slots } })
    if (utc.ok) expect(utc.at.toISOString()).toBe('2026-10-15T19:30:00.000Z')
    expect(ws.ok && utc.ok).toBe(true)
  })

  it('skips a slot the owner limit or gap would refuse', async () => {
    const posting = { slots: [{ day: 4, time: '13:00' }, { day: 4, time: '15:00' }], minGapMinutes: 90 }
    committed = [{ id: 'p', at: new Date('2026-10-15T12:30:00Z') }]
    const r = await findNextPostingSlot({ ...base, posting })
    if (r.ok) expect(r.slot.time).toBe('15:00')
    expect(r.ok).toBe(true)
  })

  it('answers no_free_slot when every slot is taken over the horizon', async () => {
    const posting = { slots: [{ day: 4, time: '13:00' }] }
    committed = Array.from({ length: 6 }, (_, w) => ({ id: `w${w}`, at: new Date(Date.UTC(2026, 9, 15 + 7 * w, 13)) }))
    const r = await findNextPostingSlot({ ...base, horizonMs: 30 * 24 * HOUR, posting })
    expect(r).toMatchObject({ ok: false, code: 'no_free_slot' })
  })
})

describe('proposedTimeConflict', () => {
  const input = { ownerId: 'u1', workspaceId: 'ws1', accountId: 'acc-x', platform: 'x', at: AT }

  it('is null when schedule_post would accept the time', async () => {
    committed = hoursBefore(1, 2)
    expect(await proposedTimeConflict(input)).toBeNull()
  })

  // prd 2026-11-01: an agent learnt about a full X day one refusal at a time,
  // and re-created the post after each, leaving duplicate drafts.
  it('names the refusal and the time that fits, for a draft that only proposes one', async () => {
    committed = Array.from({ length: 15 }, (_, i) => ({ id: `p${i}`, at: new Date(AT.getTime() - (i + 1) * 30 * MIN) }))
    const note = await proposedTimeConflict(input)
    expect(note).toMatchObject({ code: 'daily_cap_reached' })
    expect(typeof note!.nextFreeAt).toBe('string')
    expect(String(note!.message)).toContain('Do not create the post again')
  })

  it('fails open on a read error', async () => {
    readFails = true
    expect(await proposedTimeConflict(input)).toBeNull()
  })
})

describe('queueStatus', () => {
  // Thursday 2026-10-15 12:00 UTC. Slots every day at 09:00 and 18:00 UTC.
  const every = [1, 2, 3, 4, 5, 6, 7].flatMap((day) => [{ day, time: '09:00' }, { day, time: '18:00' }]) as never
  const input = { accountId: 'acc-x', workspaceId: 'ws1', platform: 'linkedin', tier: 'free' as const, now: AT.getTime() }

  it('is null without slots', async () => {
    expect(await queueStatus({ ...input, posting: null })).toBeNull()
    expect(await queueStatus({ ...input, posting: { maxPostsPerDay: 3 } })).toBeNull()
  })

  // Without this an autonomous client tops up a queue with one schedule call
  // per post, finding each free slot by trying it.
  it('counts the slots, the taken ones, and how many more posts fit, filled in turn', async () => {
    committed = [{ id: 'taken', at: new Date('2026-10-15T18:00:00Z') }]
    const q = await queueStatus({ ...input, posting: { slots: every, timezone: 'UTC' } })
    // From 12:01 Thursday to 12:00 the next Thursday: 14 slots.
    expect(q).toMatchObject({ days: 7, timezone: 'UTC', slots: 14, taken: 1, free: 13 })
    expect(q!.nextFree[0]).toBe('2026-10-16T09:00:00.000Z')
  })

  it("stops counting where the owner's own daily limit is full", async () => {
    const q = await queueStatus({ ...input, posting: { slots: every, timezone: 'UTC', maxPostsPerDay: 1 } })
    // One post per rolling 24h, and a slot exactly 24h after a filled one is
    // inside its publish window (PUBLISH_SLACK_MS), so the fill steps
    // 18:00 today → 09:00 two days on (18:00 tomorrow is exactly 24h) → ...: 5 in the week.
    expect(q!.free).toBe(5)
    expect(q!.nextFree.slice(0, 2)).toEqual(['2026-10-15T18:00:00.000Z', '2026-10-17T09:00:00.000Z'])
  })
})
