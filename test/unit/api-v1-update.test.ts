/**
 * `PATCH /api/v1/posts/{id}` and `PUT /api/v1/posts/{id}/media`: the route's
 * own decisions. The engine behind them (`prepareEdit`, `updatePost`,
 * `attachMedia`) is mocked here; `api-v1-parity.test.ts` runs it for real and
 * holds it equal to MCP `update_post`.
 *
 * What is the route's: the key and its scopes (`publish` only when a scheduled
 * post moves), a 404 for another owner's post, a 409 once published, every
 * malformed body refused by name before anything runs, each engine refusal in
 * its public code and status, the edit-kept answers carrying `post`, the
 * Idempotency-Key replay, and the rate-limit headers on every answer.
 */

import { PATCH } from '@/app/api/v1/posts/[postId]/route'
import { PUT } from '@/app/api/v1/posts/[postId]/media/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { prepareEdit, createEditBoard } from '@/lib/posts/edit-input'
import { updatePost } from '@/lib/posts/update-post'
import { attachMedia } from '@/lib/posts/attach-media'
import { withIdempotency } from '@/lib/api-v1/idempotency'
import { DailyCapRefusal } from '@/lib/posts/daily-cap'
import { PostingGuardRefusal } from '@/lib/posts/posting-guards'
import { reportServerError } from '@/lib/server-error-reporting'
import { accountIssues } from '@/lib/posts/account-guard'
import { editPublishedPost } from '@/lib/posts/edit-published-post'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/edit-input', () => ({ prepareEdit: jest.fn(), createEditBoard: jest.fn() }))
jest.mock('@/lib/posts/update-post', () => ({
  ...jest.requireActual('@/lib/posts/update-post'),
  updatePost: jest.fn(),
}))
jest.mock('@/lib/posts/attach-media', () => ({ attachMedia: jest.fn() }))
jest.mock('@/lib/posts/edit-published-post', () => ({
  editPublishedPost: jest.fn(async () => ({ ok: true, postId: 'p1', platform: 'linkedin', editedAt: '2026-11-07T10:00:00.000Z' })),
}))
jest.mock('@/lib/posts/account-guard', () => ({
  accountIssues: jest.fn(async () => []),
  resumeCheckoutUrl: (w: string) => `https://antwork.io/workspace/${w}/connections`,
}))
jest.mock('@/lib/api-v1/post-result', () => ({
  postDetail: jest.fn(async (id: string, data: Record<string, unknown>) => ({ object: 'post', id, status: data.status, readiness: null })),
}))
// `withIdempotency` itself is `api-v1-idempotency.test.ts`'s; here, that the
// write runs inside it, with the body as the key's request.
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
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({ get: async () => ({ id, exists: !!docs[id], data: () => docs[id] }) }),
    }),
  }),
}))

const auth = authenticateApiV1 as jest.Mock
const prepare = prepareEdit as jest.Mock
const board = createEditBoard as jest.Mock
const update = updatePost as jest.Mock
const attach = attachMedia as jest.Mock

const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-09-24T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const principal = (scopes: string[]) => ({ keyId: 'k1', ownerId: 'user-1', scopes, environment: 'live' })

const IN_TWO_DAYS = new Date(Date.now() + 2 * 86400000)
const ts = (d: Date) => ({ toDate: () => d })

const post = (over: Record<string, unknown> = {}) => ({
  ownerId: 'user-1', workspaceId: 'ws-1', accountId: 'acc-x', platform: 'x',
  status: 'draft', content: { text: 'hi', mediaUrls: [] }, scheduledFor: ts(IN_TWO_DAYS),
  ...over,
})

const PREPARED = { ok: true, content: { set: { text: 'new' } }, text: 'new', targetAccountId: 'acc-x', targetPlatform: 'x' }

function request(body: unknown, headers: Record<string, string> = {}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { json: async () => body, headers: new Headers(headers) } as any
}
const patch = (body: unknown, id = 'p1', headers?: Record<string, string>) =>
  PATCH(request(body, headers), { params: Promise.resolve({ postId: id }) })
const put = (body: unknown, id = 'p1') => PUT(request(body), { params: Promise.resolve({ postId: id }) })

