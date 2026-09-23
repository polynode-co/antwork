/**
 * `POST /api/v1/posts`.
 *
 * The route shares its core with `/api/posts/create` and deliberately answers
 * nothing like it. What is pinned here is the difference: 202 rather than 200,
 * a per-target array rather than a collapsed sentence, and a scope model where
 * drafting and sending are separate permissions.
 */

import { POST } from '@/app/api/v1/posts/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { resolveWorkspace } from '@/lib/api-v1/workspace'
import { createPosts, resolveTargets } from '@/lib/posts/create-posts'
import {
  beginIdempotent,
  completeIdempotent,
  releaseIdempotent,
} from '@/lib/api-v1/idempotency'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/api-v1/idempotency', () => ({
  ...jest.requireActual('@/lib/api-v1/idempotency'),
  beginIdempotent: jest.fn(),
  completeIdempotent: jest.fn(async () => undefined),
  releaseIdempotent: jest.fn(async () => undefined),
}))
jest.mock('@/lib/api-v1/workspace', () => ({ resolveWorkspace: jest.fn() }))
jest.mock('@/lib/posts/create-posts', () => ({
  // The horizon rule is domain logic, not a collaborator — a mocked version
  // would let the route's 30-day refusal drift from the queue's real limit.
  ...jest.requireActual('@/lib/posts/create-posts'),
  createPosts: jest.fn(),
  resolveTargets: jest.fn(),
}))

const auth = authenticateApiV1 as jest.Mock
const workspace = resolveWorkspace as jest.Mock
const create = createPosts as jest.Mock
const resolve = resolveTargets as jest.Mock
const begin = beginIdempotent as jest.Mock
const complete = completeIdempotent as jest.Mock
const release = releaseIdempotent as jest.Mock

const PRINCIPAL = { keyId: 'k1', ownerId: 'user-1', scopes: ['write', 'publish'], environment: 'live' }

const post = (body: unknown, headers: Record<string, string> = {}) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body, headers: new Headers(headers) } as any)

const SOON = () => new Date(Date.now() + 60 * 60 * 1000).toISOString()

const queued = (ref: string, platform: string, postId: string) => ({
  ref, accountId: ref, platform, postId, status: 'queued' as const,
})

beforeEach(() => {
  jest.clearAllMocks()
  auth.mockResolvedValue({
    ok: true,
    principal: PRINCIPAL,
    rateLimit: {
      allowed: true, limit: 10000, remaining: 9999,
      resetAt: new Date('2026-09-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok',
    },
  })
  begin.mockResolvedValue({ kind: 'proceed', docId: 'idem-1' })
  workspace.mockResolvedValue({ ok: true, workspaceId: 'ws-1' })
  resolve.mockResolvedValue(
    new Map([
      ['acc-li', { ref: 'acc-li', accountId: 'acc-li', platform: 'linkedin', label: 'Iker' }],
      ['acc-x', { ref: 'acc-x', accountId: 'acc-x', platform: 'x', label: '@antwork' }],
    ]),
  )
  create.mockResolvedValue({
    posts: [queued('acc-li', 'linkedin', 'post-1')],
    queued: [queued('acc-li', 'linkedin', 'post-1')],
    campaignId: undefined,
    emptiedAt: null,
    diagnostics: {},
  })
})

describe('the happy path', () => {
  it('answers 202, never 200, because nothing publishes inline', async () => {
    const res = await post({ accounts: ['acc-li'], text: 'Shipped the API.' })
    const json = await res.json()

    expect(res.status).toBe(202)
    expect(json.object).toBe('post_batch')
    expect(json.posts).toEqual([
      {
        object: 'post_result',
        id: 'post-1',
        accountId: 'acc-li',
        platform: 'linkedin',
        status: 'queued',
        reason: null,
        message: null,
      },
    ])
  })

  it('marks the write as coming from the API, on its own quota surface', async () => {
    await post({ accounts: ['acc-li'], text: 'hi' })
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ createdVia: 'api', surface: 'api_create', ownerId: 'user-1' }),
    )
  })

  it('hands the resolved targets down so the batch read happens once', async () => {
    await post({ accounts: ['acc-li'], text: 'hi' })
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0].resolved).toBe(await resolve.mock.results[0].value)
  })

  it('publishes now when scheduledFor is omitted', async () => {
    await post({ accounts: ['acc-li'], text: 'hi' })
    expect(create.mock.calls[0][0]).toMatchObject({ publishNow: true, isDraft: false })
  })

  it('schedules when scheduledFor is given', async () => {
    const when = SOON()
    await post({ accounts: ['acc-li'], text: 'hi', scheduledFor: when })
    expect(create.mock.calls[0][0].publishNow).toBe(false)
    expect(create.mock.calls[0][0].scheduledDate.toISOString()).toBe(new Date(when).toISOString())
  })

  it('reports the campaign when more than one account was targeted', async () => {
    create.mockResolvedValue({
      posts: [queued('acc-li', 'linkedin', 'post-1'), queued('acc-x', 'x', 'post-2')],
      queued: [queued('acc-li', 'linkedin', 'post-1'), queued('acc-x', 'x', 'post-2')],
      campaignId: 'camp-1',
      emptiedAt: null,
      diagnostics: {},
    })

    const json = await (await post({ accounts: ['acc-li', 'acc-x'], text: 'hi' })).json()
    expect(json.campaignId).toBe('camp-1')
    expect(json.posts).toHaveLength(2)
  })
})

