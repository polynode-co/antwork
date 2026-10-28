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
import { isRecoverableOnOurSide } from '@/lib/posts/our-side-failure'
import { firstPublishFailed } from '@/lib/emails/lifecycle/first-publish-failed'
import { PostingGuardRefusal } from '@/lib/posts/posting-guards'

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
    expect(requeue.mock.calls[1][3]).toBe(slot)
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
    expect(requeue.mock.calls.map((c) => c[3])).toEqual([undefined, first, second])
  })

  it('gives up after a bounded number of hops', async () => {
    verify.mockResolvedValue(true)
    docs = [doc('a', { status: 'failed', platform: 'x', workspaceId: 'w' })]
    requeue.mockRejectedValue(new PostingGuardRefusal({ code: 'posting_too_close', platform: 'x', nextAvailableAt: new Date() }))
    expect(await (await GET()).json()).toMatchObject({ requeued: 0, skipped: 1 })
    expect(requeue).toHaveBeenCalledTimes(13)
  })
})
