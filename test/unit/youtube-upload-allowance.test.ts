import fs from 'node:fs'
import path from 'node:path'

/**
 * Paid plans get priority on YouTube's shared daily upload allowance (#3493):
 * Antwork counts the day's uploads, keeps a reserve for workspaces on a paid
 * plan, holds the rest until the reset, and releases paid ones first.
 */

const verify = jest.fn()
jest.mock('@/lib/cron-auth', () => ({ verifyCloudSchedulerRequest: () => verify() }))

const requeue = jest.fn()
jest.mock('@/lib/posts/retry-post', () => ({ requeueFailedPost: (...a: unknown[]) => requeue(...a) }))

jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => {}) }))

/** Plans by workspace, for the cron's reads: `workspaces/{id}.ownerId` → `users/{id}`. */
let plans: Record<string, 'paid' | 'free' | 'trial' | 'unreadable'> = {}
let cronDocs: { id: string; data: () => Record<string, unknown>; ref: { update: jest.Mock } }[] = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'posts') {
        const q = { where: () => q, orderBy: () => q, limit: () => q, get: async () => ({ size: cronDocs.length, docs: cronDocs }) }
        return q
      }
      return {
        doc: (id: string) => ({
          get: async () => {
            if (name === 'workspaces') {
              if (plans[id] === 'unreadable') throw new Error('UNAVAILABLE')
              return { data: () => ({ ownerId: `owner-${id}` }) }
            }
            const plan = plans[id.replace('owner-', '')]
            if (plan === 'paid') return { data: () => ({ proSubscriptionId: 'sub_1', proStatus: 'active' }) }
            if (plan === 'trial') return { data: () => ({ proTrialEndsAt: new Date(Date.now() + 86_400_000).toISOString() }) }
            return { data: () => ({}) }
          },
        }),
      }
    },
  }),
}))

import type { Firestore } from 'firebase-admin/firestore'
import { Timestamp } from 'firebase-admin/firestore'
import { GET } from '@/app/api/cron/retry-our-side-failures/route'
import {
  UNPAID_RELEASE_DELAY_MS,
  YOUTUBE_UPLOAD_ALLOWANCE,
  mayUseAllowance,
  pacificDayKey,
  releaseOrder,
  takeYouTubeUploadSlot,
  workspaceHasPaidPlan,
  youtubeAllowanceGaveUp,
  youtubeAllowanceWait,
} from '@/lib/posts/youtube-upload-allowance'
import { nextPacificMidnight, waitingUntil } from '@/lib/posts/our-side-failure'
import { failureKind } from '@/lib/posts/failure-kind'
import { isYouTubeProjectUploadQuota } from '@/lib/platforms/common/error-parser'
import { readPublishOutcome } from '@/lib/posts/publish-outcome'
import { serializePost } from '@/lib/api-v1/serialize'
import { needsYou } from '@/components/posts/shared/post-sections'
import type { ScheduledPost } from '@/types/database'

const THRESHOLD = YOUTUBE_UPLOAD_ALLOWANCE.dailyLimit - YOUTUBE_UPLOAD_ALLOWANCE.paidReserve

/**
 * A Firestore with one counter collection and serialised transactions: a
 * transaction's read and write run without another one between them, which is
 * what Firestore guarantees by retrying a transaction whose read went stale.
 */
function counterDb(initial: Record<string, number> = {}, opts: { failing?: boolean } = {}) {
  const counts = { ...initial }
  let chain: Promise<unknown> = Promise.resolve()
  const db = {
    collection: () => ({ doc: (day: string) => ({ day }) }),
    runTransaction: (fn: (tx: unknown) => Promise<unknown>) => {
      if (opts.failing) return Promise.reject(new Error('DEADLINE_EXCEEDED'))
      const run = chain.then(() =>
        fn({
          get: async (ref: { day: string }) => ({
            exists: ref.day in counts,
            data: () => ({ count: counts[ref.day] }),
          }),
          set: (ref: { day: string }, data: { count: number }) => {
            counts[ref.day] = data.count
          },
        }),
      )
      chain = run.catch(() => {})
      return run
    },
  }
  return { db: db as unknown as Firestore, counts }
}

describe('the allowance numbers', () => {
  it('default to a limit of 100 with 35 kept for paid plans', () => {
    expect(YOUTUBE_UPLOAD_ALLOWANCE).toEqual({ dailyLimit: 100, paidReserve: 35 })
  })
})

