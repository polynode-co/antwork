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

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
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

const PRINCIPAL = { keyId: 'k1', ownerId: 'user-1', scopes: ['write', 'publish'], environment: 'live' }

const post = (body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body, headers: new Headers() } as any)

const SOON = () => new Date(Date.now() + 60 * 60 * 1000).toISOString()

const queued = (ref: string, platform: string, postId: string) => ({
  ref, accountId: ref, platform, postId, status: 'queued' as const,
})

beforeEach(() => {
  jest.clearAllMocks()
  auth.mockResolvedValue({ ok: true, principal: PRINCIPAL })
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
