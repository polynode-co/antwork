/**
 * Retrying a post that has not failed is a refusal the model can act on, not
 * an error.
 *
 * On 2026-10-07 a user's assistant called retry_failed_post ten seconds after
 * publish_post had queued the same post. The route answered with a sentence,
 * the agent only recognises a machine code as a refusal, and the sentence
 * became an $exception while the model heard "Failed to retry post".
 */

import { POST } from '@/app/api/internal/workspace/[workspaceId]/retry-post/route'
import { CloudTasksService } from '@/services/cloud-tasks-service'

let stored: Record<string, unknown>
const get = jest.fn(async () => ({ exists: true, data: () => stored }))
const doc = jest.fn(() => ({ get, update: jest.fn() }))

// The actor check (`internalActorRefusal`) has its own suite, internal-actor.test.ts.
jest.mock('@/lib/mcp/internal-actor', () => ({ internalActorRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: jest.fn(() => ({ doc })) })),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => '__delete__' },
  Timestamp: { now: () => 'now', fromDate: (d: Date) => d },
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => 'agent') }))
jest.mock('@/lib/posts/commit-post', () => ({
  commitPost: jest.fn(),
  PostQuotaExceededError: class extends Error {},
  quotaRefusalPayload: jest.fn(),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(), cancelScheduledPost: jest.fn() },
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

const retry = () =>
  POST(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => ({ postId: 'post-1' }) } as any,
    { params: Promise.resolve({ workspaceId: 'ws-1' }) }
  )

describe('POST /api/internal/workspace/[workspaceId]/retry-post on a post that has not failed', () => {
  beforeEach(() => jest.clearAllMocks())

  it.each(['scheduled', 'published', 'draft'])('refuses a %s post with a machine code', async (status) => {
    stored = { workspaceId: 'ws-1', platform: 'instagram', status }

    const res = await retry()
    const body = await res.json()

    expect(res.status).toBe(409)
    expect(body.error).toBe('post_not_failed')
    expect(body.status).toBe(status)
    expect(body.message).toMatch(/nothing to retry|never sent/)
    expect(CloudTasksService.schedulePost).not.toHaveBeenCalled()
  })

  it('uses a code the agent recognises as a refusal', async () => {
    stored = { workspaceId: 'ws-1', platform: 'instagram', status: 'scheduled' }
    const body = await (await retry()).json()
    // agent-service/app/mcp/nextjs_client.py: _MACHINE_CODE
    expect(body.error).toMatch(/^[a-z][a-z0-9_]{0,39}$/)
  })
})
