/**
 * Failures on Antwork's side (such as its X spend cap): which ones are
 * retried for the owner, what the failure email says, and the hourly cron.
 */

const verify = jest.fn()
jest.mock('@/lib/cron-auth', () => ({ verifyCloudSchedulerRequest: () => verify() }))

const requeue = jest.fn()
jest.mock('@/lib/posts/retry-post', () => ({ requeueFailedPost: (...a: unknown[]) => requeue(...a) }))

const logInfo = jest.fn()
jest.mock('@/lib/log', () => ({ log: { info: (...a: unknown[]) => logInfo(...a), warn: jest.fn() } }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => {}) }))
jest.mock('@/lib/webhooks/emit', () => ({ emitPostEvent: jest.fn(async () => {}) }))

let docs: { id: string; data: () => Record<string, unknown>; ref: { update: jest.Mock } }[] = []
const where = jest.fn()
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const q = {
        where: (...a: unknown[]) => { where(...a); return q },
        orderBy: () => q,
        limit: () => q,
        get: async () => ({ size: docs.length, docs }),
      }
      return q
    },
  }),
}))

import { GET } from '@/app/api/cron/retry-our-side-failures/route'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { isRecoverableOnOurSide, nextPacificMidnight, ourSideFailureKind, ourSideRetryAfter, waitingUntil, withinOurSideWindow } from '@/lib/posts/our-side-failure'
import { failureKind } from '@/lib/posts/failure-kind'
import { googleQuotaKind, isYouTubeProjectUploadQuota, parsePlatformError } from '@/lib/platforms/common/error-parser'
import { firstPublishFailed } from '@/lib/emails/lifecycle/first-publish-failed'
import { PostingGuardRefusal } from '@/lib/posts/posting-guards'
import { DailyCapRefusal } from '@/lib/posts/daily-cap'
import { readPublishOutcome } from '@/lib/posts/publish-outcome'

const CAPPED = 'X API auth error (403): {"detail":"Your monthly spend cap has been reached.","type":"https://api.x.com/2/problems/spend-cap-reached"}'

describe('isRecoverableOnOurSide', () => {
  it("is our X spend cap and our X usage cap", () => {
    expect(isRecoverableOnOurSide('x', { statusCode: 403, errorMessage: CAPPED })).toBe(true)
    expect(isRecoverableOnOurSide('x', { statusCode: 402, errorMessage: 'X API error (402)' })).toBe(true)
  })

  it('is not a dead token, nor ours-but-lasting like TikTok\'s audit', () => {
    expect(isRecoverableOnOurSide('x', { statusCode: 403, errorMessage: 'X API auth error (403): token may be expired' })).toBe(false)
    expect(isRecoverableOnOurSide('tiktok', { statusCode: 403, errorMessage: 'unaudited_client_can_only_post_to_private_accounts' })).toBe(false)
  })
})

describe('the failure email', () => {
  const html = JSON.stringify(firstPublishFailed)

  it('reads failure_kind before reason, so an our-side failure never says reconnect', () => {
    expect(html.indexOf("failure_kind == 'ours'")).toBeGreaterThan(-1)
    expect(html.indexOf("failure_kind == 'ours'")).toBeLessThan(html.indexOf("== 'token_invalid'"))
  })

  it('says Antwork will publish it when the cron is retrying it', () => {
    expect(html).toContain('event.properties.auto_retry')
    expect(html).toContain('will publish the post for you')
  })
})

