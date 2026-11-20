/**
 * `POST /api/v1/posts/schedule` (#3096): several stored posts scheduled in one
 * request, MCP `schedule_post(schedules=…)`.
 *
 * The one-post engine (`scheduleStoredPost`) and the layout read
 * (`judgeBatchLayout`) are mocked; `batch-run.test.ts` covers the order. Here,
 * what the route decides: its two body forms, the bound, every entry answered
 * alone as a `post_result` with its time, `next_slot` per post, a move told
 * the posts that move after it, a layout refusal in the API's words, the
 * TikTok answer spread, and one authentication for the whole call.
 */

import { POST as scheduleBatch } from '@/app/api/v1/posts/schedule/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { withIdempotency } from '@/lib/api-v1/idempotency'
import { scheduleStoredPost } from '@/lib/posts/publish-post'
import { resolveNextSlot } from '@/lib/posts/next-slot'
import { judgeBatchLayout } from '@/lib/posts/batch-layout'
import { PostingGuardRefusal } from '@/lib/posts/posting-guards'
import { MAX_BATCH_SCHEDULE } from '@/lib/api-v1/batch-limits'

// Free's window: the owner's plan schedules up to 30 days ahead.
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
jest.mock('@/lib/posts/list-posts', () => ({ listPosts: jest.fn() }))
jest.mock('@/lib/posts/next-slot', () => ({
  ...jest.requireActual('@/lib/posts/next-slot'),
  resolveNextSlot: jest.fn(),
}))
jest.mock('@/lib/posts/batch-layout', () => ({ judgeBatchLayout: jest.fn(async () => []) }))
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
const scheduleOne = scheduleStoredPost as jest.Mock
const nextSlot = resolveNextSlot as jest.Mock
const judge = judgeBatchLayout as jest.Mock

const RATE = {
  allowed: true, limit: 120, remaining: 119,
  resetAt: new Date('2026-11-20T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const DAY = 86400000
const soon = (days: number, minutes = 0) => new Date(Math.floor(Date.now() / 60000) * 60000 + days * DAY + minutes * 60000).toISOString()
const post = (over: Record<string, unknown> = {}) => ({
  ownerId: 'user-1', workspaceId: 'ws-1', accountId: 'acc-x', platform: 'x', status: 'draft', content: { text: 'hi' },
  ...over,
})
const scheduledAt = (iso: string) => post({ status: 'scheduled', scheduledFor: { toDate: () => new Date(iso) } })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (body?: unknown) => ({ json: async () => body ?? {}, headers: new Headers() }) as any
type Row = { id: string; status: string; reason: string | null; scheduledFor?: string; dependsOn?: string[]; slot?: unknown }
const rowsOf = async (res: Response) => (await res.json()).posts as Row[]

beforeEach(() => {
  jest.clearAllMocks()
  docs = { p1: post(), p2: post(), p3: post({ status: 'published' }), other: post({ workspaceId: 'ws-9' }) }
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['publish'], environment: 'live' }, rateLimit: RATE })
  scheduleOne.mockImplementation(async (input: { at: Date }) => ({ ok: true, platform: 'x', at: input.at, cloudTaskName: 't' }))
  judge.mockResolvedValue([])
})