describe('mayUseAllowance', () => {
  it('lets everyone send below the threshold', () => {
    expect(mayUseAllowance(0, false)).toBe(true)
    expect(mayUseAllowance(THRESHOLD - 1, false)).toBe(true)
    expect(mayUseAllowance(THRESHOLD - 1, true)).toBe(true)
  })

  it('lets only paid workspaces send at the threshold and past it', () => {
    expect(mayUseAllowance(THRESHOLD, false)).toBe(false)
    expect(mayUseAllowance(THRESHOLD, true)).toBe(true)
    expect(mayUseAllowance(YOUTUBE_UPLOAD_ALLOWANCE.dailyLimit + 3, true)).toBe(true)
  })

  it('follows other numbers when Google changes the limit', () => {
    expect(mayUseAllowance(150, false, { dailyLimit: 200, paidReserve: 40 })).toBe(true)
    expect(mayUseAllowance(160, false, { dailyLimit: 200, paidReserve: 40 })).toBe(false)
  })
})

describe('takeYouTubeUploadSlot', () => {
  const now = new Date('2026-11-27T18:00:00Z')
  const day = pacificDayKey(now)

  it('counts every upload it lets through, the first of the day included', async () => {
    const { db, counts } = counterDb()
    expect(await takeYouTubeUploadSlot(db, false, now)).toEqual({ send: true, day })
    expect(await takeYouTubeUploadSlot(db, true, now)).toEqual({ send: true, day })
    expect(counts[day]).toBe(2)
  })

  it('holds an unpaid upload at the threshold until the next reset, without counting it', async () => {
    const { db, counts } = counterDb({ [day]: THRESHOLD })
    expect(await takeYouTubeUploadSlot(db, false, now)).toEqual({ send: false, retryAfter: nextPacificMidnight(now) })
    expect(counts[day]).toBe(THRESHOLD)
  })

  it('still sends a paid upload at the threshold', async () => {
    const { db, counts } = counterDb({ [day]: THRESHOLD })
    expect(await takeYouTubeUploadSlot(db, true, now)).toMatchObject({ send: true })
    expect(counts[day]).toBe(THRESHOLD + 1)
  })

  it('gives the last unreserved slot to one of two uploads at the same moment', async () => {
    const { db, counts } = counterDb({ [day]: THRESHOLD - 1 })
    const [a, b] = await Promise.all([takeYouTubeUploadSlot(db, false, now), takeYouTubeUploadSlot(db, false, now)])
    expect([a.send, b.send].sort()).toEqual([false, true])
    expect(counts[day]).toBe(THRESHOLD)
  })

  it('starts again from zero on the next Pacific day', async () => {
    const { db } = counterDb({ [day]: THRESHOLD + 10 })
    const tomorrow = new Date(nextPacificMidnight(now).getTime() + 60_000)
    expect(await takeYouTubeUploadSlot(db, false, tomorrow)).toEqual({ send: true, day: pacificDayKey(tomorrow) })
  })

  it('sends the upload when the count cannot be read', async () => {
    const { db } = counterDb({}, { failing: true })
    expect(await takeYouTubeUploadSlot(db, false, now)).toEqual({ send: true, day: null })
  })
})

describe('pacificDayKey', () => {
  it('turns over at midnight in Los Angeles, not UTC', () => {
    expect(pacificDayKey(new Date('2026-11-27T07:59:00Z'))).toBe('2026-11-26')
    expect(pacificDayKey(new Date('2026-11-27T08:00:00Z'))).toBe('2026-11-27')
  })

  it('follows the daylight-saving change', () => {
    // Summer time (UTC-7) until 2 a.m. on 1 November 2026, winter time (UTC-8) after.
    expect(pacificDayKey(new Date('2026-11-01T06:59:00Z'))).toBe('2026-10-31')
    expect(pacificDayKey(new Date('2026-11-01T07:00:00Z'))).toBe('2026-11-01')
    expect(pacificDayKey(new Date('2026-11-02T07:59:00Z'))).toBe('2026-11-01')
    expect(pacificDayKey(new Date('2026-11-02T08:00:00Z'))).toBe('2026-11-02')
    // And back to summer time on 8 March 2026.
    expect(pacificDayKey(new Date('2026-03-08T07:59:00Z'))).toBe('2026-03-07')
    expect(pacificDayKey(new Date('2026-03-09T06:59:00Z'))).toBe('2026-03-08')
    expect(pacificDayKey(new Date('2026-03-09T07:00:00Z'))).toBe('2026-03-09')
  })

  it('names the day a held upload is released into', () => {
    const now = new Date('2026-11-01T06:30:00Z')
    expect(pacificDayKey(nextPacificMidnight(now))).toBe('2026-11-01')
  })
})

