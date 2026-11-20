/**
 * The Posts list's Retry button.
 *
 * Same transition as the agent's retry (`requeueFailedPost`), behind the web's
 * auth: the caller must belong to the post's workspace, and "missing" and "not
 * yours" answer identically so post ids cannot be probed.
 */

import { POST } from '@/app/api/posts/retry/route'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { commitPost } from '@/lib/posts/commit-post'

let stored: Record<string, unknown> | undefined
let member = true
const update = jest.fn()
const get = jest.fn(async () => ({ id: 'post-1', exists: !!stored, data: () => stored, ref: { update } }))
const doc = jest.fn(() => ({ get }))

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: jest.fn(() => ({ doc })) })),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => '__delete__' },
  Timestamp: { now: () => 'now', fromDate: (d: Date) => d },
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthAndSubscription: jest.fn(async () => ({ userId: 'user-1' })),
}))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId), isWorkspaceMember: jest.fn(async () => member) }))
jest.mock('@/lib/posts/commit-post', () => ({
  commitPost: jest.fn(),
  PostQuotaExceededError: class extends Error {},
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(async () => 'task-2'), cancelScheduledPost: jest.fn() },
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const retry = () => POST({ json: async () => ({ postId: 'post-1' }) } as any)

describe('POST /api/posts/retry', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    member = true
  })

  it('re-queues a failed post a minute out, clearing its platform errors', async () => {
    stored = {
      workspaceId: 'ws-1',
      ownerId: 'user-1',
      platform: 'linkedin',
      status: 'failed',
      cloudTaskName: 'task-1',
      content: { text: 'Hello' },
    }

    const res = await retry()

    expect(res.status).toBe(200)
    expect(CloudTasksService.cancelScheduledPost).toHaveBeenCalledWith('task-1')
    expect(commitPost).toHaveBeenCalledWith(
      expect.objectContaining({
        postId: 'post-1',
        toStatus: 'scheduled',
        surface: 'web_retry',
        // #3041: stamped as a retry from the web in the same write.
        fields: { platformStatus: '__delete__', errorMessage: '__delete__', publishTrigger: 'retry', retrySurface: 'web' },
      }),
    )
    expect(CloudTasksService.schedulePost).toHaveBeenCalledWith('post-1', expect.any(Date), 'linkedin', false)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ cloudTaskName: 'task-2' }))
  })

  it('answers 404 for a post in someone else\'s workspace, same as a missing one', async () => {
    stored = { workspaceId: 'ws-2', platform: 'linkedin', status: 'failed' }
    member = false
    const foreign = await retry()
    stored = undefined
    const missing = await retry()

    expect(foreign.status).toBe(404)
    expect(await foreign.json()).toEqual(await missing.json())
    expect(commitPost).not.toHaveBeenCalled()
  })

  it.each(['scheduled', 'published', 'draft'])('refuses a %s post', async (status) => {
    stored = { workspaceId: 'ws-1', platform: 'linkedin', status }
    const res = await retry()
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('post_not_failed')
    expect(CloudTasksService.schedulePost).not.toHaveBeenCalled()
  })
})
