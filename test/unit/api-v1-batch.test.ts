/**
 * The API's batches over stored posts (#3096): `POST /api/v1/posts/publish`,
 * `/unschedule` and `/delete`, and `GET /api/v1/posts?ids=`.
 *
 * Each is the one-post endpoint per post, so what is tested is what a batch
 * adds: every post answered alone (a missing or refused one never stops the
 * rest), the bound and its `too_many_posts` split, the status when no post
 * went through, and that the whole call is one authentication, which is one
 * request against the rate limit. The engines are mocked, as in
 * `api-v1-send.test.ts`.
 */

import { POST as publishBatch } from '@/app/api/v1/posts/publish/route'
import { POST as unscheduleBatch } from '@/app/api/v1/posts/unschedule/route'
import { POST as deleteBatch } from '@/app/api/v1/posts/delete/route'
import { GET as listPosts } from '@/app/api/v1/posts/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { withIdempotency } from '@/lib/api-v1/idempotency'
import { publishPostById } from '@/lib/posts/publish-post'
import { requeueFailedPost } from '@/lib/posts/retry-post'
import { unschedulePostById } from '@/lib/posts/unschedule-post'
import { deletePostWithCascade } from '@/lib/posts/delete-post'
import { reportServerError } from '@/lib/server-error-reporting'
import { MAX_BATCH_CHANGE, MAX_BATCH_PUBLISH, MAX_BATCH_READ } from '@/lib/api-v1/batch-limits'
import { readPostIds, tooManyPosts } from '@/lib/api-v1/post-ids-batch'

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
jest.mock('@/lib/posts/delete-post', () => ({ deletePostWithCascade: jest.fn() }))
jest.mock('@/lib/posts/list-posts', () => ({ listPosts: jest.fn() }))
jest.mock('@/lib/posts/create-posts', () => ({
  ...jest.requireActual('@/lib/posts/create-posts'),
  createPosts: jest.fn(),
  resolveTargets: jest.fn(),
}))
jest.mock('@/lib/services/metrics-refresh-service', () => ({ wantsLiveRead: () => false, liveReadNow: jest.fn() }))
jest.mock('@/lib/api-v1/post-result', () => ({
  postDetail: jest.fn(async (id: string, data: Record<string, unknown>) => ({
    object: 'post', id, status: data.status, readiness: null, editUrl: `e/${id}`, settingsUrl: `s/${id}`,
  })),
  postReadiness: jest.fn(),
  postResultLinks: (_w: string, id: string) => ({ editUrl: `e/${id}`, settingsUrl: `s/${id}` }),
}))
jest.mock('@/lib/api-v1/idempotency', () => ({
  ...jest.requireActual('@/lib/api-v1/idempotency'),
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
  const adminDb = { collection: () => ({ doc }) }
  return { getAdminDb: () => adminDb, adminDb }
})

const auth = authenticateApiV1 as jest.Mock
const idem = withIdempotency as jest.Mock
const publishOne = publishPostById as jest.Mock
const requeue = requeueFailedPost as jest.Mock
const unscheduleOne = unschedulePostById as jest.Mock
const deleteOne = deletePostWithCascade as jest.Mock
const report = reportServerError as jest.Mock

const RATE = {
  allowed: true, limit: 120, remaining: 119,
  resetAt: new Date('2026-11-20T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const principal = (scopes: string[]) => ({ keyId: 'k1', ownerId: 'user-1', scopes, environment: 'live' })
const post = (over: Record<string, unknown> = {}) => ({
  ownerId: 'user-1', workspaceId: 'ws-1', accountId: 'acc-x', platform: 'x', status: 'draft', content: { text: 'hi' },
  ...over,
})
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (body?: unknown) => ({ json: async () => body ?? {}, headers: new Headers() }) as any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const get = (query: string) => ({ url: `https://antwork.io/api/v1/posts?${query}`, headers: new Headers() }) as any
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`)

beforeEach(() => {
  jest.clearAllMocks()
  docs = { p1: post(), p2: post({ status: 'scheduled' }), p3: post({ status: 'published' }), other: post({ workspaceId: 'ws-9' }) }
  auth.mockResolvedValue({ ok: true, principal: principal(['read', 'write', 'publish']), rateLimit: RATE })
  publishOne.mockResolvedValue({ ok: true, platform: 'x', at: new Date(), cloudTaskName: 't' })
  requeue.mockResolvedValue({ scheduledFor: new Date(), platform: 'x' })
  deleteOne.mockImplementation(async (id: string) => ({
    postId: id, softDeleted: false, platformDeletionQueuedFor: [], platformDeletionUnsupported: [],
  }))
})

describe('postIds', () => {
  it('takes a list or a comma-separated string, once per id, in the order given', () => {
    expect(readPostIds(['b', 'a', 'b', ' a '], 5, 'postIds')).toEqual({ ok: true, ids: ['b', 'a'] })
    expect(readPostIds('a, b,,a', 5, 'ids')).toEqual({ ok: true, ids: ['a', 'b'] })
  })

  it.each([[undefined], [[]], [['']], [[1, 2]], [{ a: 1 }], ['']])('refuses %p as invalid_body', (value) => {
    expect(readPostIds(value, 5, 'postIds')).toMatchObject({ ok: false, code: 'invalid_body', param: 'postIds' })
  })

  it('refuses more than the bound with the split to send instead', () => {
    const refused = readPostIds(ids(40), 25, 'postIds')
    expect(refused).toMatchObject({ ok: false, code: 'too_many_posts' })
    expect(tooManyPosts(40, 25, 'postIds').message).toBe(
      '40 sent in `postIds`; one call takes at most 25. Send 2 calls instead, postIds 1-25, then 26-40.',
    )
    expect(tooManyPosts(51, 50, 'postIds').message).toContain('postIds 1-50, then 51.')
  })
})

describe('POST /api/v1/posts/publish', () => {
  it('asks for `publish` once, sends each post on its own and answers a post_result per post', async () => {
    publishOne
      .mockResolvedValueOnce({ ok: true, platform: 'x', at: new Date(), cloudTaskName: 't' })
      .mockResolvedValueOnce({ ok: false, refusal: { kind: 'published' } })
    const res = await publishBatch(req({ postIds: ['p1', 'p3', 'missing', 'other'] }))
    expect(auth).toHaveBeenCalledTimes(1)
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'publish' })
    expect(res.status).toBe(202)
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('119')
    const body = await res.json()
    expect(body).toMatchObject({ object: 'post_batch', campaignId: null })
    expect(body.posts.map((r: { id: string; status: string; reason: string | null }) => [r.id, r.status, r.reason])).toEqual([
      ['p1', 'accepted', null],
      ['p3', 'rejected', 'post_already_published'],
      // Neither an unknown id nor another owner's post stops the rest, and both read the same.
      ['missing', 'rejected', 'post_not_found'],
      ['other', 'rejected', 'post_not_found'],
    ])
    expect(publishOne).toHaveBeenCalledTimes(2)
  })

  it('retries a failed post, as the one-post publish does', async () => {
    docs.p1 = post({ status: 'failed' })
    const body = await (await publishBatch(req({ postIds: ['p1'] }))).json()
    expect(requeue).toHaveBeenCalledTimes(1)
    expect(body.posts[0]).toMatchObject({ status: 'accepted', retried: true })
  })

  it('answers 400 with the first reason, and still the rows, when no post was accepted', async () => {
    const res = await publishBatch(req({ postIds: ['missing', 'other'] }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatchObject({ code: 'post_not_found', param: 'postIds' })
    expect(body.posts).toHaveLength(2)
  })

  it('reports a post that could not be queued and goes on to the next', async () => {
    publishOne.mockRejectedValueOnce(new Error('cloud tasks down'))
    const body = await (await publishBatch(req({ postIds: ['p1', 'p2'] }))).json()
    expect(report).toHaveBeenCalledWith(expect.any(Error), 'api.v1.posts.publish_batch', { distinctId: 'user-1' })
    expect(body.posts.map((r: { status: string; reason: string | null }) => [r.status, r.reason])).toEqual([
      ['failed', 'schedule_failed'],
      ['accepted', null],
    ])
  })

  it(`takes at most ${MAX_BATCH_PUBLISH} posts`, async () => {
    const res = await publishBatch(req({ postIds: ids(MAX_BATCH_PUBLISH + 1) }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'too_many_posts', param: 'postIds' })
    expect(publishOne).not.toHaveBeenCalled()
  })

  it.each([[null], [[]], [{ postIds: [] }], [{ postIds: 7 }]])('refuses the body %p', async (body) => {
    const res = await publishBatch({ json: async () => body, headers: new Headers() } as never)
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('invalid_body')
  })

  it('keys the Idempotency-Key on the posts, and hands each TikTok post its own settings', async () => {
    docs.t1 = post({ platform: 'tiktok', accountId: 'acc-t' })
    await publishBatch(req({ postIds: ['t1', 'p1'], tiktokSettings: { privacyLevel: 'SELF_ONLY', userConsented: true } }))
    expect(idem.mock.calls[0][2]).toMatchObject({ postIds: ['t1', 'p1'], action: 'publish' })
    // One flat answer covers the call's TikTok posts and nothing else.
    expect(publishOne.mock.calls[0][0]).toMatchObject({ postId: 't1', tiktokSettings: { privacyLevel: 'SELF_ONLY', userConsented: true } })
    expect(publishOne.mock.calls[1][0].tiktokSettings).toBeUndefined()
  })

  it('refuses one TikTok answer for two TikTok accounts', async () => {
    docs.t1 = post({ platform: 'tiktok', accountId: 'acc-t' })
    docs.t2 = post({ platform: 'tiktok', accountId: 'acc-u' })
    const res = await publishBatch(req({ postIds: ['t1', 't2'], tiktokSettings: { privacyLevel: 'SELF_ONLY' } }))
    expect(res.status).toBe(400)
    const { error } = await res.json()
    expect(error).toMatchObject({ code: 'invalid_option', param: 'tiktokSettings' })
    expect(error.message).toContain('This batch has TikTok posts on several accounts')
  })
})

describe('POST /api/v1/posts/unschedule', () => {
  it('asks for `write` once, unschedules the scheduled ones and answers every post alone', async () => {
    const res = await unscheduleBatch(req({ postIds: ['p2', 'p1', 'p3', 'missing'] }))
    expect(auth).toHaveBeenCalledTimes(1)
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'write' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ object: 'post_unschedule_batch', unscheduledCount: 1, failedCount: 2 })
    expect(unscheduleOne).toHaveBeenCalledTimes(1)
    expect(unscheduleOne.mock.calls[0][0]).toBe('p2')
    expect(body.posts[0]).toMatchObject({ object: 'post', id: 'p2', unscheduled: true })
    // A draft is already where the caller wants it: answered, nothing changed.
    expect(body.posts[1]).toMatchObject({ object: 'post', id: 'p1', unscheduled: false })
    expect(body.posts[2]).toMatchObject({ object: 'post_error', id: 'p3', error: { code: 'post_already_published' } })
    expect(body.posts[3]).toMatchObject({ object: 'post_error', id: 'missing', error: { code: 'post_not_found' } })
  })

  it('answers the first error with its status, and still the rows, when every post failed', async () => {
    const res = await unscheduleBatch(req({ postIds: ['p3', 'missing'] }))
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.error.code).toBe('post_already_published')
    expect(body).toMatchObject({ unscheduledCount: 0, failedCount: 2 })
    expect(body.posts).toHaveLength(2)
  })

  it('reports one post that throws and still unschedules the next', async () => {
    docs.p4 = post({ status: 'scheduled' })
    unscheduleOne.mockRejectedValueOnce(new Error('task gone'))
    const res = await unscheduleBatch(req({ postIds: ['p2', 'p4'] }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(report).toHaveBeenCalledTimes(1)
    expect(body.posts[0]).toMatchObject({ object: 'post_error', error: { code: 'internal_error' } })
    expect(body.posts[1]).toMatchObject({ id: 'p4', unscheduled: true })
  })

  it(`takes at most ${MAX_BATCH_CHANGE} posts`, async () => {
    const res = await unscheduleBatch(req({ postIds: ids(MAX_BATCH_CHANGE + 1) }))
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('too_many_posts')
    expect(unscheduleOne).not.toHaveBeenCalled()
  })
})

describe('POST /api/v1/posts/delete', () => {
  it('asks for `write` once and deletes each post through the one-post cascade', async () => {
    const res = await deleteBatch(req({ postIds: ['p1', 'missing', 'p2', 'other'] }))
    expect(auth).toHaveBeenCalledTimes(1)
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'write' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ object: 'post_delete_batch', deletedCount: 2, failedCount: 2 })
    expect(body.posts.map((r: { object: string; id: string }) => [r.object, r.id])).toEqual([
      ['post_deleted', 'p1'],
      ['post_error', 'missing'],
      ['post_deleted', 'p2'],
      ['post_error', 'other'],
    ])
    // Another owner's post never reaches the helper.
    expect(deleteOne.mock.calls.map((c) => c[0])).toEqual(['p1', 'p2'])
    expect(deleteOne.mock.calls[0][1]).toEqual({ userId: 'user-1', deleteFromPlatforms: false })
  })

  it('removes the live posts only when asked, and for every post in the call', async () => {
    await deleteBatch(req({ postIds: ['p1', 'p2'], deleteFromPlatform: true }))
    expect(deleteOne.mock.calls.every((c) => c[1].deleteFromPlatforms === true)).toBe(true)
    const res = await deleteBatch(req({ postIds: ['p1'], deleteFromPlatform: 'yes' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'invalid_body', param: 'deleteFromPlatform' })
  })

  it('answers 404 with the rows when none of the ids is a post of the caller', async () => {
    const res = await deleteBatch(req({ postIds: ['missing', 'other'] }))
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error.code).toBe('post_not_found')
    expect(body).toMatchObject({ deletedCount: 0, failedCount: 2 })
    expect(deleteOne).not.toHaveBeenCalled()
  })

  it('reports one delete that throws and goes on', async () => {
    deleteOne.mockRejectedValueOnce(new Error('boom'))
    const body = await (await deleteBatch(req({ postIds: ['p1', 'p2'] }))).json()
    expect(report).toHaveBeenCalledWith(expect.any(Error), 'api.v1.posts.delete_batch', { distinctId: 'user-1' })
    expect(body).toMatchObject({ deletedCount: 1, failedCount: 1 })
  })

  it(`takes at most ${MAX_BATCH_CHANGE} posts`, async () => {
    const res = await deleteBatch(req({ postIds: ids(MAX_BATCH_CHANGE + 1) }))
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('too_many_posts')
    expect(deleteOne).not.toHaveBeenCalled()
  })
})

describe('GET /api/v1/posts?ids=', () => {
  it('answers the posts found in the order asked, in one request, and lists the rest in notFound', async () => {
    const res = await listPosts(get('ids=p2,missing,p1,other,p2'))
    expect(auth).toHaveBeenCalledTimes(1)
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'read' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ object: 'list', nextCursor: null, notFound: ['missing', 'other'] })
    expect(body.posts.map((p: { id: string; status: string }) => [p.id, p.status])).toEqual([
      ['p2', 'scheduled'],
      ['p1', 'draft'],
    ])
  })

  it(`reads at most ${MAX_BATCH_READ} posts`, async () => {
    const res = await listPosts(get(`ids=${ids(MAX_BATCH_READ + 1).join(',')}`))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'too_many_posts', param: 'ids' })
  })

  it.each(['status=draft', 'workspaceId=ws-1', 'limit=5', 'attention=true', 'cursor=x'])('does not combine with %s', async (other) => {
    const res = await listPosts(get(`ids=p1&${other}`))
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('invalid_filter')
  })

  it('refuses an empty ids', async () => {
    const res = await listPosts(get('ids='))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'invalid_filter', param: 'ids' })
  })
})
