/**
 * The API's send endpoints: `POST /api/v1/posts/{id}/publish`, `/schedule`,
 * `/unschedule`, and `POST /api/v1/campaigns/{id}/publish` and `/schedule`.
 *
 * The engine (`publishPostById`, `scheduleStoredPost`, `requeueFailedPost`)
 * is mocked; `api-v1-parity.test.ts` runs it for real against the agent's
 * routes. Here, what the routes decide: the scope, 404 for another owner's
 * post or campaign, the body checks, a failed post retried, each refusal's
 * code and status, the campaign's bound and per-post answers (one post's
 * failure reported and the rest still sent), the Idempotency-Key keyed on the
 * path, and the rate-limit headers.
 */

import { POST as publish } from '@/app/api/v1/posts/[postId]/publish/route'
import { POST as schedule } from '@/app/api/v1/posts/[postId]/schedule/route'
import { POST as unschedule } from '@/app/api/v1/posts/[postId]/unschedule/route'
import { POST as publishCampaign } from '@/app/api/v1/campaigns/[campaignId]/publish/route'
import { POST as scheduleCampaign } from '@/app/api/v1/campaigns/[campaignId]/schedule/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { withIdempotency } from '@/lib/api-v1/idempotency'
import { publishPostById, scheduleStoredPost } from '@/lib/posts/publish-post'
import { requeueFailedPost } from '@/lib/posts/retry-post'
import { dispatchRefusal } from '@/lib/posts/dispatch-guards'
import { unschedulePostById } from '@/lib/posts/unschedule-post'
import { listPosts } from '@/lib/posts/list-posts'
import { accountIssues } from '@/lib/posts/account-guard'
import { DailyCapRefusal } from '@/lib/posts/daily-cap'
import { reportServerError } from '@/lib/server-error-reporting'

// These tests are about Free's window: the owner's plan schedules up to 30 days ahead.
jest.mock('@/lib/billing/analytics-access', () => ({
  ...jest.requireActual('@/lib/billing/analytics-access'),
  ownerScheduleAheadDays: jest.fn(async () => 30),
}))
jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/publish-post', () => ({ publishPostById: jest.fn(), scheduleStoredPost: jest.fn() }))
jest.mock('@/lib/posts/retry-post', () => ({ requeueFailedPost: jest.fn() }))
jest.mock('@/lib/posts/dispatch-guards', () => ({ dispatchRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/posts/account-guard', () => ({
  accountIssues: jest.fn(async () => []),
  resumeCheckoutUrl: (w: string) => `https://antwork.io/workspace/${w}/connections`,
}))
jest.mock('@/lib/posts/unschedule-post', () => ({ unschedulePostById: jest.fn() }))
jest.mock('@/lib/posts/list-posts', () => ({ listPosts: jest.fn() }))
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
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  // Access is workspace membership: user-1 belongs to ws-1, nothing else.
  isWorkspaceMember: jest.fn(async (uid?: string, wid?: string) => uid === 'user-1' && ['ws-1'].includes(String(wid))),
}))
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
const list = listPosts as jest.Mock
const issues = accountIssues as jest.Mock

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
const byCampaign = (id: string) => ({ params: Promise.resolve({ campaignId: id }) })

beforeEach(() => {
  jest.clearAllMocks()
  docs = { p1: post() }
  auth.mockResolvedValue({ ok: true, principal: principal(['publish', 'write']), rateLimit: RATE })
  publishOne.mockResolvedValue({ ok: true, platform: 'x', at: new Date(), cloudTaskName: 't' })
  scheduleOne.mockResolvedValue({ ok: true, platform: 'x', at: new Date(SOON), cloudTaskName: 't' })
  requeue.mockResolvedValue({ scheduledFor: new Date(), platform: 'x' })
})

describe('the account check before a send', () => {
  it.each([
    [{ issue: 'needs_reconnect', accountName: 'Acme', message: 'm' }, 409, 'token_invalid'],
    [{ issue: 'pending_payment', accountName: 'Acme', message: 'm' }, 409, 'account_pending_payment'],
    [{ issue: 'account_not_connected', message: 'm' }, 400, 'account_unresolved'],
  ])('refuses %o as %i %s before anything is queued, on publish and schedule', async (issue, status, code) => {
    issues.mockResolvedValue([issue])
    for (const res of [await publish(req(), byPost('p1')), await schedule(req({ scheduledFor: SOON }), byPost('p1'))]) {
      expect(res.status).toBe(status)
      const body = await res.json()
      expect(body.error.code).toBe(code)
      expect(body.error.message).not.toMatch(/update_post|get_connection_urls|reauthUrl/)
      if (status === 409) expect(body.error.connectionsUrl).toBe('https://antwork.io/workspace/ws-1/connections')
    }
    expect(issues).toHaveBeenCalledWith('ws-1', 'acc-x', 'user-1')
    expect(publishOne).not.toHaveBeenCalled()
    expect(scheduleOne).not.toHaveBeenCalled()
    issues.mockResolvedValue([])
  })

  it('also stops the retry of a failed post', async () => {
    docs.p1 = post({ status: 'failed' })
    issues.mockResolvedValueOnce([{ issue: 'needs_reconnect', message: 'm' }])
    expect((await publish(req(), byPost('p1'))).status).toBe(409)
    expect(requeue).not.toHaveBeenCalled()
  })
})

