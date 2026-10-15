/**
 * `/api/posts/update` must never mark a post scheduled without a Cloud Task.
 *
 * Flipping a draft to `status: 'scheduled'` without sending a new
 * `scheduledFor` (the post already carries its time) used to skip the task
 * branch entirely: the post read "scheduled" in every list and never published.
 */

import { PUT } from '@/app/api/posts/update/route'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { commitPost } from '@/lib/posts/commit-post'

const DAY = 24 * 60 * 60 * 1000
const ts = (d: Date) => ({ toDate: () => d })

let stored: Record<string, unknown>
const update = jest.fn(async (fields: Record<string, unknown>) => {
  stored = { ...stored, ...fields }
})
const get = jest.fn(async () => ({ exists: true, data: () => stored }))
// The social account a draft is bound to, for the platform backfill.
let account: Record<string, unknown> | undefined
const getAccount = jest.fn(async () => ({ exists: !!account, data: () => account }))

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
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/pinterest-board-gate', () => ({
  pinterestBoardBlocker: jest.fn(async () => null),
  PINTEREST_BOARD_REQUIRED: 'pinterest_board_required',
}))
jest.mock('@/lib/posts/commit-post', () => ({
  commitPost: jest.fn(async (input: { toStatus: string; fields: Record<string, unknown> }) => {
    stored = { ...stored, ...input.fields, status: input.toStatus }
    return { postId: 'post-1', quota: {} }
  }),
  PostQuotaExceededError: class extends Error {},
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: {
    updateScheduledPost: jest.fn(async () => 'tasks/new'),
  },
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

const send = (body: Record<string, unknown>) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  PUT({ json: async () => ({ postId: 'post-1', ...body }) } as any)

const mint = CloudTasksService.updateScheduledPost as jest.Mock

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
    }
  })

  it('heals a draft saved with an account but no platform, then schedules it', async () => {
    delete stored.platform
    stored.accountId = 'acc-fb'
    account = { workspaceId: 'ws-1', platform: 'facebook' }
    const res = await send({ status: 'scheduled' })
    expect(res.status).toBe(200)
    expect(mint).toHaveBeenCalledWith(null, 'post-1', expect.any(Date), 'facebook')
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

  it('creates a task when a draft is scheduled at its stored time', async () => {
    const res = await send({ status: 'scheduled' })
    expect(res.status).toBe(200)
    expect(mint).toHaveBeenCalledTimes(1)
    expect(mint.mock.calls[0][0]).toBeNull()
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
    expect(mint).toHaveBeenCalledWith('tasks/old', 'post-1', at, 'instagram')
  })

  it('keeps a draft a draft when only its time changes', async () => {
    const res = await send({ scheduledFor: new Date(Date.now() + 5 * DAY).toISOString() })
    expect(res.status).toBe(200)
    expect(mint).not.toHaveBeenCalled()
    expect(stored.status).toBe('draft')
  })
})
