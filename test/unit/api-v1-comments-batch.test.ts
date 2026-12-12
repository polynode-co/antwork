/**
 * `GET /api/v1/posts/comments?ids=` (#3096): the comments on several
 * published posts in one request, MCP `get_post(post_ids=…,
 * include_comments=True)`.
 *
 * The read itself is `listPostComments`, the one behind
 * `GET /api/v1/posts/{id}/comments`, mocked here. What the batch adds: each
 * post answered alone with the one-post call's own error, the bound of 5, the
 * answer when no post could be read, and one authentication for the call.
 */

import { GET as commentsBatch } from '@/app/api/v1/posts/comments/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { listPostComments } from '@/lib/comments/service'
import { reportServerError } from '@/lib/server-error-reporting'
import { MAX_BATCH_COMMENTS } from '@/lib/api-v1/batch-limits'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/comments/service', () => ({
  listPostComments: jest.fn(),
  MAX_COMMENTS_LIMIT: 50,
  DEFAULT_COMMENTS_LIMIT: 20,
}))

const auth = authenticateApiV1 as jest.Mock
const list = listPostComments as jest.Mock
const report = reportServerError as jest.Mock

const RATE = {
  allowed: true, limit: 120, remaining: 119,
  resetAt: new Date('2026-11-20T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const get = (query: string) => ({ url: `https://antwork.io/api/v1/posts/comments?${query}`, headers: new Headers() }) as any
const read = (postId: string) => ({
  ok: true, postId, platform: 'x', accountId: 'acc-x', comments: [{ id: `c-${postId}` }], nextCursor: null, reply: { allowed: true, topLevel: true },
})
const refused = (code: string, status: number) => ({ ok: false, code, status, message: `${code} message` })

beforeEach(() => {
  jest.clearAllMocks()
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['read'], environment: 'live' }, rateLimit: RATE })
  list.mockImplementation(async (postId: string) => read(postId))
})

describe('GET /api/v1/posts/comments?ids=', () => {
  it('asks for `read` once and answers each post alone, in the order asked', async () => {
    list
      .mockResolvedValueOnce(read('p1'))
      .mockResolvedValueOnce(refused('comments_unsupported', 409))
      .mockResolvedValueOnce(refused('post_not_found', 404))
    const res = await commentsBatch(get('ids=p1,p2,p3&limit=5'))
    expect(auth).toHaveBeenCalledTimes(1)
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'read' })
    expect(res.status).toBe(200)
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('119')
    const body = await res.json()
    expect(body).toMatchObject({ object: 'post_comments_batch', readCount: 1, failedCount: 2 })
    expect(body.posts[0]).toMatchObject({ postId: 'p1', platform: 'x', comments: [{ id: 'c-p1' }] })
    expect(body.posts[1]).toMatchObject({ object: 'post_error', id: 'p2', error: { code: 'comments_unsupported' } })
    expect(body.posts[2]).toMatchObject({ object: 'post_error', id: 'p3', error: { code: 'post_not_found' } })
    // `limit` is per post, and a batch has no cursor.
    expect(list.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([
      ['p1', { actorId: 'user-1', surface: 'api' }, { limit: 5, cursor: null }],
      ['p2', { actorId: 'user-1', surface: 'api' }, { limit: 5, cursor: null }],
      ['p3', { actorId: 'user-1', surface: 'api' }, { limit: 5, cursor: null }],
    ])
  })

  it('answers the first error with its status, and still the rows, when no post could be read', async () => {
    list.mockResolvedValue(refused('not_published', 409))
    const res = await commentsBatch(get('ids=p1,p2'))
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.error.code).toBe('not_published')
    expect(body).toMatchObject({ readCount: 0, failedCount: 2 })
  })

  it('reports one read that throws and still answers the others', async () => {
    list.mockRejectedValueOnce(new Error('network down'))
    const res = await commentsBatch(get('ids=p1,p2'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(report).toHaveBeenCalledWith(expect.any(Error), 'api.v1.posts.comments.list_batch', { distinctId: 'user-1' })
    expect(body.posts[0]).toMatchObject({ object: 'post_error', error: { code: 'internal_error' } })
    expect(body.posts[1]).toMatchObject({ postId: 'p2' })
  })

  it(`reads at most ${MAX_BATCH_COMMENTS} posts, fewer than a plain read`, async () => {
    const many = Array.from({ length: MAX_BATCH_COMMENTS + 1 }, (_, i) => `p${i}`).join(',')
    const res = await commentsBatch(get(`ids=${many}`))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'too_many_posts', param: 'ids' })
    expect(list).not.toHaveBeenCalled()
  })

  it.each([['', 'invalid_filter', 'ids'], ['ids=', 'invalid_filter', 'ids'], ['ids=p1&limit=0', 'invalid_limit', 'limit'], ['ids=p1&limit=51', 'invalid_limit', 'limit']])(
    'refuses "%s" as %s',
    async (query, code, param) => {
      const res = await commentsBatch(get(query))
      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatchObject({ code, param })
      expect(list).not.toHaveBeenCalled()
    },
  )
})
