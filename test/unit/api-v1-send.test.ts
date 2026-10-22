/**
 * The API's send endpoints: `POST /api/v1/posts/{id}/publish`, `/schedule`
 * and `/unschedule`.
 *
 * The engine (`publishPostById`, `scheduleStoredPost`, `requeueFailedPost`)
 * is mocked; `api-v1-parity.test.ts` runs it for real against the agent's
 * routes. Here, what the routes decide: the scope, 404 for another owner's
 * post or campaign, the body checks, a failed post retried, each refusal's
 * code and status, the Idempotency-Key keyed on the path, and the rate-limit
 * headers.
 */

import { POST as publish } from '@/app/api/v1/posts/[postId]/publish/route'
import { POST as schedule } from '@/app/api/v1/posts/[postId]/schedule/route'
import { POST as unschedule } from '@/app/api/v1/posts/[postId]/unschedule/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { withIdempotency } from '@/lib/api-v1/idempotency'
import { publishPostById, scheduleStoredPost } from '@/lib/posts/publish-post'
import { requeueFailedPost } from '@/lib/posts/retry-post'
import { dispatchRefusal } from '@/lib/posts/dispatch-guards'
import { unschedulePostById } from '@/lib/posts/unschedule-post'
import { DailyCapRefusal } from '@/lib/posts/daily-cap'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/publish-post', () => ({ publishPostById: jest.fn(), scheduleStoredPost: jest.fn() }))
jest.mock('@/lib/posts/retry-post', () => ({ requeueFailedPost: jest.fn() }))
jest.mock('@/lib/posts/dispatch-guards', () => ({ dispatchRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/posts/unschedule-post', () => ({ unschedulePostById: jest.fn() }))
jest.mock('@/lib/api-v1/post-result', () => ({
  postDetail: jest.fn(async (id: string, data: Record<string, unknown>) => ({
    object: 'post', id, status: data.status, readiness: null, editUrl: `e/${id}`, settingsUrl: `s/${id}`,
  })),
  postResultLinks: (_w: string, id: string) => ({ editUrl: `e/${id}`, settingsUrl: `s/${id}` }),
}))
jest.mock('@/lib/api-v1/idempotency', () => ({
  withIdempotency: jest.fn(
    async (_req: unknown, _owner: string, _body: unknown, headers: Record<string, string>, run: () => Promise<{ status: number; body: unknown }>) => {
      const answer = await run()
      return Response.json(answer.body, { status: answer.status, headers })
    },
  ),
}))

let docs: Record<string, Record<string, unknown> | undefined>
jest.mock('@/lib/firebase-admin', () => {
  const doc = (id: string) => {
    const ref: Record<string, unknown> = {}
    ref.get = async () => ({ id, ref, exists: !!docs[id], data: () => docs[id] })
    return ref
  }
  return { getAdminDb: () => ({ collection: () => ({ doc }) }) }
})

const auth = authenticateApiV1 as jest.Mock
const publishOne = publishPostById as jest.Mock
const scheduleOne = scheduleStoredPost as jest.Mock
const requeue = requeueFailedPost as jest.Mock
const guard = dispatchRefusal as jest.Mock

const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-09-24T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const principal = (scopes: string[]) => ({ keyId: 'k1', ownerId: 'user-1', scopes, environment: 'live' })

const post = (over: Record<string, unknown> = {}) => ({
  ownerId: 'user-1', workspaceId: 'ws-1', accountId: 'acc-x', platform: 'x', status: 'draft', content: { text: 'hi' },
  ...over,
})
const SOON = new Date(Date.now() + 2 * 86400000).toISOString()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (body?: unknown) => ({ json: async () => body ?? {}, headers: new Headers() }) as any
const byPost = (id: string) => ({ params: Promise.resolve({ postId: id }) })

beforeEach(() => {
  jest.clearAllMocks()
  docs = { p1: post() }
  auth.mockResolvedValue({ ok: true, principal: principal(['publish', 'write']), rateLimit: RATE })
  publishOne.mockResolvedValue({ ok: true, platform: 'x', at: new Date(), cloudTaskName: 't' })
  scheduleOne.mockResolvedValue({ ok: true, platform: 'x', at: new Date(SOON), cloudTaskName: 't' })
  requeue.mockResolvedValue({ scheduledFor: new Date(), platform: 'x' })
})

describe('POST /api/v1/posts/{id}/publish', () => {
  it('asks for `publish`, queues through publishPostById, answers 202 with the post', async () => {
    const res = await publish(req(), byPost('p1'))
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'publish' })
    expect(res.status).toBe(202)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('10000')
    expect(publishOne).toHaveBeenCalledWith({ postId: 'p1', post: docs.p1, workspaceId: 'ws-1', surface: 'api_publish' })
    expect(await res.json()).toMatchObject({ object: 'post', id: 'p1', retried: false })
  })

  it('answers what the key cannot do with the authenticator', async () => {
    auth.mockResolvedValueOnce({ ok: false, response: new Response('{}', { status: 403 }) })
    expect((await publish(req(), byPost('p1'))).status).toBe(403)
    expect(publishOne).not.toHaveBeenCalled()
  })

  it("is 404 for another owner's post, a deleted one, or none", async () => {
    docs = { theirs: post({ ownerId: 'u2' }), gone: post({ deletedAt: new Date() }) }
    for (const id of ['theirs', 'gone', 'nope']) {
      const res = await publish(req(), byPost(id))
      expect(res.status).toBe(404)
      expect((await res.json()).error.code).toBe('post_not_found')
    }
  })

  it('retries a failed post, after the dispatch guards', async () => {
    docs.p1 = post({ status: 'failed' })
    const res = await publish(req(), byPost('p1'))
    expect(res.status).toBe(202)
    expect(await res.json()).toMatchObject({ retried: true })
    expect(guard).toHaveBeenCalled()
    expect(requeue).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }), 'ws-1', 'api_retry')
    expect(publishOne).not.toHaveBeenCalled()

    guard.mockResolvedValueOnce({ error: 'over_character_limit', message: 'long' })
    const refused = await publish(req(), byPost('p1'))
    expect(refused.status).toBe(400)
    expect((await refused.json()).error.code).toBe('text_too_long')
  })

  it.each([
    [{ kind: 'published' }, 409, 'post_already_published'],
    [{ kind: 'not_bound' }, 400, 'account_unresolved'],
    [{ kind: 'dispatch', refusal: { error: 'tiktok_privacy_required', message: 'owner' } }, 400, 'tiktok_privacy_required'],
    [{ kind: 'pinterest_board', message: 'no board' }, 400, 'pinterest_board_required'],
    [{ kind: 'commit', error: new DailyCapRefusal({ platform: 'x', cap: 3, tier: 'free', paidCap: 10, nextFreeAt: null }) }, 409, 'daily_cap_reached'],
  ])('answers %o as %i %s', async (refusal, status, code) => {
    publishOne.mockResolvedValueOnce({ ok: false, refusal })
    const res = await publish(req(), byPost('p1'))
    expect(res.status).toBe(status)
    expect((await res.json()).error.code).toBe(code)
  })

  it('keys the Idempotency-Key on the post, so one key on two posts is two requests', async () => {
    await publish(req(), byPost('p1'))
    expect(withIdempotency).toHaveBeenCalledWith(expect.anything(), 'user-1', { postId: 'p1', action: 'publish' }, expect.any(Object), expect.any(Function))
  })
})

