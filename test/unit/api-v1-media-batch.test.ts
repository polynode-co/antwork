/**
 * `PUT /api/v1/posts/media` (#3181): the media lists of several posts set in
 * one request, MCP `attach_media(updates=…)`.
 *
 * Each entry is the one-post set (`setOnePostMedia`, which
 * `PUT /api/v1/posts/{id}/media` runs too; `api-v1-update.test.ts` holds that
 * route). What is the batch's: the body's shape, the bound, a post answered
 * alone, the rows in the order given, and the answer when no post went
 * through. `attachMedia` is mocked.
 */

import { PUT as mediaBatch } from '@/app/api/v1/posts/media/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { attachMedia } from '@/lib/posts/attach-media'
import { reportServerError } from '@/lib/server-error-reporting'
import { MAX_BATCH_MEDIA } from '@/lib/api-v1/batch-limits'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/attach-media', () => ({ attachMedia: jest.fn() }))
jest.mock('@/lib/api-v1/post-result', () => ({
  postDetail: jest.fn(async (id: string, data: Record<string, unknown>) => ({ object: 'post', id, status: data.status, readiness: null })),
}))

let docs: Record<string, Record<string, unknown> | undefined>
jest.mock('@/lib/workspace-access', () => ({
  // Access is workspace membership: user-1 belongs to ws-1, nothing else.
  isWorkspaceMember: jest.fn(async (uid?: string, wid?: string) => uid === 'user-1' && wid === 'ws-1'),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({ get: async () => ({ id, exists: !!docs[id], data: () => docs[id] }) }),
    }),
  }),
}))

const auth = authenticateApiV1 as jest.Mock
const attach = attachMedia as jest.Mock
const report = reportServerError as jest.Mock

const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-09-24T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const URL_A = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fa.jpg?alt=media'
const URL_B = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fb.mp4?alt=media'

const post = (over: Record<string, unknown> = {}) => ({
  ownerId: 'user-1', workspaceId: 'ws-1', accountId: 'acc-x', platform: 'x',
  status: 'draft', content: { text: 'hi', mediaUrls: [] },
  ...over,
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const put = (body: unknown) => mediaBatch({ json: async () => body, headers: new Headers() } as any)

beforeEach(() => {
  jest.clearAllMocks()
  docs = { p1: post(), p2: post({ status: 'scheduled' }), live: post({ status: 'published' }), theirs: post({ workspaceId: 'ws-2' }) }
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['media'], environment: 'live' }, rateLimit: RATE })
  attach.mockImplementation(async ({ postIds }: { postIds: string[] }) => ({ ok: true, attached: postIds, notAttached: [], publishBlockers: {} }))
})