describe('retry-our-side-failures cron', () => {
  const doc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data, ref: { update: jest.fn() } })

  beforeEach(() => {
    verify.mockReset()
    requeue.mockReset()
    logInfo.mockReset()
    where.mockReset()
  })

  it('refuses anything but Cloud Scheduler', async () => {
    verify.mockResolvedValue(false)
    expect((await GET()).status).toBe(401)
    expect(requeue).not.toHaveBeenCalled()
  })

  it('requeues marked failed posts and counts the attempt, skipping ones no longer failed', async () => {
    verify.mockResolvedValue(true)
    docs = [
      doc('a', { status: 'failed', platform: 'x', workspaceId: 'w', ourSideFailure: { attempts: 2 } }),
      doc('b', { status: 'published', platform: 'x', workspaceId: 'w', ourSideFailure: { attempts: 1 } }),
    ]
    requeue.mockResolvedValue({})
    const res = await GET()
    expect(await res.json()).toMatchObject({ marked: 2, requeued: 1, skipped: 0 })
    expect(requeue).toHaveBeenCalledTimes(1)
    expect(requeue.mock.calls[0][2]).toBe('internal_retry')
    // #3041: named as Antwork's own retry on the post, not as the user's AI.
    expect(requeue.mock.calls[0][3]).toBe('internal_retry')
    expect(docs[0].ref.update).toHaveBeenCalledWith({ 'ourSideFailure.attempts': 3 })
    expect(where.mock.calls[0][0]).toBe('ourSideFailure.firstAt')
  })

  it('skips a post its plan or cap refuses, and keeps going', async () => {
    verify.mockResolvedValue(true)
    docs = [
      doc('a', { status: 'failed', platform: 'x', workspaceId: 'w' }),
      doc('b', { status: 'failed', platform: 'x', workspaceId: 'w' }),
    ]
    requeue.mockRejectedValueOnce(new Error('daily cap')).mockResolvedValueOnce({})
    const res = await GET()
    expect(await res.json()).toMatchObject({ requeued: 1, skipped: 1 })
    const fields = logInfo.mock.calls[0][1] as Record<string, unknown>
    for (const name of ['attempted', 'updated', 'failed']) expect(fields).not.toHaveProperty(name)
  })

  it("moves a post the burst guard refuses to the account's next free slot", async () => {
    // An outage leaves an account several failed posts; all retried "now", the
    // guard refused every one after the first.
    verify.mockResolvedValue(true)
    docs = [doc('a', { status: 'failed', platform: 'x', workspaceId: 'w' })]
    const slot = new Date(Date.now() + 30 * 60 * 1000)
    requeue
      .mockRejectedValueOnce(new PostingGuardRefusal({ code: 'posting_too_close', platform: 'x', nextAvailableAt: slot }))
      .mockResolvedValueOnce({})
    const res = await GET()
    expect(await res.json()).toMatchObject({ requeued: 1, skipped: 0 })
    expect(requeue).toHaveBeenCalledTimes(2)
    expect(requeue.mock.calls[1][4]).toBe(slot)
  })

  it('still skips a duplicate rather than rescheduling it', async () => {
    verify.mockResolvedValue(true)
    docs = [doc('a', { status: 'failed', platform: 'x', workspaceId: 'w' })]
    requeue.mockRejectedValueOnce(new PostingGuardRefusal({ code: 'duplicate_post', platform: 'x', duplicateOf: 'b' }))
    const res = await GET()
    expect(await res.json()).toMatchObject({ requeued: 0, skipped: 1 })
    expect(requeue).toHaveBeenCalledTimes(1)
  })

  it('follows the slot again when the named one is already taken further out', async () => {
    // The guard reads 30 minutes past the time asked, so its slot can collide
    // with a post booked beyond that.
    verify.mockResolvedValue(true)
    docs = [doc('a', { status: 'failed', platform: 'x', workspaceId: 'w' })]
    const first = new Date(Date.now() + 30 * 60 * 1000)
    const second = new Date(Date.now() + 60 * 60 * 1000)
    requeue
      .mockRejectedValueOnce(new PostingGuardRefusal({ code: 'posting_too_close', platform: 'x', nextAvailableAt: first }))
      .mockRejectedValueOnce(new PostingGuardRefusal({ code: 'posting_too_close', platform: 'x', nextAvailableAt: second }))
      .mockResolvedValueOnce({})
    expect(await (await GET()).json()).toMatchObject({ requeued: 1, skipped: 0 })
    expect(requeue.mock.calls.map((c) => c[4])).toEqual([undefined, first, second])
  })

  it('gives up after a bounded number of hops', async () => {
    verify.mockResolvedValue(true)
    docs = [doc('a', { status: 'failed', platform: 'x', workspaceId: 'w' })]
    requeue.mockRejectedValue(new PostingGuardRefusal({ code: 'posting_too_close', platform: 'x', nextAvailableAt: new Date() }))
    expect(await (await GET()).json()).toMatchObject({ requeued: 0, skipped: 1 })
    expect(requeue).toHaveBeenCalledTimes(13)
  })
})

// What YouTube answers an upload once the project's daily upload quota is spent (#3065).
const YT_PROJECT_QUOTA = `YouTube API error (429): {
  "error": {
    "code": 429,
    "message": "Quota exceeded for quota metric 'Video Uploads' and limit 'Video Uploads per day' of service 'youtube.googleapis.com' for consumer 'project_number:000000000000'.",
    "errors": [{ "message": "Quota exceeded", "domain": "global", "reason": "rateLimitExceeded" }],
    "status": "RESOURCE_EXHAUSTED"
  }
}`
const YT_CHANNEL_LIMIT = 'YouTube API error (400): {"error":{"code":400,"message":"The user has exceeded the number of videos they may upload.","errors":[{"reason":"uploadLimitExceeded"}]}}'

