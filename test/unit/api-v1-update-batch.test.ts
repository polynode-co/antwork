/**
 * `PATCH /api/v1/posts` `{updates}` (#3096): several posts each changed its
 * own way, MCP `update_post(updates=…)`.
 *
 * Every entry is `PATCH /api/v1/posts/{id}` for that post, through the same
 * `planPatch`; `api-v1-update.test.ts` covers what one edit decides, and
 * `batch-run.test.ts` the order. Here, what the batch adds: each entry
 * answered alone with the one-post call's own error, the bound, the answer
 * when no post changed, the scope checked per entry, moves told the posts
 * that move after them and refused by the layout, and one authentication for
 * the whole call.
 */

import { PATCH as updateBatch } from '@/app/api/v1/posts/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { withIdempotency } from '@/lib/api-v1/idempotency'
import { prepareEdit, createEditBoard } from '@/lib/posts/edit-input'
import { updatePost } from '@/lib/posts/update-post'
import { editPublishedPost } from '@/lib/posts/edit-published-post'
import { judgeBatchLayout } from '@/lib/posts/batch-layout'
import { DailyCapRefusal } from '@/lib/posts/daily-cap'
import { reportServerError } from '@/lib/server-error-reporting'
import { MAX_BATCH_CHANGE } from '@/lib/api-v1/batch-limits'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/edit-input', () => ({ prepareEdit: jest.fn(), createEditBoard: jest.fn() }))
jest.mock('@/lib/posts/update-post', () => ({
  ...jest.requireActual('@/lib/posts/update-post'),
  updatePost: jest.fn(),
}))
jest.mock('@/lib/posts/edit-published-post', () => ({
  editPublishedPost: jest.fn(async () => ({ ok: true, postId: 'live', platform: 'linkedin', editedAt: '2026-11-07T10:00:00.000Z' })),
}))
jest.mock('@/lib/posts/account-guard', () => ({
  accountIssues: jest.fn(async () => []),
  resumeCheckoutUrl: (w: string) => `https://antwork.io/workspace/${w}/connections`,
}))
jest.mock('@/lib/posts/batch-layout', () => ({ judgeBatchLayout: jest.fn(async () => []) }))
jest.mock('@/lib/posts/list-posts', () => ({ listPosts: jest.fn() }))
jest.mock('@/lib/posts/create-posts', () => ({
  ...jest.requireActual('@/lib/posts/create-posts'),
  createPosts: jest.fn(),
  resolveTargets: jest.fn(),
}))
jest.mock('@/lib/api-v1/post-result', () => ({
  postDetail: jest.fn(async (id: string, data: Record<string, unknown>) => ({ object: 'post', id, status: data.status, readiness: null })),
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
const prepare = prepareEdit as jest.Mock
const board = createEditBoard as jest.Mock
const update = updatePost as jest.Mock
const judge = judgeBatchLayout as jest.Mock
const report = reportServerError as jest.Mock

const RATE = {
  allowed: true, limit: 120, remaining: 119,
  resetAt: new Date('2026-11-20T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const principal = (scopes: string[]) => ({ keyId: 'k1', ownerId: 'user-1', scopes, environment: 'live' })
const DAY = 86400000
const soon = (days: number, minutes = 0) => new Date(Math.floor(Date.now() / 60000) * 60000 + days * DAY + minutes * 60000)
const ts = (d: Date) => ({ toDate: () => d })
const post = (over: Record<string, unknown> = {}) => ({
  ownerId: 'user-1', workspaceId: 'ws-1', accountId: 'acc-x', platform: 'x', status: 'draft', content: { text: 'hi', mediaUrls: [] },
  ...over,
})
const scheduledAt = (d: Date) => post({ status: 'scheduled', scheduledFor: ts(d) })
const PREPARED = { ok: true, content: { set: { text: 'new' } }, text: 'new', targetAccountId: 'acc-x', targetPlatform: 'x' }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (body?: unknown) => ({ json: async () => body ?? {}, headers: new Headers() }) as any
type Row = { object: string; id: string; error?: { code: string; param?: string }; post?: unknown; dependsOn?: string[] }

beforeEach(() => {
  jest.clearAllMocks()
  docs = { p1: post(), p2: post(), other: post({ workspaceId: 'ws-9' }) }
  auth.mockResolvedValue({ ok: true, principal: principal(['write', 'publish']), rateLimit: RATE })
  prepare.mockResolvedValue(PREPARED)
  board.mockImplementation(async (_ctx: unknown, edit: unknown) => ({ ok: true, edit }))
  update.mockResolvedValue({ ok: true, committed: false })
  judge.mockResolvedValue([])
})

describe('PATCH /api/v1/posts', () => {
  it('asks for `write` once, makes each entry\'s own change and answers every post alone', async () => {
    const res = await updateBatch(
      req({
        updates: [
          { postId: 'p1', text: 'one' },
          { postId: 'missing', text: 'two' },
          { postId: 'p2', goal: 'Educate' },
          { postId: 'other', text: 'four' },
        ],
      }),
    )
    expect(auth).toHaveBeenCalledTimes(1)
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'write' })
    expect(res.status).toBe(200)
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('119')
    const body = await res.json()
    expect(body).toMatchObject({ object: 'post_update_batch', updatedCount: 2, failedCount: 2 })
    expect((body.posts as Row[]).map((r) => [r.object, r.id, r.error?.code])).toEqual([
      ['post', 'p1', undefined],
      ['post_error', 'missing', 'post_not_found'],
      ['post', 'p2', undefined],
      // Another owner's post reads as missing, as on the one-post route.
      ['post_error', 'other', 'post_not_found'],
    ])
    expect(update.mock.calls.map((c) => [c[0].postId, c[0].goal])).toEqual([['p1', undefined], ['p2', 'Educate']])
    expect(update.mock.calls[0][0]).toMatchObject({ actorId: 'user-1', surface: 'api', dispatchGuards: true })
  })

  it('refuses one entry\'s bad field on its own row, with the one-post call\'s error', async () => {
    const res = await updateBatch(
      req({ updates: [{ postId: 'p1', text: 7 }, { postId: 'p2', colour: 'red' }, { postId: 'p3' }] }),
    )
    const rows = (await res.json()).posts as Row[]
    expect(rows[0].error).toMatchObject({ code: 'invalid_text', param: 'text' })
    expect(rows[1].error).toMatchObject({ code: 'invalid_body', param: 'colour' })
    // An entry with nothing to change.
    expect(rows[2].error).toMatchObject({ code: 'invalid_body' })
  })

  it('answers the first error with its status, and still the rows, when no post changed', async () => {
    const res = await updateBatch(req({ updates: [{ postId: 'missing', text: 'a' }, { postId: 'p1', text: 3 }] }))
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error.code).toBe('post_not_found')
    expect(body).toMatchObject({ updatedCount: 0, failedCount: 2 })
    expect(body.posts).toHaveLength(2)
  })

  it('carries the post on the row when the edit was saved and only its new time refused', async () => {
    docs.p1 = scheduledAt(soon(2))
    update.mockResolvedValueOnce({
      ok: false,
      refusal: {
        kind: 'daily_cap',
        error: new DailyCapRefusal({ platform: 'x', cap: 5, tier: 'free', paidCap: 15, nextFreeAt: soon(3) }),
      },
    })
    const res = await updateBatch(req({ updates: [{ postId: 'p1', text: 'new', scheduledFor: soon(4).toISOString() }, { postId: 'p2', text: 'x' }] }))
    expect(res.status).toBe(200)
    const rows = (await res.json()).posts as Row[]
    expect(rows[0]).toMatchObject({ object: 'post_error', id: 'p1', error: { code: 'daily_cap_reached' }, post: { object: 'post', id: 'p1' } })
    expect(rows[1]).toMatchObject({ object: 'post', id: 'p2' })
  })

  it('checks `publish` per entry: a move without it is refused on its row, the plain edits still made', async () => {
    auth.mockResolvedValue({ ok: true, principal: principal(['write']), rateLimit: RATE })
    docs.s1 = scheduledAt(soon(2))
    docs.live = post({ status: 'published', platform: 'linkedin', accountId: 'acc-li', platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:1' } } })
    const res = await updateBatch(
      req({ updates: [{ postId: 's1', scheduledFor: soon(3).toISOString() }, { postId: 'live', text: 'fixed' }, { postId: 'p1', text: 'ok' }] }),
    )
    expect(res.status).toBe(200)
    const rows = (await res.json()).posts as Row[]
    expect(rows.map((r) => r.error?.code)).toEqual(['insufficient_scope', 'insufficient_scope', undefined])
    expect(editPublishedPost).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('changes a published post on its network, as the one-post route does', async () => {
    docs.live = post({ status: 'published', platform: 'linkedin', accountId: 'acc-li', platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:1' } } })
    const rows = (await (await updateBatch(req({ updates: [{ postId: 'live', text: 'fixed' }] }))).json()).posts as Row[]
    expect(editPublishedPost).toHaveBeenCalledWith(expect.objectContaining({ postId: 'live', text: 'fixed', surface: 'api' }))
    expect(rows[0]).toMatchObject({ object: 'post', id: 'live' })
    expect(update).not.toHaveBeenCalled()
  })

  it('runs what leaves the queue first, then the moves latest-first, each told the posts that move after it', async () => {
    docs = { a: scheduledAt(soon(2, 0)), b: scheduledAt(soon(2, 30)), c: scheduledAt(soon(2, 60)), d: scheduledAt(soon(2, 90)) }
    const res = await updateBatch(
      req({
        updates: [
          { postId: 'a', scheduledFor: soon(2, 30).toISOString() },
          { postId: 'b', scheduledFor: soon(2, 60).toISOString() },
          { postId: 'c', text: 'only the text' },
          { postId: 'd', status: 'draft' },
        ],
      }),
    )
    expect(res.status).toBe(200)
    expect(update.mock.calls.map((c) => [c[0].postId, c[0].movingPostIds])).toEqual([
      ['d', ['a', 'b']],
      ['b', ['a']],
      ['a', undefined],
      ['c', undefined],
    ])
    expect(update.mock.calls[0][0]).toMatchObject({ postId: 'd', status: 'draft' })
    // Rows come back in the order given.
    expect(((await res.json()).posts as Row[]).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('does not make a move the batch\'s final layout refuses', async () => {
    docs = { a: scheduledAt(soon(2, 0)), b: scheduledAt(soon(2, 30)) }
    judge.mockResolvedValueOnce([{ postId: 'a', verdict: { ok: false, dependsOn: ['x9'] } }])
    const res = await updateBatch(
      req({ updates: [{ postId: 'a', scheduledFor: soon(2, 30).toISOString() }, { postId: 'b', scheduledFor: soon(2, 60).toISOString() }] }),
    )
    expect(res.status).toBe(200)
    const rows = (await res.json()).posts as Row[]
    expect(rows[0]).toMatchObject({ object: 'post_error', id: 'a', error: { code: 'batch_conflict' }, dependsOn: ['x9'] })
    expect(rows[1]).toMatchObject({ object: 'post', id: 'b' })
    expect(update.mock.calls.map((c) => c[0].postId)).toEqual(['b'])
  })

  it('reports one entry that throws and still changes the next', async () => {
    update.mockRejectedValueOnce(new Error('firestore down'))
    const res = await updateBatch(req({ updates: [{ postId: 'p1', text: 'a' }, { postId: 'p2', text: 'b' }] }))
    expect(res.status).toBe(200)
    const rows = (await res.json()).posts as Row[]
    expect(report).toHaveBeenCalledWith(expect.any(Error), 'api.v1.posts.update_batch', { distinctId: 'user-1' })
    expect(rows.map((r) => r.error?.code)).toEqual(['internal_error', undefined])
  })

  it(`takes at most ${MAX_BATCH_CHANGE} entries`, async () => {
    const updates = Array.from({ length: MAX_BATCH_CHANGE + 1 }, (_, i) => ({ postId: `p${i}`, text: 'x' }))
    const res = await updateBatch(req({ updates }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'too_many_posts', param: 'updates' })
    expect(update).not.toHaveBeenCalled()
  })

  it.each([
    [{}, 'updates'],
    [{ updates: [] }, 'updates'],
    [{ updates: [{ postId: 'p1', text: 'a' }], postIds: ['p1'] }, 'postIds'],
    [{ updates: ['p1'] }, 'updates[0]'],
    [{ updates: [{ text: 'a' }] }, 'updates[0].postId'],
    // Which entry wins would depend on the order the batch runs in.
    [{ updates: [{ postId: 'p1', text: 'a' }, { postId: 'p1', goal: 'Promote' }] }, 'updates[1].postId'],
  ])('refuses the body %j as invalid_body at %s, before anything is changed', async (body, param) => {
    const res = await updateBatch(req(body))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'invalid_body', param })
    expect(update).not.toHaveBeenCalled()
  })

  it('runs the whole call under the Idempotency-Key, keyed on the body', async () => {
    const body = { updates: [{ postId: 'p1', text: 'a' }] }
    await updateBatch(req(body))
    expect(idem.mock.calls[0][2]).toEqual({ action: 'update_batch', ...body })
  })
})
