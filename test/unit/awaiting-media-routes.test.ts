/**
 * The agent's publish and schedule routes hold a send for its image only when
 * the agent says the caller is ChatGPT (`awaitMedia`, #3555). Every other
 * client gets the refusal it always got.
 */
import { POST as publishRoute } from '@/app/api/internal/workspace/[workspaceId]/publish-post/route'
import { POST as scheduleRoute } from '@/app/api/internal/workspace/[workspaceId]/schedule-post/route'

const post = { workspaceId: 'w1', ownerId: 'u1', accountId: 'a1', platform: 'instagram', status: 'draft', content: { text: 'hi' } }
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => post }) }) }) }),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: async () => true }))
jest.mock('@/lib/mcp/internal-actor', () => ({ internalActorRefusal: async () => null }))
jest.mock('@/lib/posts/account-guard', () => ({ accountDispatchRefusal: async () => null, postAccountId: () => 'a1' }))
jest.mock('@/lib/posts/schedule-horizon', () => ({ isBeyondOwnerHorizon: async () => false, scheduleTooFarDetails: jest.fn() }))
const recordRoutinePosts = jest.fn(async () => {})
jest.mock('@/lib/routines/routines', () => ({
  recordRoutinePosts: (...a: unknown[]) => recordRoutinePosts(...(a as [])),
  routineGate: async () => ({ ok: true }),
}))
jest.mock('@/lib/comments/first-comment-plan', () => ({ firstCommentCheck: () => async () => null }))
jest.mock('@/lib/platforms/youtube/extras-notice', () => ({ youtubeExtrasCheck: () => async () => null }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: async (e: unknown) => new Response(JSON.stringify({ error: String(e) }), { status: 500 }),
}))

const refusal = { kind: 'dispatch', refusal: { error: 'media_required', message: 'Instagram needs an image or a video.' } }
const scheduleStoredPost = jest.fn(async (input: { at: Date }): Promise<Record<string, unknown>> => {
  void input
  return { ok: false, refusal }
})
jest.mock('@/lib/posts/publish-post', () => ({
  publishPostById: async () => ({ ok: false, refusal }),
  scheduleStoredPost: (...a: unknown[]) => scheduleStoredPost(...(a as [{ at: Date }])),
}))
jest.mock('@/lib/posts/send-refusal-payload', () => {
  const { NextResponse } = jest.requireActual('next/server')
  return {
    agentSendRefusal: async (r: { refusal: Record<string, unknown> }, postId: string) =>
      NextResponse.json({ ...r.refusal, postId }, { status: 400 }),
    agentPendingApprovalBody: jest.fn(),
  }
})
const holdBeforeSend = jest.fn(async (): Promise<Record<string, unknown> | null> => null)
const holdOnRefusal = jest.fn(async () => ({ error: 'media_required', postId: 'p1', awaitingMedia: { status: 'waiting_for_media' } }))
jest.mock('@/lib/posts/awaiting-media', () => ({
  holdBeforeSend: (...a: unknown[]) => holdBeforeSend(...(a as [])),
  holdOnRefusal: (...a: unknown[]) => holdOnRefusal(...(a as [])),
}))

const params = { params: Promise.resolve({ workspaceId: 'w1' }) }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (body: Record<string, unknown>) => ({ json: async () => body }) as any
const at = () => new Date(Date.now() + 3_600_000).toISOString()

beforeEach(() => {
  holdBeforeSend.mockClear()
  holdOnRefusal.mockClear()
  scheduleStoredPost.mockClear()
  recordRoutinePosts.mockClear()
})

it.each([
  ['publish', () => publishRoute(req({ postId: 'p1', actorId: 'u1' }), params)],
  ['schedule', () => scheduleRoute(req({ postId: 'p1', actorId: 'u1', scheduledFor: at() }), params)],
])('%s from any other client answers the plain refusal and holds nothing', async (_name, send) => {
  const res = await send()
  const body = await res.json()
  expect(res.status).toBe(400)
  expect(body).toEqual({ error: 'media_required', message: 'Instagram needs an image or a video.', postId: 'p1' })
  expect(holdBeforeSend).not.toHaveBeenCalled()
  expect(holdOnRefusal).not.toHaveBeenCalled()
})

it.each([
  ['publish', 'publish', () => publishRoute(req({ postId: 'p1', actorId: 'u1', awaitMedia: true }), params)],
  ['schedule', 'schedule', () => scheduleRoute(req({ postId: 'p1', actorId: 'u1', scheduledFor: at(), awaitMedia: true }), params)],
])('%s from ChatGPT is held for its image', async (_name, action, send) => {
  const res = await send()
  expect(res.status).toBe(400)
  expect(await res.json()).toMatchObject({ error: 'media_required', awaitingMedia: { status: 'waiting_for_media' } })
  expect(holdOnRefusal).toHaveBeenCalledWith(refusal, expect.objectContaining({ postId: 'p1', action, actorId: 'u1' }))
})

it('a ChatGPT send whose upload never arrived is held before it goes out bare', async () => {
  holdBeforeSend.mockResolvedValueOnce({ error: 'awaiting_media', postId: 'p1' })
  const res = await publishRoute(req({ postId: 'p1', actorId: 'u1', awaitMedia: true }), params)
  expect(res.status).toBe(409)
  expect(await res.json()).toEqual({ error: 'awaiting_media', postId: 'p1' })
  expect(holdOnRefusal).not.toHaveBeenCalled()
})

it('a text-only redraft from ChatGPT, in the same routine run, is scheduled (#3599)', async () => {
  // The held draft's reply names this way; the new draft has no upload, so
  // `holdBeforeSend` lets it through and the send runs as any other.
  scheduleStoredPost.mockImplementationOnce(async ({ at: when }) => ({ ok: true, platform: 'facebook', at: when, cloudTaskName: 't' }))
  const scheduledFor = at()
  const res = await scheduleRoute(
    req({ postId: 'p2', actorId: 'u1', scheduledFor, awaitMedia: true, routineId: 'r1', client: 'openai-mcp' }),
    params
  )
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({ success: true, postId: 'p2', scheduledFor, platform: 'facebook' })
  expect(holdBeforeSend).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p2', action: 'schedule' }))
  expect(holdOnRefusal).not.toHaveBeenCalled()
  expect(recordRoutinePosts).toHaveBeenCalledWith(expect.objectContaining({ routineId: 'r1', kind: 'scheduled', postIds: ['p2'] }))
})