describe('partial and total failure', () => {
  it('still answers 202 when one target failed and another was queued', async () => {
    const rejected = {
      ref: 'acc-x', accountId: 'acc-x', platform: 'x',
      status: 'rejected' as const, reason: 'text_too_long' as const, error: '@antwork: too long',
    }
    create.mockResolvedValue({
      posts: [queued('acc-li', 'linkedin', 'post-1'), rejected],
      queued: [queued('acc-li', 'linkedin', 'post-1')],
      campaignId: 'camp-1',
      emptiedAt: null,
      diagnostics: {},
    })

    const res = await post({ accounts: ['acc-li', 'acc-x'], text: 'hi' })
    const json = await res.json()

    // A target fails alone. One refusal must not cancel the post beside it.
    expect(res.status).toBe(202)
    expect(json.posts[1]).toMatchObject({ status: 'rejected', reason: 'text_too_long' })
  })

  it('400s when nothing was accepted, and still returns the per-target reasons', async () => {
    const rejected = {
      ref: 'acc-x', accountId: 'acc-x', platform: 'x',
      status: 'rejected' as const, reason: 'token_invalid' as const, error: 'Reconnect this account',
    }
    create.mockResolvedValue({
      posts: [rejected], queued: [], campaignId: undefined, emptiedAt: 'token', diagnostics: {},
    })

    const res = await post({ accounts: ['acc-x'], text: 'hi' })
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error.code).toBe('token_invalid')
    // The array survives the error, because the reason lives on the target.
    expect(json.posts).toHaveLength(1)
  })
})

