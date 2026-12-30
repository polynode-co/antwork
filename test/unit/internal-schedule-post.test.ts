/**
 * The agent's schedule path must never leave a post marked scheduled with no
 * Cloud Task behind it.
 *
 * Without the guards, an AI that asks for a date 30 days and some hours out
 * gets exactly that: `commitPost` marks the post scheduled, Cloud Tasks then
 * refuses the time ("no more than 720h in the future"), and the post reads
 * "scheduled" in every list and is never going to publish.
 *
 * Two guards, pinned separately: a date past the horizon is refused before
 * anything is written, and any other task failure puts the post back as it was.
 */

import { POST } from '@/app/api/internal/workspace/[workspaceId]/schedule-post/route'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { commitPost } from '@/lib/posts/commit-post'
import { DailyCapRefusal } from '@/lib/posts/daily-cap'

const DAY = 24 * 60 * 60 * 1000

let stored: Record<string, unknown>
const update = jest.fn(async (fields: Record<string, unknown>) => {
  stored = { ...stored, ...fields }
})
const get = jest.fn(async () => ({ exists: true, data: () => stored }))
const doc = jest.fn(() => ({ get, update }))

// The actor check (`internalActorRefusal`) has its own suite, internal-actor.test.ts.
// These tests are about Free's window: the owner's plan schedules up to 30 days ahead.
jest.mock('@/lib/billing/analytics-access', () => ({
  ...jest.requireActual('@/lib/billing/analytics-access'),
  ownerScheduleAheadDays: jest.fn(async () => 30),
}))
jest.mock('@/lib/mcp/internal-actor', () => ({ internalActorRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: jest.fn(() => ({ doc })) })),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => '__delete__' },
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/pinterest-board-gate', () => ({
  pinterestBoardBlocker: jest.fn(async () => null),
  PINTEREST_BOARD_REQUIRED: 'pinterest_board_required',
}))
jest.mock('@/lib/posts/commit-post', () => ({
  commitPost: jest.fn(async (input: { deliverAt: Date; fields?: Record<string, unknown> }) => {
    stored = { ...stored, ...input.fields, status: 'scheduled', scheduledFor: input.deliverAt }
    return { postId: 'post-1', quota: {} }
  }),
  PostQuotaExceededError: class extends Error {},
  quotaRefusalPayload: jest.fn(),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: {
    schedulePost: jest.fn(async () => 'tasks/new'),
    cancelScheduledPost: jest.fn(async () => undefined),
  },
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

const schedule = (scheduledFor: Date) =>
  POST(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => ({ postId: 'post-1', scheduledFor: scheduledFor.toISOString() }) } as any,
    { params: Promise.resolve({ workspaceId: 'ws-1' }) }
  )

const mint = CloudTasksService.schedulePost as jest.Mock
const cancel = CloudTasksService.cancelScheduledPost as jest.Mock

describe('POST /api/internal/workspace/[workspaceId]/schedule-post', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    stored = {
      workspaceId: 'ws-1',
      ownerId: 'uid-1',
      platform: 'instagram',
      status: 'draft',
      // A post the dispatch guards pass: Instagram needs media.
      content: { text: 'Hello', mediaUrls: ['https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fp.jpg?alt=media'] },
    }
  })

  it('refuses a date past the 30-day horizon before writing anything', async () => {
    const res = await schedule(new Date(Date.now() + 31 * DAY))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('schedule_too_far')
    expect(body.maxDays).toBe(30)
    expect(commitPost).not.toHaveBeenCalled()
    expect(mint).not.toHaveBeenCalled()
    expect(stored.status).toBe('draft')
  })

  it('refuses a time that has passed with a code the agent can act on', async () => {
    const res = await schedule(new Date(Date.now() - 60_000))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('schedule_in_past')
    expect(body.serverTime).toEqual(expect.any(String))
    expect(commitPost).not.toHaveBeenCalled()
    expect(stored.status).toBe('draft')
  })

  it('refuses a malformed date with a code', async () => {
    const res = await POST(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => ({ postId: 'post-1', scheduledFor: 'not a date' }) } as any,
      { params: Promise.resolve({ workspaceId: 'ws-1' }) }
    )
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('invalid_scheduled_for')
    expect(commitPost).not.toHaveBeenCalled()
  })

  it("returns the account's daily cap as a code the agent passes to the model", async () => {
    ;(commitPost as jest.Mock).mockRejectedValueOnce(
      new DailyCapRefusal({ platform: 'x', cap: 15, tier: 'free', paidCap: 50 })
    )
    const res = await schedule(new Date(Date.now() + 2 * DAY))
    expect(res.status).toBe(429)
    const body = await res.json()
    expect(body).toMatchObject({ error: 'daily_cap_reached', dailyCap: 15, postId: 'post-1' })
    expect(mint).not.toHaveBeenCalled()
  })

  it('schedules a date inside the horizon', async () => {
    const res = await schedule(new Date(Date.now() + 29 * DAY))
    expect(res.status).toBe(200)
    expect(stored.status).toBe('scheduled')
    expect(stored.cloudTaskName).toBe('tasks/new')
  })

  it('clears the old failure of a post that failed before', async () => {
    stored = {
      ...stored,
      status: 'failed',
      platformStatus: { instagram: { status: 'failed', errorMessage: 'Refused' } },
      errorMessage: 'Refused',
    }
    const res = await schedule(new Date(Date.now() + 2 * DAY))
    expect(res.status).toBe(200)
    expect(stored).toMatchObject({ status: 'scheduled', platformStatus: '__delete__', errorMessage: '__delete__' })
  })

  it('puts a draft back when the task cannot be created', async () => {
    mint.mockRejectedValueOnce(new Error('3 INVALID_ARGUMENT'))
    const res = await schedule(new Date(Date.now() + 2 * DAY))
    expect(res.status).toBe(500)
    expect(stored.status).toBe('draft')
    expect(stored.scheduledFor).toBe('__delete__')
  })

  it('keeps a reschedule on its old task when the new one cannot be created', async () => {
    const original = new Date(Date.now() + 5 * DAY)
    stored = { ...stored, status: 'scheduled', scheduledFor: original, cloudTaskName: 'tasks/old' }
    mint.mockRejectedValueOnce(new Error('3 INVALID_ARGUMENT'))

    const res = await schedule(new Date(Date.now() + 10 * DAY))
    expect(res.status).toBe(500)
    expect(cancel).not.toHaveBeenCalled()
    expect(stored.status).toBe('scheduled')
    expect(stored.scheduledFor).toBe(original)
    expect(stored.cloudTaskName).toBe('tasks/old')
  })

  it('cancels the old task only after the new one exists', async () => {
    stored = { ...stored, status: 'scheduled', cloudTaskName: 'tasks/old' }
    await schedule(new Date(Date.now() + 3 * DAY))
    expect(mint.mock.invocationCallOrder[0]).toBeLessThan(cancel.mock.invocationCallOrder[0])
    expect(stored.cloudTaskName).toBe('tasks/new')
  })
})