beforeEach(() => {
  jest.clearAllMocks()
  docs = { p1: post() }
  auth.mockResolvedValue({ ok: true, principal: principal(['write', 'media']), rateLimit: RATE })
  prepare.mockResolvedValue(PREPARED)
  board.mockImplementation(async (_ctx: unknown, edit: unknown) => ({ ok: true, edit }))
  update.mockResolvedValue({ ok: true, postId: 'p1', committed: false })
  attach.mockResolvedValue({ ok: true, attached: ['p1'], notAttached: [], publishBlockers: {} })
})

describe('PATCH /api/v1/posts/{id}', () => {
  it('answers what the key cannot do with the authenticator, and asks for `write`', async () => {
    auth.mockResolvedValueOnce({ ok: false, response: new Response('{}', { status: 401 }) })
    expect((await patch({ text: 'x' })).status).toBe(401)
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'write' })
  })

  it('edits through the shared checks and updatePost, as the API surface, and answers the post', async () => {
    const res = await patch({ text: 'new', hashtags: ['ai'], accountId: 'acc-li', options: { title: 'T' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('10000')
    expect(prepare).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ ownerId: 'user-1' }),
      { text: 'new', hashtags: ['ai'], accountId: 'acc-li', options: { title: 'T' } },
      'api',
      expect.any(Function),
    )
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ postId: 'p1', actorId: 'user-1', workspaceId: 'ws-1', surface: 'api', dispatchGuards: true, content: { set: { text: 'new' } } }),
    )
    expect(await res.json()).toMatchObject({ object: 'post', id: 'p1' })
  })

  it.each([
    ['not an object', [1], 'invalid_body', undefined],
    ['an unknown field', { txt: 'x' }, 'invalid_body', 'txt'],
    ['nothing to change', {}, 'invalid_body', undefined],
    ['text not a string', { text: 3 }, 'invalid_text', 'text'],
    ['hashtags not strings', { hashtags: [1] }, 'invalid_hashtags', 'hashtags'],
    ['an empty accountId', { accountId: '' }, 'invalid_body', 'accountId'],
    ['options not an object', { options: 'x' }, 'invalid_option', 'options'],
    ['a blank newBoardName', { newBoardName: ' ' }, 'invalid_option', 'newBoardName'],
    ['a status other than draft', { status: 'scheduled' }, 'invalid_status', 'status'],
    ['a scheduledFor that is not a date', { scheduledFor: 'soon' }, 'invalid_scheduled_for', 'scheduledFor'],
    ['a blank goal', { goal: ' ' }, 'invalid_body', 'goal'],
    ['a goal that is not a string', { goal: 3 }, 'invalid_body', 'goal'],
  ])('refuses %s before reading the post', async (_label, body, code, param) => {
    const res = await patch(body)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toEqual(expect.objectContaining({ code, ...(param ? { param } : {}) }))
    expect(prepare).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('sets the goal through updatePost, as MCP update_post(goal=…) does', async () => {
    const res = await patch({ goal: ' Promote ' })
    expect(res.status).toBe(200)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p1', goal: 'Promote', surface: 'api' }))
  })

  it("is 404 for another owner's post, a deleted one, or none", async () => {
    docs = { mine: post({ ownerId: 'someone-else', workspaceId: 'ws-2' }), gone: post({ deletedAt: ts(new Date()) }) }
    for (const id of ['mine', 'gone', 'nope']) {
      const res = await patch({ text: 'x' }, id)
      expect(res.status).toBe(404)
      expect((await res.json()).error.code).toBe('post_not_found')
    }
    expect(update).not.toHaveBeenCalled()
  })

  it('is 409 once published on any platform, and for a status it cannot edit', async () => {
    docs.p1 = post({ status: 'failed', platformStatus: { x: { status: 'success' } } })
    expect((await (await patch({ text: 'x' })).json()).error.code).toBe('edit_not_supported_on_platform')
    expect((await (await patch({ text: 'x', goal: 'Promote' })).json()).error.code).toBe('post_already_published')
    docs.p1 = post({ status: 'publishing' })
    const res = await patch({ text: 'x' })
    expect(res.status).toBe(409)
    expect((await res.json()).error.code).toBe('post_not_editable')
  })

  it('changes a published post\'s text live with `publish`, through editPublishedPost', async () => {
    docs.p1 = post({ status: 'published', accountId: 'acc-li', platform: 'linkedin', platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:1' } } })

    const scoped = await patch({ text: 'fixed' })
    expect(scoped.status).toBe(403)
    expect((await scoped.json()).error.code).toBe('insufficient_scope')

    auth.mockResolvedValue({ ok: true, principal: principal(['write', 'publish']), rateLimit: RATE })
    const res = await patch({ text: 'fixed' })
    expect(res.status).toBe(200)
    // The post itself: it was spread un-awaited once, and the answer read `{}`.
    expect(await res.json()).toMatchObject({ object: 'post', id: 'p1', status: 'published' })
    expect(editPublishedPost).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p1', text: 'fixed', surface: 'api', actorId: 'user-1' }))
    expect(update).not.toHaveBeenCalled()

    ;(editPublishedPost as jest.Mock).mockResolvedValueOnce({ ok: false, refusal: { kind: 'platform_error', platform: 'linkedin', message: 'denied' } })
    const refused = await patch({ text: 'fixed' })
    expect(refused.status).toBe(502)
    expect((await refused.json()).error.code).toBe('platform_error')
  })

  it('needs `publish` to move a scheduled post, not to edit it or to unschedule it', async () => {
    docs.p1 = post({ status: 'scheduled', scheduledFor: ts(IN_TWO_DAYS) })
    const later = new Date(IN_TWO_DAYS.getTime() + 3600000).toISOString()

    const res = await patch({ scheduledFor: later })
    expect(res.status).toBe(403)
    expect((await res.json()).error.code).toBe('insufficient_scope')
    expect(update).not.toHaveBeenCalled()

    expect((await patch({ text: 'x' })).status).toBe(200)
    expect((await patch({ status: 'draft', scheduledFor: later })).status).toBe(200)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'draft' }))

    // The same time again is no move at all, and no `scheduledFor` is passed on.
    expect((await patch({ scheduledFor: IN_TWO_DAYS.toISOString() })).status).toBe(200)
    expect(update.mock.calls.at(-1)?.[0]).not.toHaveProperty('scheduledFor')

    auth.mockResolvedValue({ ok: true, principal: principal(['write', 'publish']), rateLimit: RATE })
    expect((await patch({ scheduledFor: later })).status).toBe(200)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ scheduledFor: new Date(later) }))
  })

  it("checks the account before moving a scheduled post, and writes nothing when it can't post", async () => {
    auth.mockResolvedValue({ ok: true, principal: principal(['write', 'publish']), rateLimit: RATE })
    docs.p1 = post({ status: 'scheduled', scheduledFor: ts(IN_TWO_DAYS) })
    const later = new Date(IN_TWO_DAYS.getTime() + 3600000).toISOString()
    ;(accountIssues as jest.Mock).mockResolvedValueOnce([{ issue: 'needs_reconnect', accountName: 'Acme', message: 'm' }])
    const calls = update.mock.calls.length
    const res = await patch({ scheduledFor: later })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatchObject({ code: 'token_invalid', connectionsUrl: expect.stringContaining('/connections') })
    expect(update.mock.calls.length).toBe(calls)

    // A text edit is not a send: no account check.
    ;(accountIssues as jest.Mock).mockClear()
    expect((await patch({ text: 'x' })).status).toBe(200)
    expect(accountIssues).not.toHaveBeenCalled()
  })

  it.each([
    ['account', { error: 'account_unresolved', message: 'gone' }, 'account_unresolved', 'accountId'],
    ['settings', { error: 'invalid_option', message: 'no', problems: [{ field: 'colour' }] }, 'invalid_option', 'options.colour'],
    ['settings', { error: 'invalid_option', message: 'no', problems: [{ field: 'newBoardName' }] }, 'invalid_option', 'newBoardName'],
    ['settings', { error: 'tiktok_settings_need_the_creator', message: 'owner' }, 'tiktok_settings_need_the_creator', 'options'],
    ['board', { error: 'unknown_pinterest_board', message: 'b9' }, 'unknown_pinterest_board', 'options.boardId'],
    ['two_boards', { error: 'invalid_option', message: 'both' }, 'invalid_option', 'newBoardName'],
  ])('answers a %s refusal from the shared checks with its code, writing nothing', async (kind, refusal, code, param) => {
    prepare.mockResolvedValueOnce({ ok: false, kind, refusal })
    const res = await patch({ text: 'x', newBoardName: 'B' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toEqual(expect.objectContaining({ code, param }))
    expect(update).not.toHaveBeenCalled()
  })

  it('options: null removes every stored setting on the account', async () => {
    docs.p1 = post({ platformMetadata: { 'acc-x': { privacyStatus: 'public', title: 'T' } } })
    await patch({ options: null })
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ platformMetadata: { merge: { 'acc-x': { privacyStatus: null, title: null } } } }),
    )
  })

  it('passes newBoardName to the checks with the options, and answers the board it created', async () => {
    board.mockImplementationOnce(async (_ctx: unknown, edit: Record<string, unknown>) => ({ ok: true, edit, board: { id: 'b_new', name: 'Launch' } }))
    const res = await patch({ newBoardName: 'Launch', options: { pinTitle: 'P' } })
    expect(prepare.mock.calls[0][2].options).toEqual({ pinTitle: 'P', newBoardName: 'Launch' })
    expect(await res.json()).toMatchObject({ pinterestBoardCreated: { id: 'b_new', name: 'Launch' } })
  })

  it('a board Pinterest refuses is a 400 with nothing written', async () => {
    board.mockResolvedValueOnce({ ok: false, kind: 'board_create', refusal: { error: 'pinterest_board_create_failed', message: 'taken', reconnect: true } })
    const res = await patch({ newBoardName: 'Recipes' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: { type: 'invalid_request_error', code: 'pinterest_board_create_failed', message: 'taken', param: 'newBoardName' },
      reconnect: true,
    })
    expect(update).not.toHaveBeenCalled()
  })

  it('a platform rule refuses with its public code and writes nothing', async () => {
    update.mockResolvedValueOnce({ ok: false, refusal: { kind: 'dispatch', refusal: { error: 'over_character_limit', message: 'too long' } } })
    const res = await patch({ text: 'x' })
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.error.code).toBe('text_too_long')
    expect(json).not.toHaveProperty('post')
  })

  it('a refused new time keeps the edit: 409 with the post as it stands', async () => {
    const cap = new DailyCapRefusal({ platform: 'x', cap: 3, tier: 'free', paidCap: 10, nextFreeAt: IN_TWO_DAYS })
    update.mockResolvedValueOnce({ ok: false, refusal: { kind: 'daily_cap', error: cap } })
    const res = await patch({ text: 'x' })
    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.error.code).toBe('daily_cap_reached')
    expect(json.error.message).toMatch(/The edit is saved/)
    expect(json.post).toMatchObject({ object: 'post', id: 'p1' })
  })

  it('a text edit of a scheduled post refused as a repeat says nothing changed', async () => {
    docs = { p1: post({ status: 'scheduled' }) }
    const repeat = new PostingGuardRefusal({ code: 'duplicate_post', platform: 'x', duplicateOf: 'p0' })
    update.mockResolvedValueOnce({ ok: false, refusal: { kind: 'posting_guard', error: repeat, saved: false } })
    const res = await patch({ text: 'x' })
    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.error.code).toBe('duplicate_post')
    expect(json.error.message).toMatch(/Nothing was changed; the post stays scheduled/)
    expect(json.error.message).not.toMatch(/The edit is saved/)
  })

  it.each([
    [{ kind: 'schedule_in_past', at: new Date() }, 400, 'scheduled_for_in_past'],
    [{ kind: 'schedule_too_far' }, 400, 'scheduled_for_too_far'],
    [{ kind: 'pinterest_board', message: 'pick a board' }, 400, 'pinterest_board_required'],
    [{ kind: 'not_bound' }, 400, 'account_unresolved'],
  ])('answers %o as %i %s', async (refusal, status, code) => {
    update.mockResolvedValueOnce({ ok: false, refusal })
    const res = await patch({ text: 'x' })
    expect(res.status).toBe(status)
    expect((await res.json()).error.code).toBe(code)
  })

  it('a Cloud Tasks failure is reported and answered 500 schedule_failed, with the post', async () => {
    update.mockResolvedValueOnce({ ok: false, refusal: { kind: 'schedule_failed', error: new Error('PERMISSION_DENIED') } })
    const res = await patch({ text: 'x' })
    expect(res.status).toBe(500)
    expect((await res.json()).error.code).toBe('schedule_failed')
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'api.v1.posts.update_schedule', { distinctId: 'user-1' })
  })

  it('runs the board and the write under the Idempotency-Key, after every check', async () => {
    ;(withIdempotency as jest.Mock).mockImplementationOnce(async () => Response.json({ object: 'post', id: 'p1' }, { status: 200 }))
    const res = await patch({ newBoardName: 'Launch' })
    expect(res.status).toBe(200)
    expect(withIdempotency).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      { postId: 'p1', action: 'update', newBoardName: 'Launch' },
      expect.any(Object),
      expect.any(Function),
    )
    // A replay: the stored answer, and neither the board nor the edit again.
    expect(prepare).toHaveBeenCalled()
    expect(board).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()

    // A refused argument never opens the key.
    ;(withIdempotency as jest.Mock).mockClear()
    prepare.mockResolvedValueOnce({ ok: false, kind: 'account', refusal: { error: 'account_unresolved', message: 'x' } })
    await patch({ accountId: 'acc-off' })
    expect(withIdempotency).not.toHaveBeenCalled()
  })
})

