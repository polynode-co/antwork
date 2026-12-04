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
import { loadDraftAccounts } from '@/lib/posts/draft-entries'
import { validateBoardChoice } from '@/lib/posts/draft-input'
import {
  beginIdempotent,
  completeIdempotent,
  releaseIdempotent,
} from '@/lib/api-v1/idempotency'

// These tests are about Free's window: the owner's plan schedules up to 30 days ahead.
jest.mock('@/lib/billing/analytics-access', () => ({
  ...jest.requireActual('@/lib/billing/analytics-access'),
  ownerScheduleAheadDays: jest.fn(async () => 30),
}))
jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/api-v1/idempotency', () => ({
  ...jest.requireActual('@/lib/api-v1/idempotency'),
  beginIdempotent: jest.fn(),
  completeIdempotent: jest.fn(async () => undefined),
  releaseIdempotent: jest.fn(async () => undefined),
}))
jest.mock('@/lib/api-v1/workspace', () => ({ resolveWorkspace: jest.fn() }))
jest.mock('@/lib/posts/draft-entries', () => ({
  ...jest.requireActual('@/lib/posts/draft-entries'),
  loadDraftAccounts: jest.fn(),
}))
jest.mock('@/lib/posts/draft-input', () => ({
  ...jest.requireActual('@/lib/posts/draft-input'),
  validateBoardChoice: jest.fn(),
}))
// A media id resolves to its library URL (`resolveMediaRefs`, tested on its own in
// `media-library-refs.test.ts`); `m-*` ids are this workspace's, anything else is not.
jest.mock('@/lib/media/library', () => ({
  ...jest.requireActual('@/lib/media/library'),
  resolveMediaRefs: jest.fn(async (_wid: string, refs: string[]) => {
    const missing = refs.filter(r => !/^https?:\/\//.test(r) && !r.startsWith('m-'))
    if (missing.length) return { ok: false, missing }
    return {
      ok: true,
      urls: refs.map(r => (/^https?:\/\//.test(r) ? r : `https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmedia%2F${r}.png?alt=media`)),
    }
  }),
}))
// ...and those URLs are this library's records, so `mediaOutsideWorkspace` finds
// them in its library read and never asks Storage whether the file exists
// (#3602). Unmocked, that read went to real Firestore and the Storage check to
// real GCS, which hung past the timeout in Cloud Build (#3621).
jest.mock('@/lib/media/media-types', () => ({
  ...jest.requireActual('@/lib/media/media-types'),
  getMediaTypesByUrl: jest.fn(async (_wid: string, urls: string[]) =>
    new Map(urls.filter(u => u.includes('/o/workspaces%2Fws-1%2Fmedia%2Fm-')).map(u => [u, 'image'])),
  ),
}))
jest.mock('@/lib/platforms/tiktok/creator-info-server', () => ({
  loadTikTokCreatorInfo: jest.fn(async () => ({
    privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
    commentDisabled: false,
    duetDisabled: false,
    stitchDisabled: false,
    maxVideoPostDurationSec: 600,
    nickname: 'Iker on TikTok',
    avatarUrl: null,
  })),
}))
jest.mock('@/lib/media/media-durations', () => ({ getMediaDurationsByUrl: jest.fn(async () => new Map()) }))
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
const loadAccounts = loadDraftAccounts as jest.Mock
const boardCheck = validateBoardChoice as jest.Mock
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
    // `readiness`, `editUrl` and `settingsUrl` are new (A3): what the post
    // still needs, and where a person fixes it.
    expect(json.posts).toEqual([
      {
        object: 'post_result',
        id: 'post-1',
        accountId: 'acc-li',
        platform: 'linkedin',
        status: 'accepted',
        reason: null,
        message: null,
        readiness: {
          characterCount: 16,
          characterLimit: 3000,
          overLimit: false,
          mediaRequired: false,
          settingsRequired: false,
          publishBlocker: null,
        },
        editUrl: 'https://app.test/workspace/ws-1/compose?postId=post-1',
        settingsUrl: 'https://app.test/workspace/ws-1/compose?postId=post-1&focus=settings',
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
    expect(json.error.message).toMatch(/latest time accepted now is \d{4}-\d{2}-\d{2}T/)
  })

  it('rejects an unknown platform option before writing anything', async () => {
    const json = await (await post({
      accounts: ['acc-x'], text: 'hi', options: { x: { quoteTweetId: '1' } },
    })).json()

    expect(json.error.code).toBe('invalid_option')
    expect(json.error.param).toBe('options.x.quoteTweetId')
    expect(create).not.toHaveBeenCalled()
  })

  it('refuses an X community, which no surface posts to any more', async () => {
    const json = await (await post({
      accounts: ['acc-x'], text: 'hi', options: { x: { communityId: 'c-1' } },
    })).json()

    expect(json.error.code).toBe('invalid_option')
    expect(json.error.param).toBe('options.x.communityId')
    expect(create).not.toHaveBeenCalled()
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

describe('media ids', () => {
  const lib = (id: string) => `https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmedia%2F${id}.png?alt=media`

  it('takes library ids beside URLs in `media`, in order', async () => {
    const url = 'https://firebasestorage.googleapis.com/v0/b/bucket/o/media%2Fx.png?alt=media'
    const res = await post({ accounts: ['acc-li'], text: 'hi', media: ['m-1', url] })
    expect(res.status).toBe(202)
    expect(create.mock.calls[0][0].content.mediaUrls).toEqual([lib('m-1'), url])
  })

  it('refuses an id that is not in this workspace library, before writing', async () => {
    const res = await post({ accounts: ['acc-li'], text: 'hi', media: ['m-1', 'other'] })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code: 'media_not_found', param: 'media' })
    expect(create).not.toHaveBeenCalled()
  })

  it('resolves ids per entry in the posts[] form', async () => {
    loadAccounts.mockResolvedValue(
      new Map([['acc-li', { id: 'acc-li', platform: 'linkedin', workspaceId: 'ws-1', isActive: true, accountName: 'Iker' }]]),
    )
    const res = await post({ draft: true, posts: [{ accountId: 'acc-li', text: 'hi', media: ['m-2'] }] })
    expect(res.status).toBe(202)
    expect(create.mock.calls[0][0].entries[0].mediaUrls).toEqual([lib('m-2')])

    const bad = await post({ draft: true, posts: [{ accountId: 'acc-li', text: 'hi' }, { accountId: 'acc-li', text: 'x', media: ['zz'] }] })
    expect((await bad.json()).error).toMatchObject({ code: 'media_not_found', param: 'posts[1].media' })
  })
})

describe('unresolved accounts', () => {
  // Refused by `createPosts` itself (`requireResolvedAccount`, #2022) since
  // PR 4, not by a copy of the rule in this route. The answer is unchanged:
  // `reason: 'account_unresolved'` with the same sentence, and a 400 with the
  // same code and message when no account could be bound.
  const unresolved = (ref: string) => ({
    ref, accountId: null, platform: null, status: 'rejected' as const,
    reason: 'account_unresolved' as const, error: 'This account is not connected to this workspace',
  })

  it('asks createPosts to refuse unresolved accounts, drafts included', async () => {
    await post({ accounts: ['acc-li'], text: 'hi', draft: true })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ requireResolvedAccount: true }))
  })

  it('refuses a draft whose account does not exist, with the same 400', async () => {
    resolve.mockResolvedValue(new Map([['made-up', { ref: 'made-up', accountId: null, platform: null, label: null }]]))
    create.mockResolvedValue({ posts: [unresolved('made-up')], queued: [], emptiedAt: null, diagnostics: {} })

    const res = await post({ accounts: ['made-up'], text: 'hi', draft: true })
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toEqual({
      type: 'invalid_request_error',
      code: 'account_unresolved',
      message: 'None of these accounts can be posted to through the API.',
      param: 'accounts',
    })
    expect(json.posts).toEqual([
      {
        object: 'post_result', id: null, accountId: null, platform: null, status: 'rejected',
        reason: 'account_unresolved', message: 'This account is not connected to this workspace',
        readiness: null, editUrl: null, settingsUrl: null,
      },
    ])
    expect(create.mock.calls[0][0].targets).toEqual(['made-up'])
  })

  it('still lets the resolvable targets through, with the bad one rejected in caller order', async () => {
    create.mockResolvedValue({
      posts: [unresolved('made-up'), queued('acc-li', 'linkedin', 'post-1')],
      queued: [queued('acc-li', 'linkedin', 'post-1')],
      emptiedAt: null,
      diagnostics: {},
    })

    const res = await post({ accounts: ['made-up', 'acc-li'], text: 'hi', draft: true })
    const json = await res.json()

    expect(res.status).toBe(202)
    expect(create.mock.calls[0][0].targets).toEqual(['made-up', 'acc-li'])
    expect(json.posts.map((p: { status: string }) => p.status)).toEqual(['rejected', 'accepted'])
    expect(json.posts[0].reason).toBe('account_unresolved')
  })

  it("answers with a bound target's reason when one was refused for something else", async () => {
    const tooLong = {
      ref: 'acc-x', accountId: 'acc-x', platform: 'x', status: 'rejected' as const,
      reason: 'text_too_long' as const, error: 'X: too long',
    }
    create.mockResolvedValue({ posts: [unresolved('made-up'), tooLong], queued: [], emptiedAt: null, diagnostics: {} })

    const res = await post({ accounts: ['made-up', 'acc-x'], text: 'hi' })
    const json = await res.json()
    expect(res.status).toBe(400)
    expect(json.error.code).toBe('text_too_long')
  })
})

describe('every platform is on the API (A3)', () => {
  const tiktok = { ref: 'acc-tt', accountId: 'acc-tt', platform: 'tiktok', label: 'Iker' }
  const youtube = { ref: 'acc-yt', accountId: 'acc-yt', platform: 'youtube', label: 'Iker' }

  it('accepts a TikTok draft, and says it needs the owner to pick an audience', async () => {
    // Was `platform_not_available`. A TikTok draft is what MCP gives too: the
    // owner picks the audience in the composer, at `settingsUrl`.
    resolve.mockResolvedValue(new Map([['acc-tt', tiktok]]))
    create.mockResolvedValue({
      posts: [queued('acc-tt', 'tiktok', 'post-tt')],
      queued: [queued('acc-tt', 'tiktok', 'post-tt')],
      emptiedAt: null,
      diagnostics: {},
    })

    const res = await post({ accounts: ['acc-tt'], text: 'hi', draft: true })
    const json = await res.json()

    expect(res.status).toBe(202)
    expect(create.mock.calls[0][0].targets).toEqual(['acc-tt'])
    expect(json.posts[0].readiness).toMatchObject({
      mediaRequired: true,
      settingsRequired: true,
      publishBlocker: 'media_required',
    })
    expect(json.posts[0].settingsUrl).toBe('https://app.test/workspace/ws-1/compose?postId=post-tt&focus=settings')
  })

  it('refuses TikTok settings with the code MCP gives, before writing anything', async () => {
    resolve.mockResolvedValue(new Map([['acc-tt', tiktok]]))

    const res = await post({ accounts: ['acc-tt'], text: 'hi', draft: true, options: { tiktok: { privacyLevel: 'SELF_ONLY' } } })
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toMatchObject({ code: 'tiktok_settings_need_the_creator', param: 'options.tiktok' })
    expect(json.error.message).toContain('posts[]')
    expect(create).not.toHaveBeenCalled()
  })

  it('passes a TikTok publish to createPosts, whose guard refuses it without an audience', async () => {
    resolve.mockResolvedValue(new Map([['acc-tt', tiktok]]))
    create.mockResolvedValue({
      posts: [{ ref: 'acc-tt', accountId: 'acc-tt', platform: 'tiktok', status: 'rejected', reason: 'tiktok_privacy_required', error: 'Choose who can see it.' }],
      queued: [],
      emptiedAt: 'text',
      diagnostics: {},
    })

    const json = await (await post({ accounts: ['acc-tt'], text: 'hi' })).json()
    expect(json.error.code).toBe('tiktok_privacy_required')
    expect(json.posts[0]).toMatchObject({ status: 'rejected', reason: 'tiktok_privacy_required', readiness: null })
  })

  it('tells an API caller refused with tiktok_privacy_required which fields carry the audience', async () => {
    resolve.mockResolvedValue(new Map([['acc-tt', tiktok]]))
    create.mockResolvedValue({
      posts: [{ ref: 'acc-tt', accountId: 'acc-tt', platform: 'tiktok', status: 'rejected', reason: 'tiktok_privacy_required', error: 'Choose who can see it.' }],
      queued: [],
      emptiedAt: 'text',
      diagnostics: {},
    })

    const json = await (await post({ accounts: ['acc-tt'], text: 'hi' })).json()
    for (const message of [json.error.message, json.posts[0].message]) {
      expect(message).toContain('`posts[]`')
      expect(message).toContain('`options`')
      expect(message).toContain('`tiktokSettings`')
      expect(message).toContain('/publish')
      expect(message).toContain('/schedule')
      expect(message).not.toContain('Choose who can see it.')
    }
  })

  it('names the same two shapes when options.tiktok is refused', async () => {
    resolve.mockResolvedValue(new Map([['acc-tt', tiktok]]))
    const json = await (await post({ accounts: ['acc-tt'], text: 'hi', options: { tiktok: { privacyLevel: 'SELF_ONLY' } } })).json()
    expect(json.error.code).toBe('tiktok_settings_need_the_creator')
    expect(json.error.message).toContain('`posts[]`')
    expect(json.error.message).toContain('`options`')
    expect(json.error.message).toContain('`tiktokSettings`')
  })

  it("refuses a Pinterest board the account does not have, alone, before writing it", async () => {
    const pinterest = { ref: 'acc-pin', accountId: 'acc-pin', platform: 'pinterest', label: 'Pins' }
    const linkedin = { ref: 'acc-li', accountId: 'acc-li', platform: 'linkedin', label: 'Iker' }
    resolve.mockResolvedValue(new Map([['acc-pin', pinterest], ['acc-li', linkedin]]))
    loadAccounts.mockResolvedValue(new Map([['acc-pin', { id: 'acc-pin', platform: 'pinterest', workspaceId: 'ws-1' }]]))
    boardCheck.mockResolvedValue({ error: 'unknown_pinterest_board', boards: [] })

    const res = await post({ accounts: ['acc-pin', 'acc-li'], text: 'hi', draft: true, options: { pinterest: { boardId: 'zzz' } } })
    const json = await res.json()

    expect(res.status).toBe(202)
    expect(boardCheck).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'acc-pin' }), 'zzz')
    expect(create.mock.calls[0][0].targets).toEqual(['acc-li'])
    expect(json.posts[0]).toMatchObject({ accountId: 'acc-pin', status: 'rejected', reason: 'unknown_pinterest_board' })
  })

  it('maps the composer settings onto the account, keyed by platform', async () => {
    resolve.mockResolvedValue(new Map([['acc-yt', youtube]]))
    await post({ accounts: ['acc-yt'], text: 'hi', draft: true, options: { youtube: { privacyStatus: 'unlisted', title: 'T' } } })
    expect(create.mock.calls[0][0].platformMetadata).toEqual({ 'acc-yt': { privacyStatus: 'unlisted', title: 'T' } })
  })
})