describe('scopes', () => {
  const withScopes = (scopes: string[]) =>
    auth.mockResolvedValue({
      ok: true,
      principal: { ...PRINCIPAL, scopes },
      rateLimit: {
        allowed: true, limit: 10000, remaining: 9999,
        resetAt: new Date('2026-09-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok',
      },
    })

  it('lets a publish-only key publish', async () => {
    // The bug this replaced: the route asked for `write` first and `publish`
    // on top, so a key granted exactly `publish` could not publish. Nonsense
    // on its face, and it contradicted the documented "a key that can draft
    // cannot send", which reads as "publish is the one that sends".
    withScopes(['publish'])

    const res = await post({ accounts: ['acc-li'], text: 'hi' })

    expect(res.status).toBe(202)
    expect(create).toHaveBeenCalled()
  })

  it('refuses a publish-only key a draft, because drafting is `write`', async () => {
    withScopes(['publish'])

    const res = await post({ accounts: ['acc-li'], text: 'hi', draft: true })
    const json = await res.json()

    expect(res.status).toBe(403)
    expect(json.error.message).toContain('`write` scope')
    expect(create).not.toHaveBeenCalled()
  })

  it('refuses to create a publishing post without the publish scope', async () => {
    auth.mockResolvedValue({ ok: true, principal: { ...PRINCIPAL, scopes: ['write'] } })

    const res = await post({ accounts: ['acc-li'], text: 'hi' })
    const json = await res.json()

    expect(res.status).toBe(403)
    expect(json.error.code).toBe('insufficient_scope')
    expect(create).not.toHaveBeenCalled()
  })

  it('lets a write-only key create a draft', async () => {
    auth.mockResolvedValue({ ok: true, principal: { ...PRINCIPAL, scopes: ['write'] } })
    create.mockResolvedValue({
      posts: [{ ...queued('acc-li', 'linkedin', 'post-1') }],
      queued: [queued('acc-li', 'linkedin', 'post-1')],
      campaignId: undefined, emptiedAt: null, diagnostics: {},
    })

    const res = await post({ accounts: ['acc-li'], text: 'hi', draft: true })

    expect(res.status).toBe(202)
    expect(create.mock.calls[0][0]).toMatchObject({ isDraft: true, status: 'draft', publishNow: false })
  })
})

describe('request validation', () => {
  it('requires a non-empty accounts array and points at the discovery route', async () => {
    const json = await (await post({ text: 'hi' })).json()
    expect(json.error.code).toBe('accounts_required')
    expect(json.error.param).toBe('accounts')
    expect(json.error.message).toContain('GET /api/v1/accounts')
  })

  it('caps the number of targets in one request', async () => {
    const json = await (await post({ accounts: Array.from({ length: 26 }, (_, i) => `a${i}`), text: 'hi' })).json()
    expect(json.error.code).toBe('too_many_accounts')
  })

  it('refuses a past scheduledFor and says how to publish now', async () => {
    const json = await (await post({
      accounts: ['acc-li'], text: 'hi',
      scheduledFor: new Date(Date.now() - 1000).toISOString(),
    })).json()

    expect(json.error.code).toBe('scheduled_for_in_past')
    expect(json.error.message).toContain('Omit it to publish immediately')
  })

  it('refuses past the 30-day horizon and names the latest accepted time', async () => {
    // The complaint this will generate deserves an answer in the error, not a
    // support thread.
    const json = await (await post({
      accounts: ['acc-li'], text: 'hi',
      scheduledFor: new Date(Date.now() + 40 * 24 * 3600 * 1000).toISOString(),
    })).json()

    expect(json.error.code).toBe('scheduled_for_too_far')
    expect(json.error.message).toMatch(/latest accepted time is \d{4}-\d{2}-\d{2}T/)
  })

  it('rejects an unknown platform option before writing anything', async () => {
    const json = await (await post({
      accounts: ['acc-x'], text: 'hi', options: { x: { quoteTweetId: '1' } },
    })).json()

    expect(json.error.code).toBe('invalid_option')
    expect(json.error.param).toBe('options.x.quoteTweetId')
    expect(create).not.toHaveBeenCalled()
  })

  it('maps accepted options onto the account, not the platform', async () => {
    await post({ accounts: ['acc-x'], text: 'hi', options: { x: { communityId: 'c-1' } } })
    expect(create.mock.calls[0][0].platformMetadata).toEqual({ 'acc-x': { communityId: 'c-1' } })
  })

  it('surfaces a workspace that cannot be resolved as a request error', async () => {
    workspace.mockResolvedValue({
      ok: false, code: 'workspace_required', message: 'This account has 3 workspaces, so `workspaceId` is required.',
    })

    const res = await post({ accounts: ['acc-li'], text: 'hi' })
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error.code).toBe('workspace_required')
    expect(json.error.param).toBe('workspaceId')
  })

  it('returns the auth response untouched when the key is bad', async () => {
    auth.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: { code: 'api_key_unknown' } }), { status: 401 }),
    })

    const res = await post({ accounts: ['acc-li'], text: 'hi' })
    expect(res.status).toBe(401)
    expect(workspace).not.toHaveBeenCalled()
  })
})