describe('POST /api/v1/posts/{id}/schedule', () => {
  it('schedules through scheduleStoredPost at the given time', async () => {
    const res = await schedule(req({ scheduledFor: SOON }), byPost('p1'))
    expect(res.status).toBe(202)
    expect(scheduleOne).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p1', surface: 'api_schedule', at: new Date(SOON) }))
    expect(withIdempotency).toHaveBeenCalledWith(
      expect.anything(), 'user-1', { postId: 'p1', action: 'schedule', scheduledFor: SOON }, expect.any(Object), expect.any(Function),
    )
  })

  it.each([
    ['no body', null, 'invalid_body'],
    ['no time', {}, 'invalid_scheduled_for'],
    ['not a date', { scheduledFor: 'tomorrow' }, 'invalid_scheduled_for'],
    ['a past time', { scheduledFor: '2020-01-01T00:00:00Z' }, 'scheduled_for_in_past'],
    ['past the window', { scheduledFor: new Date(Date.now() + 90 * 86400000).toISOString() }, 'scheduled_for_too_far'],
  ])('refuses %s before reading the post', async (_label, body, code) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await schedule({ json: async () => body, headers: new Headers() } as any, byPost('p1'))
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe(code)
    expect(scheduleOne).not.toHaveBeenCalled()
  })
})

describe('POST /api/v1/posts/{id}/unschedule', () => {
  it('asks for `write` and cancels a scheduled post', async () => {
    docs.p1 = post({ status: 'scheduled', cloudTaskName: 't' })
    const res = await unschedule(req(), byPost('p1'))
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'write' })
    expect(res.status).toBe(200)
    expect(unschedulePostById).toHaveBeenCalledWith('p1', docs.p1)
    expect(await res.json()).toMatchObject({ object: 'post', unscheduled: true })
  })

  it('leaves a post that is not scheduled as it is', async () => {
    const res = await unschedule(req(), byPost('p1'))
    expect(await res.json()).toMatchObject({ unscheduled: false })
    expect(unschedulePostById).not.toHaveBeenCalled()
  })

  it('is 409 once published, 404 for another owner', async () => {
    docs = { live: post({ status: 'published' }), theirs: post({ ownerId: 'u2', status: 'scheduled' }) }
    expect((await unschedule(req(), byPost('live'))).status).toBe(409)
    expect((await unschedule(req(), byPost('theirs'))).status).toBe(404)
  })
})