describe('the posts[] form', () => {
  const ACCOUNTS = new Map([
    ['acc-li', { id: 'acc-li', platform: 'linkedin', workspaceId: 'ws-1', isActive: true, accountName: 'Iker' }],
    ['acc-x', { id: 'acc-x', platform: 'x', workspaceId: 'ws-1', isActive: true, accountName: '@antwork' }],
    ['acc-tt', { id: 'acc-tt', platform: 'tiktok', workspaceId: 'ws-1', isActive: true, accountName: 'Iker' }],
  ])

  beforeEach(() => {
    loadAccounts.mockResolvedValue(ACCOUNTS)
  })

  it('maps each entry onto a createPosts entry, hashtags folded in', async () => {
    create.mockResolvedValue({
      posts: [queued('acc-li', 'linkedin', 'post-1'), queued('acc-x', 'x', 'post-2')],
      queued: [queued('acc-li', 'linkedin', 'post-1'), queued('acc-x', 'x', 'post-2')],
      campaignId: 'camp-given',
      emptiedAt: null,
      diagnostics: {},
    })
    const res = await post({
      draft: true,
      posts: [
        { accountId: 'acc-li', text: 'Long version', hashtags: ['launch'] },
        { accountId: 'acc-x', text: 'Short' },
      ],
    })
    const json = await res.json()

    expect(res.status).toBe(202)
    const input = create.mock.calls[0][0]
    expect(input.entries).toEqual([
      { ref: 'acc-li', text: 'Long version\n\n#launch', hashtags: [] },
      { ref: 'acc-x', text: 'Short', hashtags: [] },
    ])
    expect(input).toMatchObject({ requireResolvedAccount: true, createdVia: 'api', isDraft: true })
    // Two entries make a campaign, minted as the MCP tools mint it.
    expect(input.campaignId).toMatch(/^camp-[0-9a-f]{12}$/)
    expect(json.posts.map((p: { id: string }) => p.id)).toEqual(['post-1', 'post-2'])
  })

  it('takes an account twice as two variants', async () => {
    create.mockResolvedValue({
      posts: [queued('acc-x', 'x', 'p-1'), queued('acc-x', 'x', 'p-2')],
      queued: [queued('acc-x', 'x', 'p-1'), queued('acc-x', 'x', 'p-2')],
      emptiedAt: null,
      diagnostics: {},
    })
    await post({ draft: true, posts: [{ accountId: 'acc-x', text: 'A' }, { accountId: 'acc-x', text: 'B' }] })
    expect(create.mock.calls[0][0].entries.map((e: { text: string }) => e.text)).toEqual(['A', 'B'])
  })

  it('refuses a post the builder refuses, alone, with a public code', async () => {
    create.mockResolvedValue({
      posts: [queued('acc-li', 'linkedin', 'post-1')],
      queued: [queued('acc-li', 'linkedin', 'post-1')],
      emptiedAt: null,
      diagnostics: {},
    })
    const json = await (
      await post({
        draft: true,
        posts: [
          { accountId: 'acc-tt', text: 'hi', options: { privacyLevel: 'SELF_ONLY' } },
          { accountId: 'acc-li', text: 'hi', options: { title: 'x' } },
          { accountId: 'nope', text: 'hi' },
          { accountId: 'acc-li', text: 'fine' },
        ],
      })
    ).json()

    expect(json.posts.map((p: { reason: string | null }) => p.reason)).toEqual([
      'tiktok_settings_need_the_creator',
      'invalid_option',
      'account_unresolved',
      null,
    ])
    expect(create.mock.calls[0][0].entries).toHaveLength(1)
  })

  it('refuses mixing the two forms', async () => {
    const res = await post({ accounts: ['acc-li'], posts: [{ accountId: 'acc-li', text: 'hi' }] })
    const json = await res.json()
    expect(res.status).toBe(400)
    expect(json.error).toMatchObject({ code: 'invalid_body', param: 'accounts' })
  })

  it.each([
    [{ posts: [] }, 'invalid_body', 'posts'],
    [{ posts: ['acc-li'] }, 'invalid_body', 'posts[0]'],
    [{ posts: [{ text: 'hi' }] }, 'accounts_required', 'posts[0].accountId'],
    [{ posts: [{ accountId: 'acc-li', text: 1 }] }, 'invalid_text', 'posts[0].text'],
    [{ posts: [{ accountId: 'acc-li', hashtags: 'x' }] }, 'invalid_hashtags', 'posts[0].hashtags'],
    [{ posts: [{ accountId: 'acc-li', userTags: ['x'] }] }, 'invalid_user_tags', 'posts[0].userTags'],
    [{ posts: [{ accountId: 'acc-li', media: ['https://example.com/a.png'] }] }, 'media_not_hosted', 'posts[0].media'],
    [{ posts: [{ accountId: 'acc-li', options: [] }] }, 'invalid_option', 'posts[0].options'],
  ])('refuses a malformed body %j as %s', async (body, code, param) => {
    const json = await (await post(body)).json()
    expect(json.error).toMatchObject({ code, param })
    expect(create).not.toHaveBeenCalled()
  })
})