describe('POST /api/v1/posts/{id}/publish', () => {
  it('asks for `publish`, queues through publishPostById, answers 202 with the post', async () => {
    const res = await publish(req(), byPost('p1'))
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'publish' })
    expect(res.status).toBe(202)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('10000')
    expect(publishOne).toHaveBeenCalledWith({ postId: 'p1', post: docs.p1, workspaceId: 'ws-1', surface: 'api_publish', actorId: 'user-1', tiktokSettings: undefined })
    expect(await res.json()).toMatchObject({ object: 'post', id: 'p1', retried: false })
  })

  it('answers what the key cannot do with the authenticator', async () => {
    auth.mockResolvedValueOnce({ ok: false, response: new Response('{}', { status: 403 }) })
    expect((await publish(req(), byPost('p1'))).status).toBe(403)
    expect(publishOne).not.toHaveBeenCalled()
  })

  it("is 404 for another owner's post, a deleted one, or none", async () => {
    docs = { theirs: post({ ownerId: 'u2', workspaceId: 'ws-2' }), gone: post({ deletedAt: new Date() }) }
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
    expect(requeue).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }), 'ws-1', 'api_retry', 'api')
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
    docs = { live: post({ status: 'published' }), theirs: post({ ownerId: 'u2', workspaceId: 'ws-2', status: 'scheduled' }) }
    expect((await unschedule(req(), byPost('live'))).status).toBe(409)
    expect((await unschedule(req(), byPost('theirs'))).status).toBe(404)
  })
})

describe('campaigns', () => {
  const listed = (...ids: string[]) => ({ ok: true, posts: ids.map((id) => ({ id, data: docs[id] })), nextCursor: null })

  beforeEach(() => {
    docs = {
      a: post({ accountId: 'acc-li', platform: 'linkedin' }),
      b: post({ accountId: 'acc-x', platform: 'x' }),
      c: post({ accountId: 'acc-th', platform: 'threads', status: 'failed' }),
    }
  })

  it("reads the caller's campaign posts through listPosts, and 404s an unknown or someone else's", async () => {
    list.mockResolvedValueOnce({ ok: true, posts: [], nextCursor: null })
    const res = await publishCampaign(req(), byCampaign('camp-x'))
    expect(res.status).toBe(404)
    expect((await res.json()).error.code).toBe('campaign_not_found')
    expect(list).toHaveBeenCalledWith({ ownerId: 'user-1', filters: { campaignId: 'camp-x' }, limit: 11 })
  })

  it('refuses more than 10 posts', async () => {
    list.mockResolvedValueOnce({ ok: true, posts: Array.from({ length: 11 }, (_, i) => ({ id: `p${i}`, data: {} })), nextCursor: null })
    const res = await publishCampaign(req(), byCampaign('camp-1'))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'too_many_posts', param: 'campaignId' })
    expect(publishOne).not.toHaveBeenCalled()
  })

  it('sends each post on its own, oldest first: one refused, one retried, one sent', async () => {
    // listPosts answers newest first.
    list.mockResolvedValueOnce(listed('c', 'b', 'a'))
    publishOne
      .mockResolvedValueOnce({ ok: true, platform: 'linkedin', at: new Date(), cloudTaskName: 't' })
      .mockResolvedValueOnce({ ok: false, refusal: { kind: 'dispatch', refusal: { error: 'over_character_limit', message: 'long' } } })
    const res = await publishCampaign(req(), byCampaign('camp-1'))
    expect(res.status).toBe(202)
    const body = await res.json()
    expect(body).toMatchObject({ object: 'post_batch', campaignId: 'camp-1' })
    expect(body.posts.map((r: Record<string, unknown>) => [r.id, r.status, r.reason, r.retried])).toEqual([
      ['a', 'accepted', null, false],
      ['b', 'rejected', 'text_too_long', undefined],
      ['c', 'accepted', null, true],
    ])
    expect(body.posts[1]).toMatchObject({ editUrl: 'e/b', platform: 'x', accountId: 'acc-x' })
  })

  it('reports a post that could not be queued, and still sends the rest', async () => {
    list.mockResolvedValueOnce(listed('b', 'a'))
    publishOne.mockRejectedValueOnce(new Error('PERMISSION_DENIED')).mockResolvedValueOnce({ ok: true, platform: 'x', at: new Date(), cloudTaskName: 't' })
    const body = await (await publishCampaign(req(), byCampaign('camp-1'))).json()
    expect(body.posts.map((r: Record<string, unknown>) => [r.id, r.status, r.reason])).toEqual([
      ['a', 'failed', 'schedule_failed'],
      ['b', 'accepted', null],
    ])
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'api.v1.campaigns.send', { distinctId: 'user-1' })
  })

  it('is a 400 carrying every post when none was accepted', async () => {
    list.mockResolvedValueOnce(listed('b', 'a'))
    publishOne.mockResolvedValue({ ok: false, refusal: { kind: 'published' } })
    const res = await publishCampaign(req(), byCampaign('camp-1'))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatchObject({ code: 'post_already_published', param: 'campaignId' })
    expect(body.posts).toHaveLength(2)
  })

  it('schedules every post at the one time, and checks the time first', async () => {
    list.mockResolvedValueOnce(listed('b', 'a'))
    const res = await scheduleCampaign(req({ scheduledFor: SOON }), byCampaign('camp-1'))
    expect(res.status).toBe(202)
    expect(scheduleOne).toHaveBeenCalledTimes(2)
    expect(scheduleOne).toHaveBeenCalledWith(expect.objectContaining({ postId: 'a', at: new Date(SOON), surface: 'api_schedule' }))

    const bad = await scheduleCampaign(req({ scheduledFor: '2020-01-01T00:00:00Z' }), byCampaign('camp-1'))
    expect((await bad.json()).error.code).toBe('scheduled_for_in_past')
    expect(list).toHaveBeenCalledTimes(1)
  })
})