describe("YouTube's project upload quota", () => {
  it('is a daily quota, not the short-term rate limit its reason names', () => {
    expect(isYouTubeProjectUploadQuota(YT_PROJECT_QUOTA)).toBe(true)
    expect(googleQuotaKind(YT_PROJECT_QUOTA)).toBe('daily')
  })

  it("is not the channel's own upload limit, which stays the owner's", () => {
    expect(isYouTubeProjectUploadQuota(YT_CHANNEL_LIMIT)).toBe(false)
    expect(isRecoverableOnOurSide('youtube', { statusCode: 400, errorMessage: YT_CHANNEL_LIMIT })).toBe(false)
  })

  it('survives the parser clipping the message, and reads as ours, retried for the owner', () => {
    const parsed = parsePlatformError(new Error(YT_PROJECT_QUOTA), 'youtube')
    expect(isRecoverableOnOurSide('youtube', parsed)).toBe(true)
    expect(ourSideFailureKind('youtube', parsed)).toBe('youtube_upload_quota')
    expect(failureKind('youtube', parsed)).toBe('ours')
    expect(parsed.actionableAdvice).toContain('Antwork publishes this video for you')
  })

  it('is not X, and an X spend cap has no reset to wait for', () => {
    expect(ourSideFailureKind('x', { errorMessage: CAPPED })).toBeNull()
    expect(ourSideRetryAfter(null, new Date())).toBeNull()
  })
})

describe('nextPacificMidnight', () => {
  it('is the next midnight in Los Angeles plus a margin, in winter and summer time', () => {
    // 07:20 UTC in November is 23:20 the night before in Los Angeles (PST).
    expect(nextPacificMidnight(new Date('2026-11-19T07:20:00Z')).toISOString()).toBe('2026-11-19T08:05:00.000Z')
    // Just after midnight it waits for the next one.
    expect(nextPacificMidnight(new Date('2026-11-19T08:10:00Z')).toISOString()).toBe('2026-11-20T08:05:00.000Z')
    expect(nextPacificMidnight(new Date('2026-07-01T12:00:00Z')).toISOString()).toBe('2026-07-02T07:05:00.000Z')
  })

  it('follows the clock change', () => {
    // Noon PST on the Saturday before DST starts: midnight is still PST.
    expect(nextPacificMidnight(new Date('2026-03-07T20:00:00Z')).toISOString()).toBe('2026-03-08T08:05:00.000Z')
    // Noon PDT on the Saturday before DST ends: midnight is still PDT.
    expect(nextPacificMidnight(new Date('2026-10-31T19:00:00Z')).toISOString()).toBe('2026-11-01T07:05:00.000Z')
  })
})

describe('withinOurSideWindow', () => {
  const day = 24 * 60 * 60 * 1000
  it('gives a YouTube upload about three resets, and an X failure one day', () => {
    expect(withinOurSideWindow('youtube_upload_quota', 0, 2.5 * day)).toBe(true)
    expect(withinOurSideWindow('youtube_upload_quota', 0, 3.5 * day)).toBe(false)
    expect(withinOurSideWindow(undefined, 0, 0.5 * day)).toBe(true)
    expect(withinOurSideWindow(undefined, 0, 1.5 * day)).toBe(false)
  })
})

describe('retry-our-side-failures cron, posts waiting on a reset', () => {
  const doc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data, ref: { update: jest.fn() } })

  beforeEach(() => {
    verify.mockReset()
    requeue.mockReset()
    verify.mockResolvedValue(true)
    requeue.mockResolvedValue({})
  })

  it('leaves a YouTube upload alone until its retryAfter, then requeues it', async () => {
    const now = Date.now()
    const mark = (retryAfterMs: number) => ({
      firstAt: Timestamp.fromMillis(now - 60 * 60 * 1000),
      attempts: 0,
      kind: 'youtube_upload_quota',
      retryAfter: Timestamp.fromMillis(retryAfterMs),
    })
    docs = [
      doc('waiting', { status: 'failed', platform: 'youtube', workspaceId: 'w', ourSideFailure: mark(now + 60 * 60 * 1000) }),
      doc('due', { status: 'failed', platform: 'youtube', workspaceId: 'w', ourSideFailure: mark(now - 60 * 1000) }),
    ]
    expect(await (await GET()).json()).toMatchObject({ requeued: 1 })
    expect(requeue).toHaveBeenCalledTimes(1)
    expect(requeue.mock.calls[0][0].id).toBe('due')
  })

  it('keeps a YouTube upload past one day, but an X failure stops at one', async () => {
    const twoDaysAgo = Timestamp.fromMillis(Date.now() - 2 * 24 * 60 * 60 * 1000)
    docs = [
      doc('yt', { status: 'failed', platform: 'youtube', workspaceId: 'w', ourSideFailure: { firstAt: twoDaysAgo, attempts: 1, kind: 'youtube_upload_quota' } }),
      doc('x', { status: 'failed', platform: 'x', workspaceId: 'w', ourSideFailure: { firstAt: twoDaysAgo, attempts: 5 } }),
    ]
    expect(await (await GET()).json()).toMatchObject({ requeued: 1 })
    expect(requeue.mock.calls[0][0].id).toBe('yt')
  })
})