describe('the posts[] form: a TikTok post that goes out takes the user\'s choices', () => {
  const ACCOUNTS = new Map([
    ['acc-tt', { id: 'acc-tt', platform: 'tiktok', workspaceId: 'ws-1', isActive: true, accountName: 'Iker' }],
  ])
  const ANSWERS = {
    privacyLevel: 'PUBLIC_TO_EVERYONE',
    allowComment: true,
    allowDuet: false,
    allowStitch: false,
    commercialContent: { enabled: false },
    userConsented: true,
  }

  beforeEach(() => {
    loadAccounts.mockResolvedValue(ACCOUNTS)
    create.mockResolvedValue({
      posts: [queued('acc-tt', 'tiktok', 'post-tt')],
      queued: [queued('acc-tt', 'tiktok', 'post-tt')],
      emptiedAt: null,
      diagnostics: {},
    })
  })

  it('without them, rejects that post with what to ask, before writing it', async () => {
    const res = await post({ posts: [{ accountId: 'acc-tt', text: 'clip' }] })
    const json = await res.json()
    expect(res.status).toBe(400)
    expect(create).not.toHaveBeenCalled()
    expect(json.posts[0]).toMatchObject({ status: 'rejected', reason: 'tiktok_choices_needed' })
    expect(json.posts[0].tiktokChoices).toMatchObject({
      creator: { nickname: 'Iker on TikTok' },
      privacyLevel: { default: null },
      declaration: { requiresConsent: true },
    })
    expect(json.posts[0].tiktokChoices.nextStep).toContain('tiktokSettings')
  })

  it('with valid answers, writes them on that post as the publisher reads them', async () => {
    const res = await post({ posts: [{ accountId: 'acc-tt', text: 'clip', options: ANSWERS }] })
    expect(res.status).toBe(202)
    expect(create.mock.calls[0][0].entries[0].platformMetadata).toEqual({
      'acc-tt': {
        privacyLevel: 'PUBLIC_TO_EVERYONE',
        allowComments: true,
        allowDuet: false,
        allowStitch: false,
        brandedContent: false,
        brandOrganic: false,
        aiGenerated: false,
      },
    })
  })

  it('without consent, rejects with the problem named', async () => {
    const json = await (await post({ posts: [{ accountId: 'acc-tt', text: 'clip', options: { ...ANSWERS, userConsented: false } }] })).json()
    expect(json.posts[0].reason).toBe('tiktok_choices_needed')
    expect(json.posts[0].problems).toEqual([expect.objectContaining({ field: 'userConsented', code: 'consent_required' })])
    expect(create).not.toHaveBeenCalled()
  })

  it('a draft takes none, as MCP create_post takes none', async () => {
    const json = await (await post({ draft: true, posts: [{ accountId: 'acc-tt', text: 'clip', options: ANSWERS }] })).json()
    expect(json.posts[0].reason).toBe('tiktok_settings_need_the_creator')
  })
})