describe('PUT /api/v1/posts/{id}/media', () => {
  const URL_A = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fa.jpg?alt=media'

  it('asks for the `media` scope', async () => {
    await put({ media: [] })
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'media' })
  })

  it("sets the post's exact list through attachMedia in replace mode", async () => {
    const res = await put({ media: [URL_A] })
    expect(res.status).toBe(200)
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9999')
    expect(attach).toHaveBeenCalledWith({ postIds: ['p1'], urls: [URL_A], mode: 'replace', actorId: 'user-1', workspaceId: 'ws-1' })
    expect(await res.json()).toMatchObject({ object: 'post', id: 'p1' })
  })

  it('takes library media ids, resolved to their URLs in order', async () => {
    docs.m1 = { workspaceId: 'ws-1', url: URL_A }
    const res = await put({ media: ['m1', URL_A] })
    expect(res.status).toBe(200)
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ urls: [URL_A, URL_A] }))

    docs.m2 = { workspaceId: 'ws-other', url: URL_A }
    const bad = await put({ media: ['m2'] })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toMatchObject({ code: 'media_not_found', param: 'media' })
  })

  it('relays the Instagram originality warning', async () => {
    attach.mockResolvedValueOnce({ ok: true, attached: ['p1'], notAttached: [], publishBlockers: {}, originalityWarning: { message: 'reposted', reusedIn: [] } })
    expect(await (await put({ media: [URL_A] })).json()).toMatchObject({ originalityWarning: { message: 'reposted' } })
  })

  it.each([
    ['no body', null, 'invalid_body'],
    ['media missing', {}, 'invalid_media'],
    ['media not strings', { media: [1] }, 'invalid_media'],
    ['too many files', { media: Array.from({ length: 21 }, (_, i) => `${URL_A}&i=${i}`) }, 'invalid_media'],
  ])('refuses %s', async (_label, body, code) => {
    const res = await put(body)
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe(code)
    expect(attach).not.toHaveBeenCalled()
  })

  it("is 404 for another owner's post and 409 once published", async () => {
    docs = { p1: post({ ownerId: 'someone-else', workspaceId: 'ws-2' }), live: post({ status: 'published' }) }
    expect((await put({ media: [] })).status).toBe(404)
    const res = await put({ media: [] }, 'live')
    expect(res.status).toBe(409)
    expect((await res.json()).error.code).toBe('post_already_published')
  })

  it('refuses a file outside the library', async () => {
    attach.mockResolvedValueOnce({ ok: false, refusal: { error: 'media_not_in_library', message: 'm', notInLibrary: ['https://x.example/a.jpg'] } })
    const res = await put({ media: ['https://x.example/a.jpg'] })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'media_not_in_library', param: 'media' })
  })

  it('maps a target attachMedia did not write', async () => {
    attach.mockResolvedValueOnce({ ok: true, attached: [], notAttached: [{ postId: 'p1', reason: 'post_already_published', message: 'live' }], publishBlockers: {} })
    expect((await put({ media: [] })).status).toBe(409)
    attach.mockResolvedValueOnce({ ok: true, attached: [], notAttached: [{ postId: 'p1', reason: 'attach_failed', message: 'x' }], publishBlockers: {} })
    expect((await put({ media: [] })).status).toBe(500)
  })
})
