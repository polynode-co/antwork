/**
 * `/api/posts/update` must never mark a post scheduled without a Cloud Task.
 *
 * Flipping a draft to `status: 'scheduled'` without sending a new
 * `scheduledFor` (the post already carries its time) used to skip the task
 * branch entirely: the post read "scheduled" in every list and never published.
 *
 * Since the edit moved into `updatePost` (shared with MCP `update_post`), a
 * scheduled post given a new time re-runs `commitPost` (daily cap, posting
 * guards, quota) before its task is replaced, a move back to draft cancels
 * the task, and an edit is refused once any platform published the post.
 */

import { PUT } from '@/app/api/posts/update/route'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { commitPost } from '@/lib/posts/commit-post'
import { DailyCapRefusal } from '@/lib/posts/daily-cap'

const DAY = 24 * 60 * 60 * 1000
const PHOTO = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fp.jpg?alt=media'
const ts = (d: Date) => ({ toDate: () => d })

let stored: Record<string, unknown>
const update = jest.fn(async (fields: Record<string, unknown>) => {
  stored = { ...stored, ...fields }
})
const get = jest.fn(async () => ({ exists: true, data: () => stored }))
// The social account a draft is bound to, for the platform backfill.
let account: Record<string, unknown> | undefined
const getAccount = jest.fn(async () => ({ exists: !!account, data: () => account }))