describe('POST /api/v1/posts/schedule', () => {
  it('asks for `publish` once and schedules each entry at its own time, answered alone', async () => {
    scheduleOne
      .mockImplementationOnce(async (input: { at: Date }) => ({ ok: true, platform: 'x', at: input.at, cloudTaskName: 't' }))
      .mockResolvedValueOnce({ ok: false, refusal: { kind: 'published' } })
    const res = await scheduleBatch(
      req({
        schedules: [
          { postId: 'p1', scheduledFor: soon(2) },
          { postId: 'p3', scheduledFor: soon(3) },
          { postId: 'missing', scheduledFor: soon(4) },
          { postId: 'other', scheduledFor: soon(4) },
        ],
      }),
    )
    expect(auth).toHaveBeenCalledTimes(1)
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'publish' })
    expect(res.status).toBe(202)
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('119')
    const rows = await rowsOf(res)
    expect(rows.map((r) => [r.id, r.status, r.reason])).toEqual([
      ['p1', 'accepted', null],
      ['p3', 'rejected', 'post_already_published'],
      ['missing', 'rejected', 'post_not_found'],
      ['other', 'rejected', 'post_not_found'],
    ])
    // The accepted row says when; a refused one carries no time.
    expect(rows[0].scheduledFor).toBe(soon(2))
    expect(rows[1].scheduledFor).toBeUndefined()
    expect(scheduleOne.mock.calls[0][0]).toMatchObject({ postId: 'p1', surface: 'api_schedule', actorId: 'user-1' })
    expect(scheduleOne.mock.calls[0][0].at.toISOString()).toBe(soon(2))
  })

  it('takes `postIds` with one time for all of them', async () => {
    const res = await scheduleBatch(req({ postIds: ['p1', 'p2', 'p1'], scheduledFor: soon(2) }))
    expect(res.status).toBe(202)
    const rows = await rowsOf(res)
    expect(rows.map((r) => [r.id, r.scheduledFor])).toEqual([['p1', soon(2)], ['p2', soon(2)]])
  })

  it('gives an entry without a time the body\'s `scheduledFor`', async () => {
    const rows = await rowsOf(await scheduleBatch(req({ scheduledFor: soon(5), schedules: [{ postId: 'p1' }, { postId: 'p2', scheduledFor: soon(6) }] })))
    expect(rows.map((r) => r.scheduledFor)).toEqual([soon(5), soon(6)])
  })

  it('refuses one entry\'s bad time on its own row and still schedules the rest', async () => {
    const res = await scheduleBatch(
      req({
        schedules: [
          { postId: 'p1', scheduledFor: 'tomorrow' },
          { postId: 'p2', scheduledFor: soon(2) },
        ],
      }),
    )
    expect(res.status).toBe(202)
    const rows = await rowsOf(res)
    expect(rows[0]).toMatchObject({ id: 'p1', status: 'rejected', reason: 'invalid_scheduled_for' })
    expect(rows[1]).toMatchObject({ id: 'p2', status: 'accepted' })
    expect(scheduleOne).toHaveBeenCalledTimes(1)
  })

  it('names the past and the plan\'s window as each row\'s own reason', async () => {
    docs.p4 = post()
    const rows = await rowsOf(
      await scheduleBatch(req({ schedules: [{ postId: 'p1', scheduledFor: soon(-1) }, { postId: 'p4', scheduledFor: soon(60) }, { postId: 'p2', scheduledFor: soon(2) }] })),
    )
    expect(rows.map((r) => r.reason)).toEqual(['scheduled_for_in_past', 'scheduled_for_too_far', null])
  })

  it('finds each post its own next slot, one after another', async () => {
    nextSlot
      .mockResolvedValueOnce({ ok: true, at: new Date(soon(1)), slot: { day: 1, time: '09:00' } })
      .mockResolvedValueOnce({ ok: false, code: 'no_free_slot', message: 'No free slot in the next 30 days.' })
    const res = await scheduleBatch(req({ postIds: ['p1', 'p2'], scheduledFor: 'next_slot' }))
    expect(res.status).toBe(202)
    const rows = await rowsOf(res)
    expect(rows[0]).toMatchObject({ status: 'accepted', scheduledFor: soon(1), slot: { day: 1, time: '09:00' } })
    expect(rows[1]).toMatchObject({ status: 'rejected', reason: 'no_free_slot' })
    // The second lookup runs after the first post took its slot.
    expect(nextSlot.mock.invocationCallOrder[1]).toBeGreaterThan(scheduleOne.mock.invocationCallOrder[0])
    expect(nextSlot.mock.calls[0][0]).toMatchObject({ postId: 'p1', fallback: true })
  })

  it('moves a run of scheduled posts latest-first, each told the posts that move after it', async () => {
    docs = { a: scheduledAt(soon(2, 0)), b: scheduledAt(soon(2, 30)), c: scheduledAt(soon(2, 60)) }
    const res = await scheduleBatch(
      req({
        schedules: [
          { postId: 'a', scheduledFor: soon(2, 30) },
          { postId: 'b', scheduledFor: soon(2, 60) },
          { postId: 'c', scheduledFor: soon(2, 90) },
        ],
      }),
    )
    expect(res.status).toBe(202)
    expect(scheduleOne.mock.calls.map((c) => [c[0].postId, c[0].movingPostIds])).toEqual([
      ['c', ['a', 'b']],
      ['b', ['a']],
      ['a', undefined],
    ])
    // Rows are answered in the order given, whatever order they ran in.
    expect((await rowsOf(res)).map((r) => r.id)).toEqual(['a', 'b', 'c'])
    // One layout check, before the first move.
    expect(judge).toHaveBeenCalledTimes(1)
  })

  it('answers a layout refusal in the API\'s words: the commit\'s own code, or batch_conflict with dependsOn', async () => {
    docs = { a: scheduledAt(soon(2, 0)), b: scheduledAt(soon(2, 30)), c: scheduledAt(soon(2, 60)) }
    judge.mockResolvedValueOnce([
      { postId: 'a', verdict: { ok: false, dependsOn: ['b'] } },
      {
        postId: 'b',
        verdict: { ok: false, refusal: new PostingGuardRefusal({ code: 'posting_too_close', platform: 'x', nextAvailableAt: new Date(soon(3)) }) },
      },
    ])
    const res = await scheduleBatch(
      req({
        schedules: [
          { postId: 'a', scheduledFor: soon(2, 30) },
          { postId: 'b', scheduledFor: soon(2, 60) },
          { postId: 'c', scheduledFor: soon(2, 90) },
        ],
      }),
    )
    const rows = await rowsOf(res)
    expect(rows[0]).toMatchObject({ id: 'a', status: 'rejected', reason: 'batch_conflict', dependsOn: ['b'] })
    expect(rows[1]).toMatchObject({ id: 'b', status: 'rejected', reason: 'posting_too_close' })
    expect(rows[2]).toMatchObject({ id: 'c', status: 'accepted' })
    // Neither refused move was made.
    expect(scheduleOne.mock.calls.map((c) => c[0].postId)).toEqual(['c'])
  })

  it('answers 400 with the first reason, and still the rows, when no post was scheduled', async () => {
    const res = await scheduleBatch(req({ postIds: ['missing', 'other'], scheduledFor: soon(2) }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatchObject({ code: 'post_not_found', param: 'postIds' })
    expect(body.posts).toHaveLength(2)
  })

  it(`takes at most ${MAX_BATCH_SCHEDULE} posts, in either form`, async () => {
    const many = Array.from({ length: MAX_BATCH_SCHEDULE + 1 }, (_, i) => `p${i}`)
    for (const body of [{ postIds: many, scheduledFor: soon(2) }, { schedules: many.map((postId) => ({ postId, scheduledFor: soon(2) })) }]) {
      const res = await scheduleBatch(req(body))
      expect(res.status).toBe(400)
      expect((await res.json()).error.code).toBe('too_many_posts')
    }
    expect(scheduleOne).not.toHaveBeenCalled()
  })

  it.each([
    [{}, 'schedules'],
    [{ postIds: ['p1'] }, 'scheduledFor'],
    [{ postIds: ['p1'], scheduledFor: 'next_slot', schedules: [{ postId: 'p2' }] }, 'schedules'],
    [{ schedules: [{ postId: 'p1' }] }, 'schedules[0].scheduledFor'],
    [{ schedules: [{ scheduledFor: 'next_slot' }] }, 'schedules[0].postId'],
    [{ schedules: [{ postId: 'p1', scheduledFor: 'next_slot', text: 'new' }] }, 'schedules[0].text'],
    [{ schedules: ['p1'] }, 'schedules[0]'],
    // A post goes out once: two entries for it is a mistake in the request.
    [{ schedules: [{ postId: 'p1', scheduledFor: 'next_slot' }, { postId: 'p1', scheduledFor: 'next_slot' }] }, 'schedules[1].postId'],
  ])('refuses the body %j as invalid_body at %s, before anything is scheduled', async (body, param) => {
    const res = await scheduleBatch(req(body))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'invalid_body', param })
    expect(scheduleOne).not.toHaveBeenCalled()
  })

  it('gives a TikTok entry its own settings, and the call\'s answer to the TikTok entries without', async () => {
    docs.t1 = post({ platform: 'tiktok', accountId: 'acc-t' })
    docs.t2 = post({ platform: 'tiktok', accountId: 'acc-t' })
    const own = { privacyLevel: 'PUBLIC_TO_EVERYONE', userConsented: true }
    const shared = { privacyLevel: 'SELF_ONLY', userConsented: true }
    await scheduleBatch(
      req({
        tiktokSettings: shared,
        schedules: [
          { postId: 't1', scheduledFor: soon(2), tiktokSettings: own },
          { postId: 't2', scheduledFor: soon(3) },
          { postId: 'p1', scheduledFor: soon(4) },
        ],
      }),
    )
    expect(scheduleOne.mock.calls.map((c) => [c[0].postId, c[0].tiktokSettings])).toEqual([['t1', own], ['t2', shared], ['p1', undefined]])
  })

  it('refuses one TikTok answer for two TikTok accounts, before anything is scheduled', async () => {
    docs.t1 = post({ platform: 'tiktok', accountId: 'acc-t' })
    docs.t2 = post({ platform: 'tiktok', accountId: 'acc-u' })
    const res = await scheduleBatch(req({ postIds: ['t1', 't2'], scheduledFor: soon(2), tiktokSettings: { privacyLevel: 'SELF_ONLY' } }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'invalid_option', param: 'tiktokSettings' })
    expect(scheduleOne).not.toHaveBeenCalled()
  })

  it('keys the Idempotency-Key on the whole body', async () => {
    const body = { postIds: ['p1'], scheduledFor: soon(2) }
    await scheduleBatch(req(body))
    expect(idem.mock.calls[0][2]).toEqual({ action: 'schedule_batch', ...body })
  })
})
