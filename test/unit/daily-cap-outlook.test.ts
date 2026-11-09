/**
 * What the web shows for an account's daily cap ("N of M posts left in the
 * next 24h") and the monthly quota. The figures are the server's
 * (`dailyCapOutlook`, `getPostQuotaSnapshot`); the view only decides how they
 * read.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

let published = 0
let scheduled = 0
let owner: Record<string, unknown> | undefined
let scheduledFails = false
const queries: Array<Array<[string, string, unknown]>> = []

function makeQuery() {
  const mine: Array<[string, string, unknown]> = []
  queries.push(mine)
  const q: Record<string, unknown> = {}
  Object.assign(q, {
    where: (field: string, op: string, value: unknown) => {
      mine.push([field, op, value])
      return q
    },
    orderBy: (field: string, direction: string) => {
      mine.push([field, 'orderBy', direction])
      return q
    },
    count: () => ({
      get: async () => {
        const status = mine.find(([f]) => f === 'status')?.[2]
        if (status === 'scheduled' && scheduledFails) throw new Error('FAILED_PRECONDITION: index')
        return { data: () => ({ count: status === 'scheduled' ? scheduled : published }) }
      },
    }),
  })
  return q
}

jest.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: () => ({
      where: (...args: [string, string, unknown]) => (makeQuery().where as (...a: unknown[]) => unknown)(...args),
      doc: () => ({ get: async () => ({ data: () => owner }) }),
    }),
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import { dailyCapOutlook, DAILY_POST_CAPS } from '@/lib/posts/daily-cap'
import { dailyCapView, monthlyQuotaView } from '@/lib/limits/limits-view'

const NOW = Date.parse('2026-10-23T12:00:00Z')
const X = { id: 'acc-x', platform: 'x', workspaceId: 'ws1' }

beforeEach(() => {
  published = 0
  scheduled = 0
  owner = {}
  scheduledFails = false
  queries.length = 0
})

describe('dailyCapOutlook', () => {
  it('subtracts published and scheduled posts from the tier cap', async () => {
    published = 2
    scheduled = 1
    const out = await dailyCapOutlook(X, 'owner', NOW)
    expect(out).toEqual({
      limit: DAILY_POST_CAPS.free.x,
      limitSource: 'plan',
      windowHours: 24,
      tier: 'free',
      publishedLast24h: 2,
      remaining: DAILY_POST_CAPS.free.x - 3,
      scheduledNext24h: 1,
      leftNext24h: DAILY_POST_CAPS.free.x - 3,
    })
  })

  it('counts scheduled posts in the next 24 hours on this account and workspace', async () => {
    await dailyCapOutlook(X, 'owner', NOW)
    const q = queries.find((f) => f.some(([k, , v]) => k === 'status' && v === 'scheduled'))!
    expect(q).toEqual(
      expect.arrayContaining([
        ['accountId', '==', 'acc-x'],
        ['workspaceId', '==', 'ws1'],
      ]),
    )
    const ms = (op: string) => (q.find(([k, o]) => k === 'scheduledFor' && o === op)![2] as { toMillis: () => number }).toMillis()
    expect(ms('>=')).toBe(NOW)
    expect(ms('<=')).toBe(NOW + 24 * 60 * 60 * 1000)
  })

  // A count with no order asks for an ascending scheduledFor index that does
  // not exist, and fails open on every call.
  it('asks for an index that firestore.indexes.json declares', async () => {
    await dailyCapOutlook(X, 'owner', NOW)
    const q = queries.find((f) => f.some(([k, , v]) => k === 'status' && v === 'scheduled'))!
    const equalities = q.filter(([, op]) => op === '==').map(([k]) => k)
    const order = q.find(([, op]) => op === 'orderBy')
    expect(order).toEqual(['scheduledFor', 'orderBy', 'desc'])
    const indexes = JSON.parse(readFileSync(join(process.cwd(), 'firestore.indexes.json'), 'utf8')).indexes as Array<{
      collectionGroup: string
      fields: Array<{ fieldPath: string; order?: string }>
    }>
    const wanted = [...equalities.map((f) => `${f}:ASCENDING`), 'scheduledFor:DESCENDING']
    const declared = indexes
      .filter((i) => i.collectionGroup === 'posts')
      .map((i) => i.fields.map((f) => `${f.fieldPath}:${f.order}`))
    expect(declared).toContainEqual(wanted)
  })

  it('uses the paid cap for a paying owner and never goes below zero', async () => {
    owner = { accountSubscriptionId: 'sub_1' }
    published = DAILY_POST_CAPS.paid.x
    scheduled = 5
    const out = await dailyCapOutlook(X, 'owner', NOW)
    expect(out?.limit).toBe(DAILY_POST_CAPS.paid.x)
    expect(out?.leftNext24h).toBe(0)
  })

  it('leaves the figure out when the scheduled count cannot be read', async () => {
    scheduledFails = true
    const out = await dailyCapOutlook(X, 'owner', NOW)
    expect(out?.publishedLast24h).toBe(0)
    expect(out).not.toHaveProperty('leftNext24h')
    expect(dailyCapView(out)).toBeNull()
  })

  it('is null for a platform with no cap', async () => {
    expect(await dailyCapOutlook({ ...X, platform: 'myspace' }, 'owner', NOW)).toBeNull()
  })
})

describe('dailyCapView', () => {
  const outlook = (limit: number, left: number) => ({
    limit,
    windowHours: 24 as const,
    tier: 'free' as const,
    publishedLast24h: limit - left,
    remaining: left,
    scheduledNext24h: 0,
    leftNext24h: left,
  })

  it('reads full at zero, low at a fifth or less, ok above', () => {
    expect(dailyCapView(outlook(15, 0))).toEqual({ left: 0, limit: 15, level: 'full' })
    expect(dailyCapView(outlook(15, 3))?.level).toBe('low')
    expect(dailyCapView(outlook(15, 4))?.level).toBe('ok')
    expect(dailyCapView(outlook(50, 10))?.level).toBe('low')
    expect(dailyCapView(outlook(50, 11))?.level).toBe('ok')
  })

  it('says nothing without a figure', () => {
    expect(dailyCapView(null)).toBeNull()
    expect(dailyCapView(undefined)).toBeNull()
  })
})

describe('monthlyQuotaView', () => {
  const posts = { plan: 'usage', used: 0, limit: null, remaining: null, cycleStart: '', cycleEnd: '' }

  it('says there is no monthly limit when the plan has none', () => {
    expect(monthlyQuotaView(posts)).toEqual({ kind: 'none' })
  })

  it('shows the count when a plan has a limit', () => {
    expect(monthlyQuotaView({ ...posts, used: 12, limit: 30, remaining: 18 })).toEqual({ kind: 'count', used: 12, limit: 30 })
  })

  it('shows nothing when the count is unknown, or before it loads', () => {
    expect(monthlyQuotaView({ ...posts, limit: 30, remaining: 30, usageUnavailable: true })).toBeNull()
    expect(monthlyQuotaView(null)).toBeNull()
  })
})