// These tests are about Free's window: the owner's plan schedules up to 30 days ahead.
jest.mock('@/lib/billing/analytics-access', () => ({
  ...jest.requireActual('@/lib/billing/analytics-access'),
  ownerScheduleAheadDays: jest.fn(async () => 30),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: jest.fn((name: string) => ({
      doc: jest.fn(() => (name === 'social_accounts' ? { get: getAccount } : { get, update })),
    })),
  })),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => '__delete__' },
  Timestamp: {
    now: () => 'now',
    fromDate: (d: Date) => ({ toDate: () => d }),
  },
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthAndSubscription: jest.fn(async () => ({ userId: 'uid-1' })),
}))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId), isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/pinterest-board-gate', () => ({
  pinterestBoardBlocker: jest.fn(async () => null),
  PINTEREST_BOARD_REQUIRED: 'pinterest_board_required',
}))
jest.mock('@/lib/posts/commit-post', () => ({
  commitPost: jest.fn(async (input: { toStatus: string; deliverAt: Date; fields?: Record<string, unknown> }) => {
    stored = { ...stored, ...input.fields, status: input.toStatus, scheduledFor: ts(input.deliverAt) }
    return { postId: 'post-1', quota: {} }
  }),
  PostQuotaExceededError: class extends Error {},
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: {
    schedulePost: jest.fn(async () => 'tasks/new'),
    cancelScheduledPost: jest.fn(async () => true),
  },
}))
// A draft being scheduled has its connection checked (`sendTokenRefusal`); healthy here.
jest.mock('@/lib/posts/send-token-gate', () => ({ sendTokenRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

const send = (body: Record<string, unknown>) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  PUT({ json: async () => ({ postId: 'post-1', ...body }) } as any)

const mint = CloudTasksService.schedulePost as jest.Mock
const cancel = CloudTasksService.cancelScheduledPost as jest.Mock

describe('PUT /api/posts/update scheduling', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    account = undefined
    stored = {
      workspaceId: 'ws-1',
      ownerId: 'uid-1',
      platform: 'instagram',
      status: 'draft',
      scheduledFor: ts(new Date(Date.now() + 3 * DAY)),
      // A post the dispatch guards pass: Instagram needs media.
      content: { text: 'Hello', mediaUrls: [PHOTO] },
    }
  })

  it('heals a draft saved with an account but no platform, then schedules it', async () => {
    delete stored.platform
    stored.accountId = 'acc-fb'
    account = { workspaceId: 'ws-1', platform: 'facebook' }
    const res = await send({ status: 'scheduled' })
    expect(res.status).toBe(200)
    expect(mint).toHaveBeenCalledWith('post-1', expect.any(Date), 'facebook', false)
    expect(stored.platform).toBe('facebook')
  })

  it("does not borrow the platform of another workspace's account", async () => {
    delete stored.platform
    stored.accountId = 'acc-other'
    account = { workspaceId: 'ws-2', platform: 'facebook' }
    const res = await send({ status: 'scheduled' })
    expect(res.status).toBe(400)
    expect(mint).not.toHaveBeenCalled()
  })

  it("the composer's Schedule on a saved draft schedules that same post, under its id (2026-11-20)", async () => {
    stored.accountId = 'acc-ig'
    account = { workspaceId: 'ws-1', platform: 'instagram' }
    const at = new Date(Date.now() + 2 * DAY)
    const res = await send({
      content: { text: 'Final copy', mediaUrls: [PHOTO] },
      accountId: 'acc-ig',
      campaignId: null,
      status: 'scheduled',
      scheduledFor: at.toISOString(),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.postId).toBe('post-1')
    expect(commitPost).toHaveBeenCalledWith(expect.objectContaining({ postId: 'post-1', toStatus: 'scheduled', deliverAt: at }))
    expect(mint).toHaveBeenCalledWith('post-1', at, 'instagram', false)
    expect(stored.status).toBe('scheduled')
    expect((stored.content as { text: string }).text).toBe('Final copy')
  })

  it('a draft whose connection needs the user is refused as a fresh schedule is, before anything is written', async () => {
    const { sendTokenRefusal } = jest.requireMock('@/lib/posts/send-token-gate') as { sendTokenRefusal: jest.Mock }
    sendTokenRefusal.mockResolvedValueOnce({
      error: 'Please reconnect: Shop (Instagram)',
      code: 'token_invalid',
      failedAccounts: [{ accountId: 'acc-ig', error: 'Token is invalid' }],
    })
    stored.accountId = 'acc-ig'
    const res = await send({ status: 'scheduled', content: { text: 'New', mediaUrls: [PHOTO] } })
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('token_invalid')
    expect(update).not.toHaveBeenCalled()
    expect(mint).not.toHaveBeenCalled()
  })

  it('creates a task when a draft is scheduled at its stored time', async () => {
    const res = await send({ status: 'scheduled' })
    expect(res.status).toBe(200)
    expect(mint).toHaveBeenCalledTimes(1)
    expect(cancel).not.toHaveBeenCalled()
    expect(stored.status).toBe('scheduled')
    expect(stored.cloudTaskName).toBe('tasks/new')
  })

  it('repairs a post that reads scheduled but has no task', async () => {
    stored = { ...stored, status: 'scheduled' }
    const res = await send({ status: 'scheduled' })
    expect(res.status).toBe(200)
    expect(stored.cloudTaskName).toBe('tasks/new')
  })

  it('does not mint a second task for a post that already has one', async () => {
    stored = { ...stored, status: 'scheduled', cloudTaskName: 'tasks/old' }
    const res = await send({ status: 'scheduled' })
    expect(res.status).toBe(200)
    expect(mint).not.toHaveBeenCalled()
    expect(stored.cloudTaskName).toBe('tasks/old')
  })

  it('refuses when the stored time is missing or past, before writing anything', async () => {
    for (const scheduledFor of [undefined, ts(new Date(Date.now() - DAY))]) {
      stored = { ...stored, status: 'draft', scheduledFor }
      const res = await send({ status: 'scheduled' })
      expect(res.status).toBe(400)
      expect((await res.json()).code).toBe('scheduled_for_required')
    }
    expect(mint).not.toHaveBeenCalled()
    expect(commitPost).not.toHaveBeenCalled()
    expect(stored.status).toBe('draft')
  })

  it('refuses a stored time past the horizon', async () => {
    stored = { ...stored, scheduledFor: ts(new Date(Date.now() + 40 * DAY)) }
    const res = await send({ status: 'scheduled' })
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('schedule_too_far')
    expect(mint).not.toHaveBeenCalled()
  })

  it('still reschedules when a new time is sent', async () => {
    stored = { ...stored, status: 'scheduled', cloudTaskName: 'tasks/old' }
    const at = new Date(Date.now() + 5 * DAY)
    const res = await send({ scheduledFor: at.toISOString() })
    expect(res.status).toBe(200)
    // The new task first, then the old one cancelled (it was the other way
    // round, which left no task at all when minting failed).
    expect(mint).toHaveBeenCalledWith('post-1', at, 'instagram', false)
    expect(cancel).toHaveBeenCalledWith('tasks/old')
    expect(stored.cloudTaskName).toBe('tasks/new')
  })

  it('re-runs the commit checks when a scheduled post moves (changed: it used to skip them)', async () => {
    stored = { ...stored, status: 'scheduled', cloudTaskName: 'tasks/old' }
    const at = new Date(Date.now() + 5 * DAY)
    await send({ scheduledFor: at.toISOString() })
    expect(commitPost).toHaveBeenCalledWith(
      expect.objectContaining({ postId: 'post-1', toStatus: 'scheduled', deliverAt: at, surface: 'web_update' })
    )
  })

  it('keeps the old task when the move is refused, and saves the edit', async () => {
    stored = { ...stored, status: 'scheduled', cloudTaskName: 'tasks/old', content: { text: 'old', mediaUrls: [PHOTO] } }
    const refusal = new DailyCapRefusal({ platform: 'instagram', cap: 3, tier: 'free', paidCap: 10 })
    ;(commitPost as jest.Mock).mockRejectedValueOnce(refusal)
    const res = await send({ scheduledFor: new Date(Date.now() + 5 * DAY).toISOString(), content: { text: 'new', mediaUrls: [PHOTO] } })
    expect(res.status).toBe(429)
    expect(mint).not.toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()
    expect(stored.cloudTaskName).toBe('tasks/old')
    expect(stored.content).toEqual({ text: 'new', mediaUrls: [PHOTO] })
  })

  it('puts the post back when the task cannot be minted', async () => {
    mint.mockRejectedValueOnce(new Error('PERMISSION_DENIED'))
    const res = await send({ status: 'scheduled' })
    expect(res.status).toBe(500)
    expect(stored.status).toBe('draft')
  })

  describe('a post that failed before', () => {
    const failure = {
      platformStatus: { instagram: { status: 'failed', errorMessage: 'Refused', actionableAdvice: 'Wait' } },
      errorMessage: 'Refused',
    }
    const at = () => new Date(Date.now() + 5 * DAY).toISOString()

    it('loses its old failure when it is rescheduled', async () => {
      stored = { ...stored, ...failure, status: 'failed' }
      const res = await send({ status: 'scheduled', scheduledFor: at() })
      expect(res.status).toBe(200)
      expect(stored).toMatchObject({ status: 'scheduled', platformStatus: '__delete__', errorMessage: '__delete__' })
    })

    it('gets it back when the task cannot be minted', async () => {
      stored = { ...stored, ...failure, status: 'failed' }
      mint.mockRejectedValueOnce(new Error('PERMISSION_DENIED'))
      const res = await send({ status: 'scheduled', scheduledFor: at() })
      expect(res.status).toBe(500)
      expect(stored).toMatchObject({ status: 'failed', ...failure })
    })

    it('keeps it when the post is committed again on the task it has', async () => {
      stored = { ...stored, ...failure, status: 'scheduled', cloudTaskName: 'tasks/old' }
      await send({ status: 'scheduled' })
      expect(mint).not.toHaveBeenCalled()
      expect(stored).toMatchObject(failure)
    })
  })

  it('cancels the task when a scheduled post moves back to draft (changed: the task stayed queued)', async () => {
    stored = { ...stored, status: 'scheduled', cloudTaskName: 'tasks/old' }
    const res = await send({ status: 'draft' })
    expect(res.status).toBe(200)
    expect(cancel).toHaveBeenCalledWith('tasks/old')
    expect(stored.status).toBe('draft')
    expect(stored.cloudTaskName).toBe('__delete__')
  })

  it('refuses an edit once any platform published the post', async () => {
    stored = { ...stored, status: 'failed', platformStatus: { instagram: { status: 'success' } } }
    const res = await send({ content: { text: 'edit' } })
    expect(res.status).toBe(403)
    expect(update).not.toHaveBeenCalled()
  })

  it('no longer writes validationWarnings', async () => {
    await send({ content: { text: 'x'.repeat(5000), mediaUrls: [] } })
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0][0]).not.toHaveProperty('validationWarnings')
    expect(update.mock.calls[0][0]).toMatchObject({ updatedBy: 'uid-1' })
  })

  it('keeps a draft a draft when only its time changes', async () => {
    const res = await send({ scheduledFor: new Date(Date.now() + 5 * DAY).toISOString() })
    expect(res.status).toBe(200)
    expect(mint).not.toHaveBeenCalled()
    expect(stored.status).toBe('draft')
  })
})