describe('rate limit headers', () => {
  it('reports the budget on a successful create, not only on a 429', async () => {
    const res = await post({ accounts: ['acc-li'], text: 'hi' })

    expect(res.headers.get('X-RateLimit-Limit')).toBe('10000')
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9999')
    expect(res.headers.get('X-RateLimit-Reset')).toBe(
      String(Math.floor(new Date('2026-09-23T00:00:00Z').getTime() / 1000)),
    )
  })
})

describe('idempotency', () => {
  const KEY = { 'idempotency-key': 'req-1' }

  it('is not consulted when the caller sends no key', async () => {
    await post({ accounts: ['acc-li'], text: 'hi' })
    expect(begin).not.toHaveBeenCalled()
    expect(complete).not.toHaveBeenCalled()
  })

  it('records the answer after a successful create', async () => {
    await post({ accounts: ['acc-li'], text: 'hi' }, KEY)

    expect(begin).toHaveBeenCalledWith('user-1', 'req-1', expect.any(String))
    expect(complete).toHaveBeenCalledWith('idem-1', expect.objectContaining({ status: 202 }))
  })

  it('records the answer even when nothing was accepted', async () => {
    // A retry after a total failure must get the same refusal, not try again.
    create.mockResolvedValue({
      posts: [{
        ref: 'acc-x', accountId: 'acc-x', platform: 'x',
        status: 'rejected', reason: 'token_invalid', error: 'Reconnect',
      }],
      queued: [], campaignId: undefined, emptiedAt: 'token', diagnostics: {},
    })

    await post({ accounts: ['acc-x'], text: 'hi' }, KEY)
    expect(complete).toHaveBeenCalledWith('idem-1', expect.objectContaining({ status: 400 }))
  })

  it('replays the stored response without creating anything', async () => {
    begin.mockResolvedValue({
      kind: 'replay',
      response: { status: 202, body: { object: 'post_batch', posts: [{ id: 'post-1' }] } },
    })

    const res = await post({ accounts: ['acc-li'], text: 'hi' }, KEY)
    const json = await res.json()

    expect(res.status).toBe(202)
    expect(json.posts).toEqual([{ id: 'post-1' }])
    expect(create).not.toHaveBeenCalled()
  })

  it('409s while the first request is still in flight', async () => {
    begin.mockResolvedValue({ kind: 'in_flight' })

    const res = await post({ accounts: ['acc-li'], text: 'hi' }, KEY)

    expect(res.status).toBe(409)
    expect((await res.json()).error.code).toBe('idempotency_in_flight')
    expect(create).not.toHaveBeenCalled()
  })

  it('422s when the key was used for a different body', async () => {
    begin.mockResolvedValue({ kind: 'mismatch' })

    const res = await post({ accounts: ['acc-li'], text: 'hi' }, KEY)
    const json = await res.json()

    expect(res.status).toBe(422)
    expect(json.error.code).toBe('idempotency_key_reused')
    expect(json.error.param).toBe('Idempotency-Key')
  })

  it('also accepts x-request-id, which is the other common spelling', async () => {
    await post({ accounts: ['acc-li'], text: 'hi' }, { 'x-request-id': 'req-9' })
    expect(begin).toHaveBeenCalledWith('user-1', 'req-9', expect.any(String))
  })

  it('drops the lock when the create throws, so the retry is not blocked', async () => {
    create.mockRejectedValue(new Error('firestore exploded'))

    await post({ accounts: ['acc-li'], text: 'hi' }, KEY)

    expect(release).toHaveBeenCalledWith('idem-1')
    expect(complete).not.toHaveBeenCalled()
  })
})

