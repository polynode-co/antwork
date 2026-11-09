/**
 * `POST /api/v1/posts/{id}/media/fit`: MCP `add_media(fit=…)` on the REST
 * API. `fitPostMedia` (the ratio rule, sharp, the library copy) is
 * `fit-post-media.test.ts`'s; here it is mocked, and what is pinned is the
 * route: the scope, the body, whose post it is, the edit rule PUT /media
 * applies, each engine outcome in its code and status, and the answer.
 */

import { POST } from '@/app/api/v1/posts/[postId]/media/fit/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { fitPostMedia } from '@/lib/posts/fit-post-media'
import { postDetail } from '@/lib/api-v1/post-result'
import { DOCUMENTED_ERROR_CODES } from '@/lib/api-v1/documented-codes'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/posts/fit-post-media', () => ({ fitPostMedia: jest.fn() }))
jest.mock('@/lib/api-v1/post-result', () => ({ postDetail: jest.fn(async (id: string) => ({ object: 'post', id })) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async (uid?: string, wid?: string) => uid === 'user-1' && String(wid) === 'ws-1'),
}))

let posts: Record<string, Record<string, unknown>>
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({ get: async () => ({ id, exists: !!posts[id], data: () => posts[id] }) }),
    }),
  }),
}))

const auth = authenticateApiV1 as jest.Mock
const fit = fitPostMedia as jest.Mock

const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-11-09T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const ORIGINAL = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fwide.jpg?alt=media'
const FITTED = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Ffit-crop-1.jpg?alt=media'
const POST_ID = 'pIg1234567890abcdefg'

const call = (body: unknown, postId = POST_ID) =>
  POST(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => body, headers: new Headers() } as any,
    { params: Promise.resolve({ postId }) },
  )
const json = async (res: Response) => ({ status: res.status, body: await res.json() })

beforeEach(() => {
  jest.clearAllMocks()
  posts = {
    [POST_ID]: { workspaceId: 'ws-1', platform: 'instagram', status: 'draft', content: { mediaUrls: [ORIGINAL] } },
    pTheirs12345678901234: { workspaceId: 'ws-9', platform: 'instagram', status: 'draft' },
    pLive1234567890123456: { workspaceId: 'ws-1', platform: 'instagram', status: 'published' },
  }
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['media'] }, rateLimit: RATE })
  fit.mockResolvedValue({
    ok: true,
    attached: [POST_ID],
    notAttached: [],
    publishBlockers: {},
    fitted: [{ postId: POST_ID, from: ORIGINAL, url: FITTED, mediaId: 'mFit', width: 1080, height: 1350 }],
    fitNotes: [],
  })
})

describe('POST /api/v1/posts/{id}/media/fit', () => {
  it('answers what authentication refused, and asks for `media`', async () => {
    auth.mockResolvedValueOnce({ ok: false, response: new Response('{}', { status: 401 }) })
    expect((await call({ mode: 'crop' })).status).toBe(401)
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'media' })
    expect(fit).not.toHaveBeenCalled()
  })

  it.each(['crop', 'pad'])('fits with fitPostMedia, as MCP add_media(fit="%s"), and answers what changed with the post', async (mode) => {
    const res = await call({ mode })
    const { status, body } = await json(res)
    expect(status).toBe(200)
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9999')
    expect(fit).toHaveBeenCalledWith({ workspaceId: 'ws-1', actorId: 'user-1', postIds: [POST_ID], mode })
    expect(body).toEqual({
      object: 'post_media_fit',
      mode,
      fitted: [{ from: ORIGINAL, url: FITTED, mediaId: 'mFit', width: 1080, height: 1350 }],
      fitNotes: [],
      post: { object: 'post', id: POST_ID },
    })
    expect(postDetail).toHaveBeenCalledWith(POST_ID, posts[POST_ID])
  })

  it('passes the notes on images it left as they were, and a platform with no ratio rule is not an error', async () => {
    fit.mockResolvedValueOnce({
      ok: true, attached: [], notAttached: [], publishBlockers: {}, fitted: [],
      fitNotes: [{ postId: POST_ID, reason: 'no_ratio_rule', message: 'linkedin takes images of any aspect ratio here, so nothing was fitted.' }],
    })
    const { status, body } = await json(await call({ mode: 'pad' }))
    expect(status).toBe(200)
    expect(body.fitNotes).toEqual([{ reason: 'no_ratio_rule', message: expect.any(String) }])
  })

  it('says when a scheduled post kept its media because the fitted list would not publish', async () => {
    const refusal = { error: 'media_required', message: 'No.' }
    fit.mockResolvedValueOnce({
      ok: true, attached: [], publishBlockers: {}, fitted: [], fitNotes: [],
      notAttached: [{ postId: POST_ID, reason: 'publish_blocked', message: 'Kept.', refusal }],
    })
    const { status, body } = await json(await call({ mode: 'crop' }))
    expect(status).toBe(200)
    expect(body.notApplied).toEqual({ reason: 'publish_blocked', message: 'Kept.', refusal })
  })

  it.each([
    ['no body', null],
    ['no mode', {}],
    ['an unknown mode', { mode: 'stretch' }],
    ['an array', ['crop']],
  ])('refuses %s with invalid_body before fitting', async (_label, body) => {
    const res = await json(await call(body))
    expect(res.status).toBe(400)
    expect(res.body.error).toMatchObject({ code: 'invalid_body', param: 'mode' })
    expect(fit).not.toHaveBeenCalled()
  })

  it.each([
    ["another owner's post", 'pTheirs12345678901234'],
    ['a post that does not exist', 'pNope1234567890123456'],
    ['an id that is not a document id', 'a/b'],
  ])('answers 404 post_not_found for %s', async (_label, id) => {
    const res = await json(await call({ mode: 'crop' }, id))
    expect(res.status).toBe(404)
    expect(res.body.error.code).toBe('post_not_found')
    expect(fit).not.toHaveBeenCalled()
  })

  it('refuses a published post with 409 post_already_published, as PUT /media does', async () => {
    const res = await json(await call({ mode: 'crop' }, 'pLive1234567890123456'))
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('post_already_published')
    expect(fit).not.toHaveBeenCalled()
  })

  it.each([
    ['the engine refused a file outside the library', { ok: false, refusal: { error: 'media_not_in_library', message: 'Not in the library.' } }, 400, 'media_not_in_library'],
    ['the post was published meanwhile', { ok: true, attached: [], publishBlockers: {}, fitted: [], fitNotes: [], notAttached: [{ postId: POST_ID, reason: 'post_already_published', message: 'Published.' }] }, 409, 'post_already_published'],
    ['the post went meanwhile', { ok: true, attached: [], publishBlockers: {}, fitted: [], fitNotes: [], notAttached: [{ postId: POST_ID, reason: 'post_not_found', message: 'Gone.' }] }, 404, 'post_not_found'],
    ['the write failed', { ok: true, attached: [], publishBlockers: {}, fitted: [], fitNotes: [], notAttached: [{ postId: POST_ID, reason: 'attach_failed', message: 'Failed.' }] }, 500, 'internal_error'],
  ])('answers %s with %i %s', async (_label, outcome, status, code) => {
    fit.mockResolvedValueOnce(outcome)
    const res = await json(await call({ mode: 'crop' }))
    expect(res.status).toBe(status)
    expect(res.body.error.code).toBe(code)
    expect(DOCUMENTED_ERROR_CODES).toContain(code)
  })

  it('reports a thrown fit as a 500', async () => {
    fit.mockRejectedValueOnce(new Error('sharp crashed'))
    expect((await call({ mode: 'crop' })).status).toBe(500)
  })
})