// #3605: a held YouTube upload whose retry was refused stayed `failed` with a
// `retryAfter` in the past, so every surface read it as waiting for a time
// that had gone, and nothing said why it had not gone out.
describe('retry-our-side-failures cron, a refused retry', () => {
  const HOUR = 60 * 60 * 1000
  const doc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data, ref: { update: jest.fn() } })
  const heldUpload = (firstAgoMs: number) =>
    doc('held', {
      status: 'failed',
      platform: 'youtube',
      workspaceId: 'w',
      ourSideFailure: {
        firstAt: Timestamp.fromMillis(Date.now() - firstAgoMs),
        attempts: 1,
        kind: 'youtube_upload_quota',
        retryAfter: Timestamp.fromMillis(Date.now() - 15 * 60 * 1000),
      },
    })
  const capRefusal = () =>
    new DailyCapRefusal({ platform: 'youtube', cap: 6, tier: 'free', paidCap: 50, nextFreeAt: null })
  /** The post as the cron left it: its update applied to its data. */
  const after = (d: ReturnType<typeof doc>) => {
    const source = d.data()
    const data: Record<string, unknown> = { ...source, ourSideFailure: { ...(source.ourSideFailure as object) } }
    for (const [field, value] of Object.entries(d.ref.update.mock.calls.at(-1)?.[0] ?? {})) {
      const [head, tail] = field.split('.')
      const isDelete = value instanceof FieldValue
      if (tail) {
        if (head === 'platformStatus' && !data.platformStatus) data.platformStatus = {}
        ;(data[head] as Record<string, unknown>)[tail] = value
      } else if (isDelete) delete data[head]
      else data[head] = value
    }
    return data
  }

  beforeEach(() => {
    verify.mockReset()
    requeue.mockReset()
    verify.mockResolvedValue(true)
  })

  it('moves a refusal that passes to the next run, so the post never reads as waiting for a past time', async () => {
    const held = heldUpload(20 * HOUR)
    docs = [held]
    requeue.mockRejectedValueOnce(capRefusal())
    expect(await (await GET()).json()).toMatchObject({ requeued: 0, skipped: 1, gaveUp: 0 })
    const until = waitingUntil(after(held))
    expect(until).not.toBeNull()
    expect(until!.getTime()).toBeGreaterThan(Date.now())
    expect(until!.getTime()).toBeLessThan(Date.now() + HOUR)
  })

  it('ends the retries on a refusal that lasts, and says why it did not go out', async () => {
    const held = heldUpload(20 * HOUR)
    docs = [held]
    requeue.mockRejectedValueOnce(new PostingGuardRefusal({ code: 'duplicate_post', platform: 'youtube', duplicateOf: 'b' }))
    expect(await (await GET()).json()).toMatchObject({ requeued: 0, skipped: 1, gaveUp: 1 })
    const post = after(held)
    expect(post.ourSideFailure).toBeUndefined()
    expect(waitingUntil(post)).toBeNull()
    const outcome = readPublishOutcome(post)
    expect(outcome.state).toBe('failed')
    expect(outcome.state === 'failed' && outcome.advice).toMatch(/repeats a post/)
    expect(post.errorMessage).toMatch(/could not send it again/)
  })

  it('stops at the window end instead of waiting past it, and says why', async () => {
    // Three days less half an hour: the next run falls outside the window.
    const held = heldUpload(3 * 24 * HOUR - 30 * 60 * 1000)
    docs = [held]
    requeue.mockRejectedValueOnce(capRefusal())
    expect(await (await GET()).json()).toMatchObject({ gaveUp: 1 })
    const post = after(held)
    expect(waitingUntil(post)).toBeNull()
    expect(readPublishOutcome(post).state).toBe('failed')
  })

  it('leaves the post waiting on an error that is not a refusal, which may follow a partial requeue', async () => {
    const held = heldUpload(3 * 24 * HOUR - 30 * 60 * 1000)
    docs = [held]
    requeue.mockRejectedValueOnce(new Error('DEADLINE_EXCEEDED'))
    expect(await (await GET()).json()).toMatchObject({ skipped: 1, gaveUp: 0 })
    expect(held.ref.update).not.toHaveBeenCalled()
  })
})