describe('workspaceHasPaidPlan', () => {
  const db = (jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => Firestore }).getAdminDb()

  it('is a live paid subscription, not a trial nor Free', async () => {
    plans = { p: 'paid', t: 'trial', f: 'free', u: 'unreadable' }
    expect(await workspaceHasPaidPlan(db, 'p')).toBe(true)
    expect(await workspaceHasPaidPlan(db, 't')).toBe(false)
    expect(await workspaceHasPaidPlan(db, 'f')).toBe(false)
    expect(await workspaceHasPaidPlan(db, 'u')).toBeNull()
  })
})

describe('releaseOrder', () => {
  it('puts paid YouTube uploads first and the others last, marked later', async () => {
    const items = [
      { id: 'free-yt', youtube: true, paid: false },
      { id: 'x', youtube: false, paid: false },
      { id: 'paid-yt', youtube: true, paid: true },
    ]
    const isPaid = jest.fn(async (i: (typeof items)[number]) => i.paid)
    const order = await releaseOrder(items, isPaid)
    expect(order.map((o) => [o.item.id, o.later])).toEqual([
      ['paid-yt', false],
      ['x', false],
      ['free-yt', true],
    ])
    // Plans are read for YouTube uploads only.
    expect(isPaid).toHaveBeenCalledTimes(2)
  })
})

describe('retry-our-side-failures cron after a reset', () => {
  const doc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data, ref: { update: jest.fn() } })
  const mark = () => ({
    firstAt: Timestamp.fromMillis(Date.now() - 60 * 60 * 1000),
    attempts: 0,
    kind: 'youtube_upload_quota',
    retryAfter: Timestamp.fromMillis(Date.now() - 60 * 1000),
  })

  beforeEach(() => {
    verify.mockReset().mockResolvedValue(true)
    requeue.mockReset().mockResolvedValue({})
  })

  it('releases paid workspaces first and the others a few minutes later', async () => {
    plans = { free: 'free', paid: 'paid', trial: 'trial' }
    cronDocs = [
      doc('free-1', { status: 'failed', platform: 'youtube', workspaceId: 'free', ourSideFailure: mark() }),
      doc('trial-1', { status: 'failed', platform: 'youtube', workspaceId: 'trial', ourSideFailure: mark() }),
      doc('paid-1', { status: 'failed', platform: 'youtube', workspaceId: 'paid', ourSideFailure: mark() }),
    ]
    const before = Date.now()
    expect(await (await GET()).json()).toMatchObject({ requeued: 3 })
    expect(requeue.mock.calls.map((c) => c[0].id)).toEqual(['paid-1', 'free-1', 'trial-1'])
    expect(requeue.mock.calls[0][4]).toBeUndefined()
    for (const call of requeue.mock.calls.slice(1)) {
      expect((call[4] as Date).getTime()).toBeGreaterThanOrEqual(before + UNPAID_RELEASE_DELAY_MS)
    }
  })

  it('releases at once when the plan cannot be read', async () => {
    plans = { gone: 'unreadable' }
    cronDocs = [doc('a', { status: 'failed', platform: 'youtube', workspaceId: 'gone', ourSideFailure: mark() })]
    await GET()
    expect(requeue.mock.calls[0][4]).toBeUndefined()
  })
})

describe('what a held upload says', () => {
  const retryAfter = new Date('2026-11-28T08:05:00Z')
  const held = youtubeAllowanceWait(retryAfter)

  it('says it is waiting and when it goes out', () => {
    expect(held.errorMessage).toMatch(/^Waiting for/)
    expect(held.actionableAdvice).toContain('2026-11-28 08:05 UTC')
    expect(held.actionableAdvice).toMatch(/nothing to do/)
  })

  it("does not blame the user's channel or connection, and pitches no upgrade", () => {
    const text = `${held.errorMessage} ${held.actionableAdvice}`.toLowerCase()
    expect(text).toContain('your channel and connection are fine')
    for (const word of ['upgrade', 'paid', 'plan', 'pro ', 'reconnect']) expect(text).not.toContain(word)
    const gaveUp = youtubeAllowanceGaveUp()
    for (const word of ['upgrade', 'paid', 'plan', 'reconnect']) {
      expect(`${gaveUp.errorMessage} ${gaveUp.actionableAdvice}`.toLowerCase()).not.toContain(word)
    }
  })

  it('reads as the project allowance everywhere: ours, never the channel limit', () => {
    expect(isYouTubeProjectUploadQuota(held.errorMessage)).toBe(true)
    expect(failureKind('youtube', held)).toBe('ours')
    expect(isYouTubeProjectUploadQuota(youtubeAllowanceGaveUp().errorMessage)).toBe(true)
  })
})