describe('PUT /api/v1/posts/media', () => {
  it('answers what the key cannot do with the authenticator, and asks for `media`', async () => {
    auth.mockResolvedValueOnce({ ok: false, response: new Response('{}', { status: 401 }) })
    expect((await put({ updates: [{ postId: 'p1', media: [] }] })).status).toBe(401)
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'media' })
  })

  it('sets each post its own list through the one-post set, in the order given', async () => {
    const res = await put({ updates: [{ postId: 'p2', media: [URL_B] }, { postId: 'p1', media: [] }] })
    expect(res.status).toBe(200)
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9999')
    expect(attach.mock.calls.map(([call]) => call)).toEqual([
      { postIds: ['p2'], urls: [URL_B], mode: 'replace', actorId: 'user-1', workspaceId: 'ws-1' },
      { postIds: ['p1'], urls: [], mode: 'replace', actorId: 'user-1', workspaceId: 'ws-1' },
    ])
    const body = await res.json()
    expect(body).toMatchObject({ object: 'post_media_batch', updatedCount: 2, failedCount: 0 })
    expect(body.posts.map((row: { id: string }) => row.id)).toEqual(['p2', 'p1'])
    expect(auth).toHaveBeenCalledTimes(1)
  })

  it('answers each post alone: a refused one does not hold the others back', async () => {
    docs.m1 = { workspaceId: 'ws-1', url: URL_A }
    const res = await put({
      updates: [
        { postId: 'p1', media: ['m1'] },
        { postId: 'live', media: [URL_A] },
        { postId: 'theirs', media: [] },
        { postId: 'gone', media: [] },
        { postId: 'p2', media: [1] },
      ],
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ updatedCount: 1, failedCount: 4 })
    expect(body.posts[0]).toMatchObject({ object: 'post', id: 'p1' })
    expect(body.posts.slice(1).map((row: { id: string; error: { code: string } }) => [row.id, row.error.code])).toEqual([
      ['live', 'post_already_published'],
      ['theirs', 'post_not_found'],
      ['gone', 'post_not_found'],
      ['p2', 'invalid_media'],
    ])
    expect(body.posts[4]).toMatchObject({ object: 'post_error', error: { type: 'invalid_request_error', param: 'media' } })
    expect(attach).toHaveBeenCalledTimes(1)
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ postIds: ['p1'], urls: [URL_A] }))
  })

  it('relays a library refusal and the Instagram originality warning on their own rows', async () => {
    attach
      .mockResolvedValueOnce({ ok: false, refusal: { error: 'media_not_in_library', message: 'm', notInLibrary: ['https://x.example/a.jpg'] } })
      .mockResolvedValueOnce({ ok: true, attached: ['p2'], notAttached: [], publishBlockers: {}, originalityWarning: { message: 'reposted', reusedIn: [] } })
    const body = await (await put({ updates: [{ postId: 'p1', media: ['https://x.example/a.jpg'] }, { postId: 'p2', media: [URL_A] }] })).json()
    expect(body.posts[0].error).toMatchObject({ code: 'media_not_in_library', param: 'media' })
    expect(body.posts[1]).toMatchObject({ id: 'p2', originalityWarning: { message: 'reposted' } })
  })

  it('refuses a field an entry does not take, on its row', async () => {
    const body = await (await put({ updates: [{ postId: 'p1', media: [], text: 'x' }, { postId: 'p2', media: [] }] })).json()
    expect(body.posts[0].error).toMatchObject({ code: 'invalid_body', param: 'text' })
    expect(body).toMatchObject({ updatedCount: 1, failedCount: 1 })
  })

  it('answers the first error with its status when no post went through, the rows still there', async () => {
    const res = await put({ updates: [{ postId: 'live', media: [] }, { postId: 'gone', media: [] }] })
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.error.code).toBe('post_already_published')
    expect(body).toMatchObject({ object: 'post_media_batch', updatedCount: 0, failedCount: 2 })
    expect(body.posts).toHaveLength(2)
  })

  it('reports a post that throws and carries on with the rest', async () => {
    attach.mockRejectedValueOnce(new Error('firestore down'))
    const res = await put({ updates: [{ postId: 'p1', media: [] }, { postId: 'p2', media: [] }] })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.posts[0]).toMatchObject({ object: 'post_error', id: 'p1', error: { type: 'api_error', code: 'internal_error' } })
    expect(body.posts[1]).toMatchObject({ object: 'post', id: 'p2' })
    expect(report).toHaveBeenCalledWith(expect.any(Error), 'api.v1.posts.media_batch', { distinctId: 'user-1' })
  })

  it(`takes at most ${MAX_BATCH_MEDIA} entries`, async () => {
    const updates = Array.from({ length: MAX_BATCH_MEDIA + 1 }, (_, i) => ({ postId: `p${i}`, media: [] }))
    const res = await put({ updates })
    expect(res.status).toBe(400)
    const { error } = await res.json()
    expect(error).toMatchObject({ code: 'too_many_posts', param: 'updates' })
    expect(error.message).toContain(`updates 1-${MAX_BATCH_MEDIA}, then ${MAX_BATCH_MEDIA + 1}`)
    expect(attach).not.toHaveBeenCalled()
  })

  it.each([
    ['no body', null, undefined],
    ['an array', [], undefined],
    ['no updates', {}, 'updates'],
    ['empty updates', { updates: [] }, 'updates'],
    ['the one-post body', { media: [URL_A] }, 'media'],
    ['an entry that is not an object', { updates: ['p1'] }, 'updates[0]'],
    ['an entry with no postId', { updates: [{ media: [] }] }, 'updates[0].postId'],
    ['a post named twice', { updates: [{ postId: 'p1', media: [] }, { postId: ' p1 ', media: [URL_A] }] }, 'updates[1].postId'],
  ])('refuses %s before anything is set', async (_label, body, param) => {
    const res = await put(body)
    expect(res.status).toBe(400)
    const { error } = await res.json()
    expect(error.code).toBe('invalid_body')
    expect(error.param).toBe(param)
    expect(attach).not.toHaveBeenCalled()
  })
})
