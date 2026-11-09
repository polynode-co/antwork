/**
 * `postingCapacity`: the `postsLeftToday` / `nextFreeAt` get_post_context
 * answers per account, so an agent posting on its own stops listing recent
 * posts to count the day's quota. It reads only what the answer needs.
 */

let committed: Date[] = []
let statusFilters: Array<[string, string, unknown]> = []
let reads = 0
let readFails = false

function makeQuery() {
  const mine: Array<[string, string, unknown]> = []
  const q: Record<string, unknown> = {}
  Object.assign(q, {
    where: (field: string, op: string, value: unknown) => {
      mine.push([field, op, value])
      if (field === 'status') statusFilters.push([field, op, value])
      return q
    },
    orderBy: () => q,
    select: () => q,
    get: async () => {
      reads++
      if (readFails) throw new Error('FAILED_PRECONDITION: index')
      const ms = (v: unknown) => (v as { toMillis: () => number }).toMillis()
      const from = mine.find(([f, op]) => f === 'scheduledFor' && op === '>=')
      const to = mine.find(([f, op]) => f === 'scheduledFor' && op === '<=')
      const docs = committed
        .filter((at) => (!from || at.getTime() >= ms(from[2])) && (!to || at.getTime() <= ms(to[2])))
        .map((at, i) => ({ id: `p${i}`, get: () => ({ toDate: () => at }) }))
      return { docs }
    },
  })
  return q
}

jest.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: () => ({
      where: (...args: [string, string, unknown]) => (makeQuery().where as (...a: unknown[]) => unknown)(...args),
    }),
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import { postingCapacity } from '@/lib/posts/daily-cap'

const MIN = 60_000
const HOUR = 60 * MIN
const NOW = Date.parse('2026-11-09T10:00:00Z')
const base = { accountId: 'a1', workspaceId: 'w1', tier: 'free' as const, posting: null, now: NOW }

beforeEach(() => {
  committed = []
  statusFilters = []
  reads = 0
  readFails = false
})

describe('postingCapacity', () => {
  it('room and no gap rule: now, with no read', async () => {
    const out = await postingCapacity({ ...base, platform: 'linkedin', remaining: 4 })
    expect(out).toEqual({ postsLeftToday: 4, nextFreeAt: new Date(NOW).toISOString(), limitSource: 'plan' })
    expect(reads).toBe(0)
  })

  it('room on X: the 30-minute gap moves it past a post just booked', async () => {
    committed = [new Date(NOW + 10 * MIN)]
    const out = await postingCapacity({ ...base, platform: 'x', remaining: 2 })
    expect(out).toEqual({ postsLeftToday: 2, nextFreeAt: new Date(NOW + 40 * MIN).toISOString(), limitSource: 'plan' })
    expect(reads).toBe(1)
  })

  it("the owner's own gap applies on any platform", async () => {
    committed = [new Date(NOW - 20 * MIN)]
    const out = await postingCapacity({ ...base, platform: 'linkedin', posting: { minGapMinutes: 60 }, remaining: 3 })
    expect(out?.nextFreeAt).toBe(new Date(NOW + 40 * MIN).toISOString())
  })

  it('a full day: the first time a post leaves the rolling window', async () => {
    // Free X: 5 a day. Published every hour from 8h ago.
    committed = [8, 7, 6, 5, 4].map((h) => new Date(NOW - h * HOUR))
    const out = await postingCapacity({ ...base, platform: 'x', remaining: 0 })
    expect(out?.postsLeftToday).toBe(0)
    // The oldest leaves the 24h span (plus the publish slack) a minute after 16h from now.
    const at = Date.parse(out!.nextFreeAt!)
    expect(at).toBeGreaterThan(NOW + 16 * HOUR)
    expect(at).toBeLessThan(NOW + 17 * HOUR)
  })

  it("the owner's lower daily limit is the one counted down, and says so", async () => {
    // Free X allows 5; the owner set 3 and three went out in the last hours.
    committed = [3, 2, 1].map((h) => new Date(NOW - h * HOUR))
    const out = await postingCapacity({ ...base, platform: 'x', posting: { maxPostsPerDay: 3 }, remaining: 0 })
    expect(out?.limitSource).toBe('owner')
    // Room again once the oldest of the three leaves the window: ~21h, not when the plan's 5 would allow.
    const at = Date.parse(out!.nextFreeAt!)
    expect(at).toBeGreaterThan(NOW + 21 * HOUR)
    expect(at).toBeLessThan(NOW + 22 * HOUR)
    // An owner limit at or above the plan's cap is not the one that binds.
    const plan = await postingCapacity({ ...base, platform: 'x', posting: { maxPostsPerDay: 50 }, remaining: 2 })
    expect(plan?.limitSource).toBe('plan')
  })

  it('counts committed posts only: a draft with a proposed time takes no room', async () => {
    committed = [new Date(NOW + 10 * MIN)]
    await postingCapacity({ ...base, platform: 'x', remaining: 2 })
    expect(statusFilters).toEqual([['status', 'in', ['scheduled', 'published']]])
  })

  it('a failed read is no hint, not an error', async () => {
    readFails = true
    await expect(postingCapacity({ ...base, platform: 'x', remaining: 0 })).resolves.toBeNull()
  })
})