describe('waitingUntil', () => {
  const now = Date.parse('2026-11-27T20:00:00Z')
  const post = (over: Record<string, unknown> = {}, mark: Record<string, unknown> = {}) => ({
    status: 'failed',
    ourSideFailure: {
      firstAt: Timestamp.fromMillis(now - 60 * 60 * 1000),
      attempts: 0,
      kind: 'youtube_upload_quota',
      retryAfter: Timestamp.fromDate(new Date('2026-11-28T08:05:00Z')),
      ...mark,
    },
    ...over,
  })

  it('is the reset for a failed post waiting on it', () => {
    expect(waitingUntil(post(), now)?.toISOString()).toBe('2026-11-28T08:05:00.000Z')
  })

  it('reads dates as the browser holds them too', () => {
    expect(waitingUntil(post({}, { retryAfter: new Date('2026-11-28T08:05:00Z') }), now)).not.toBeNull()
    expect(waitingUntil(post({}, { retryAfter: '2026-11-28T08:05:00Z' }), now)).not.toBeNull()
  })

  it('is null once published, for an X failure, and past the retry window', () => {
    expect(waitingUntil(post({ status: 'published' }), now)).toBeNull()
    expect(waitingUntil(post({}, { kind: undefined }), now)).toBeNull()
    expect(waitingUntil(post({}, { firstAt: Timestamp.fromMillis(now - 3 * 24 * 60 * 60 * 1000) }), now)).toBeNull()
    expect(waitingUntil({ status: 'failed' }, now)).toBeNull()
  })

  it('reads as waiting in the publish toast, the API and Needs you', () => {
    const data = { ...post(), platform: 'youtube', platformStatus: { youtube: youtubeAllowanceWait(new Date('2026-11-28T08:05:00Z')) } }
    expect(readPublishOutcome(data, new Date(now))).toEqual({ state: 'waiting', until: new Date('2026-11-28T08:05:00Z'), kind: 'youtube_upload_quota' })
    const realNow = Date.now()
    const live = { ...data, ourSideFailure: { ...data.ourSideFailure, firstAt: Timestamp.fromMillis(realNow), retryAfter: Timestamp.fromMillis(realNow + 3_600_000) } }
    expect(serializePost('p1', live).error).toMatchObject({ waitingUntil: new Date(realNow + 3_600_000).toISOString() })
    expect(needsYou(live as unknown as ScheduledPost)).toBe(false)
    expect(needsYou({ ...live, ourSideFailure: undefined } as unknown as ScheduledPost)).toBe(true)
  })
})

describe('the publish route', () => {
  const PUBLISH = fs.readFileSync(path.join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')
  const holdAt = PUBLISH.indexOf('const slot = await takeYouTubeUploadSlot(')

  it('decides at send time: after the account checks, before the claim and the call to YouTube', () => {
    const claimAt = PUBLISH.indexOf('const claim = await claimPublish(')
    expect(holdAt).toBeGreaterThan(PUBLISH.indexOf('if (!accountUsable) {'))
    expect(holdAt).toBeLessThan(claimAt)
    expect(holdAt).toBeLessThan(PUBLISH.indexOf('result = await publishWithPlatform('))
    // A delivery that finds the claim taken sends nothing, so its slot goes back.
    expect(PUBLISH.slice(claimAt, claimAt + 600)).toMatch(/if \(!claim\) \{[\s\S]*returnYouTubeUploadSlot\(adminDb, youtubeSlotDay\)/)
  })

  it('treats an unreadable plan as paid, so the upload is sent', () => {
    expect(PUBLISH).toMatch(/await workspaceHasPaidPlan\(adminDb, workspaceId, workspaceOwnerId\)\) \?\? true/)
  })

  it('waits like YouTube’s own refusal: marked for the cron with the reset as retryAfter', () => {
    const branch = PUBLISH.slice(holdAt, holdAt + 2500)
    expect(branch).toMatch(/kind: 'youtube_upload_quota'/)
    expect(branch).toMatch(/retryAfter: Timestamp\.fromDate\(slot\.retryAfter\)/)
    expect(branch).toMatch(/'youtube_upload_reserve'/)
    expect(branch).toMatch(/retry_after: waits \? slot\.retryAfter\.toISOString\(\)/)
  })

  it("keeps a hold out of the publish-failure alert", () => {
    expect(PUBLISH).toMatch(/reason === 'daily_cap' \|\| reason === 'youtube_upload_reserve' \|\| reason === 'youtube_already_approved' \? 'capped'/)
  })

  it('only holds YouTube uploads', () => {
    expect(PUBLISH.slice(holdAt - 400, holdAt)).toMatch(/if \(platform === 'youtube'\) \{/)
  })
})