describe('test mode', () => {
  const testKey = () =>
    auth.mockResolvedValue({
      ok: true,
      principal: { ...PRINCIPAL, environment: 'test' },
      rateLimit: {
        allowed: true, limit: 10000, remaining: 9999,
        resetAt: new Date('2026-09-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok',
      },
    })

  it('creates nothing and publishes nothing', async () => {
    // Before this, `environment` was recorded, echoed in the token as
    // `ak_test_...`, and changed nothing — a key that looked like a sandbox
    // key posted to a real timeline.
    testKey()

    const res = await post({ accounts: ['acc-li'], text: 'hi' })
    const json = await res.json()

    expect(res.status).toBe(202)
    expect(json.livemode).toBe(false)
    expect(create).not.toHaveBeenCalled()
    expect(begin).not.toHaveBeenCalled()
  })

  it('returns null ids, because nothing exists to fetch', async () => {
    testKey()
    const json = await (await post({ accounts: ['acc-li', 'acc-x'], text: 'hi' })).json()

    expect(json.posts.map((p: { id: unknown }) => p.id)).toEqual([null, null])
    expect(json.posts.map((p: { accountId: string }) => p.accountId)).toEqual(['acc-li', 'acc-x'])
  })

  it('is still held to every validation a live key is', async () => {
    testKey()

    // A sandbox that accepts what production refuses teaches the wrong thing.
    const json = await (await post({
      accounts: ['acc-x'], text: 'hi', options: { x: { bogus: true } },
    })).json()

    expect(json.error.code).toBe('invalid_option')
  })

  it('marks a live answer livemode: true, so a caller never has to infer it', async () => {
    const json = await (await post({ accounts: ['acc-li'], text: 'hi' })).json()
    expect(json.livemode).toBe(true)
  })
})

describe('media', () => {
  it('refuses a URL that is not Antwork-hosted, before writing anything', async () => {
    // The publishers reject these too, but from inside a Cloud Task hours
    // later, after the caller was told the post was accepted.
    const res = await post({
      accounts: ['acc-li'], text: 'hi', media: ['https://example.com/cat.png'],
    })
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error.code).toBe('media_not_hosted')
    expect(json.error.param).toBe('media')
    expect(create).not.toHaveBeenCalled()
  })

  it('accepts a Firebase Storage URL', async () => {
    const url = 'https://firebasestorage.googleapis.com/v0/b/bucket/o/media%2Fx.png?alt=media'
    const res = await post({ accounts: ['acc-li'], text: 'hi', media: [url] })

    expect(res.status).toBe(202)
    expect(create.mock.calls[0][0].content.mediaUrls).toEqual([url])
  })
})

describe('unresolved accounts', () => {
  /** Nothing in the resolved map, so every ref comes back with no platform. */
  const unknown = () => resolve.mockResolvedValue(new Map())

  it('refuses a draft whose account does not exist', async () => {
    // The bug this replaced: `createPosts` skips validation entirely for
    // drafts, which is right for a composer saving a half-finished post and
    // wrong for an API caller who named an account. The post was written with
    // `accountId: null`, reported back as `queued`, and could never publish.
    unknown()

    const res = await post({ accounts: ['made-up'], text: 'hi', draft: true })
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error.code).toBe('account_unresolved')
    expect(create).not.toHaveBeenCalled()
  })

  it('refuses a scheduled post the same way', async () => {
    // The shape `resolveTargets` actually returns for an unknown id: an entry
    // with a null platform, not a missing entry. Both must be refused.
    resolve.mockResolvedValue(
      new Map([['made-up', { ref: 'made-up', accountId: null, platform: null, label: null }]]),
    )
    const res = await post({ accounts: ['made-up'], text: 'hi' })
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('account_unresolved')
  })

  it('still lets the resolvable targets through, with the bad one rejected', async () => {
    // A target fails alone, which is the rule everywhere else on this route.
    resolve.mockResolvedValue(
      new Map([['acc-li', { ref: 'acc-li', accountId: 'acc-li', platform: 'linkedin', label: 'Iker' }]]),
    )

    const res = await post({ accounts: ['made-up', 'acc-li'], text: 'hi', draft: true })
    const json = await res.json()

    expect(res.status).toBe(202)
    expect(create.mock.calls[0][0].targets).toEqual(['acc-li'])
    // Caller order preserved, refusal included.
    expect(json.posts.map((p: { status: string }) => p.status)).toEqual(['rejected', 'queued'])
    expect(json.posts[0].reason).toBe('account_unresolved')
  })
})
