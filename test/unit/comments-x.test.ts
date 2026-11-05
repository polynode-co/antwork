/**
 * X comments: what the adapter asks recent search and `POST /2/tweets` for,
 * how it maps the answer, and the cost guard around it in the service (the
 * 10-minute `comment_cache`, the 50 cap, no auto-paging), the 7-day search
 * window, and X's refusals as product outcomes.
 */
type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
const col = (name: string) => (store[name] ??= {})
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({ id, exists: id in col(name), data: () => col(name)[id] }),
        set: async (data: Doc) => {
          col(name)[id] = data
        },
        update: async (data: Doc) => {
          col(name)[id] = { ...col(name)[id], ...data }
        },
        delete: async () => {
          delete col(name)[id]
        },
      }),
    }),
  }),
}))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: async () => true, canInWorkspace: async () => true }))
const captured: Array<{ event: string; props: Record<string, unknown> }> = []
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props: Record<string, unknown>) => {
    captured.push({ event, props })
  },
}))
const mockRefresh = jest.fn()
jest.mock('@/lib/platforms/x/token', () => ({
  isXTokenExpired: () => false,
  refreshXToken: (...args: unknown[]) => mockRefresh(...args),
}))

import type { SocialAccount } from '@/types/database'
import { xComments, xPostCreatedAt, X_COMMENTS_CACHE_TTL_MS } from '@/lib/platforms/x/comments'
import { listPostComments, replyToPostComment } from '@/lib/comments/service'
import { commentSupportFor } from '@/lib/comments/registry'
import { isCommentsPlatformError } from '@/lib/comments/types'

const EPOCH = 1288834974657
/** An X id created at `ms`, as X's snowflakes encode it. */
const idAt = (ms: number) => String((ms - EPOCH) * 2 ** 22)
const DAY = 24 * 3600 * 1000

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const OWN_ID = '42'
const account = {
  id: 'acc1', platform: 'x', accountId: OWN_ID, accountName: 'Me', accountHandle: '@me', accessToken: 'tok',
  refreshToken: 'rt', profileImageUrl: 'https://pbs/me.png', isActive: true,
} as unknown as SocialAccount

const search = (rootId: string) => ({
  data: [
    { id: rootId, text: 'the post', author_id: OWN_ID, created_at: '2026-10-27T09:00:00.000Z' },
    { id: '901', text: '@me nice one', author_id: '7', created_at: '2026-10-27T10:00:00.000Z', public_metrics: { like_count: 3 }, referenced_tweets: [{ type: 'replied_to', id: rootId }] },
    { id: '902', text: '@ana thanks!', author_id: OWN_ID, created_at: '2026-10-27T11:00:00.000Z', referenced_tweets: [{ type: 'replied_to', id: '901' }] },
    { id: '903', text: '@me agreed', author_id: '8', created_at: '2026-10-27T12:00:00.000Z', referenced_tweets: [{ type: 'replied_to', id: rootId }] },
  ],
  includes: {
    users: [
      { id: '7', name: 'Ana', username: 'ana', profile_image_url: 'https://pbs/ana.png' },
      { id: OWN_ID, name: 'Me', username: 'me' },
    ],
  },
  meta: { result_count: 4, next_token: 'NEXT' },
})

async function refusal(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a refusal')
}

beforeEach(() => {
  fetchMock.mockReset()
  mockRefresh.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  for (const k of Object.keys(store)) delete store[k]
  captured.length = 0
})

describe('xPostCreatedAt', () => {
  it('reads the creation time out of the id', () => {
    const at = Date.parse('2026-10-20T12:00:00Z')
    expect(Math.abs(xPostCreatedAt(idAt(at))!.getTime() - at)).toBeLessThan(5)
    expect(xPostCreatedAt('not-an-id')).toBeNull()
    expect(xPostCreatedAt('20')).toBeNull()
  })
})

describe('X adapter', () => {
  it('searches the conversation and maps replies one level deep, without the post itself', async () => {
    const root = idAt(Date.now() - DAY)
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      const url = new URL(String(input))
      expect(url.origin + url.pathname).toBe('https://api.x.com/2/tweets/search/recent')
      expect(url.searchParams.get('query')).toBe(`conversation_id:${root}`)
      expect(url.searchParams.get('max_results')).toBe('20')
      expect(url.searchParams.get('expansions')).toBe('author_id')
      expect(url.searchParams.get('user.fields')).toBe('name,username,profile_image_url')
      expect(url.searchParams.get('tweet.fields')).toContain('referenced_tweets')
      expect(url.searchParams.has('next_token')).toBe(false)
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok')
      return json(search(root))
    })
    const page = await xComments.listComments(account, root, { limit: 20 })
    expect(page.nextCursor).toBe('NEXT')
    expect(page.olderThanSearchWindow).toBeUndefined()
    expect(page.comments.map((c) => c.id)).toEqual(['903', '901'])
    const ana = page.comments[1]
    expect(ana).toMatchObject({
      parentId: root, text: '@me nice one', likeCount: 3, canReply: true, isOwn: false,
      url: 'https://x.com/ana/status/901',
      author: { name: 'Ana', handle: '@ana', avatarUrl: 'https://pbs/ana.png' },
    })
    expect(ana.replies).toHaveLength(1)
    expect(ana.replies![0]).toMatchObject({ id: '902', parentId: '901', isOwn: true, author: { handle: '@me' } })
  })

  it('asks for at least 10 (X minimum) and at most 50, and passes a cursor only when given', async () => {
    fetchMock.mockImplementation(async () => json({ meta: { result_count: 0 } }))
    await xComments.listComments(account, '1850000000000000000', { limit: 3 })
    await xComments.listComments(account, '1850000000000000000', { limit: 500 })
    await xComments.listComments(account, '1850000000000000000', { limit: 20, cursor: 'NEXT' })
    const urls = fetchMock.mock.calls.map((c) => new URL(String(c[0])))
    expect(urls.map((u) => u.searchParams.get('max_results'))).toEqual(['10', '50', '20'])
    expect(urls[2].searchParams.get('next_token')).toBe('NEXT')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('flags a post older than the 7-day search window instead of reading as "no replies"', async () => {
    fetchMock.mockResolvedValue(json({ meta: { result_count: 0 } }))
    const page = await xComments.listComments(account, idAt(Date.now() - 10 * DAY), { limit: 20 })
    expect(page).toEqual({ comments: [], nextCursor: null, olderThanSearchWindow: true })
  })

  it('replies to the comment, or to the post itself without one', async () => {
    fetchMock.mockImplementation(async (_input: string, init?: RequestInit) => json({ data: { id: '990', text: JSON.parse(String(init!.body)).text } }, 201))
    const toComment = await xComments.replyToComment!(account, '555', '901', 'thank you')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.x.com/2/tweets')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ text: 'thank you', reply: { in_reply_to_tweet_id: '901' } })
    expect(toComment).toMatchObject({ id: '990', parentId: '901', isOwn: true, text: 'thank you', url: 'https://x.com/me/status/990', author: { name: 'Me', handle: '@me' } })

    await xComments.replyToComment!(account, '555', null, 'to everyone')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).reply).toEqual({ in_reply_to_tweet_id: '555' })
  })

  it('refreshes the token once on a 401, then retries', async () => {
    mockRefresh.mockResolvedValue('fresh')
    fetchMock.mockResolvedValueOnce(json({ title: 'Unauthorized' }, 401)).mockResolvedValueOnce(json({ meta: { result_count: 0 } }))
    await xComments.listComments({ ...account } as SocialAccount, '555', { limit: 20 })
    expect(mockRefresh).toHaveBeenCalledTimes(1)
    expect((fetchMock.mock.calls[1][1].headers as Record<string, string>).Authorization).toBe('Bearer fresh')
  })

  it.each([
    [429, { title: 'Too Many Requests' }, 'rate_limited'],
    [402, { title: 'CreditsDepleted', detail: 'Your enrolled account does not have any credits' }, 'credits'],
    [403, { type: 'https://api.twitter.com/2/problems/spend-cap-reached', detail: 'Your monthly spend cap has been reached' }, 'credits'],
    [403, { detail: 'You are not allowed to reply to this Tweet' }, 'rejected'],
    [404, { title: 'Not Found' }, 'not_found'],
    [503, { title: 'Service Unavailable' }, 'unavailable'],
  ])('maps a %s to %s', async (status, body, kind) => {
    fetchMock.mockResolvedValue(json(body, status))
    const error = await refusal(xComments.listComments(account, '555', { limit: 20 }))
    expect(isCommentsPlatformError(error) && error.kind).toBe(kind)
  })

  it('a refresh X refuses is a reconnect', async () => {
    mockRefresh.mockRejectedValue(new Error('X account needs to be reconnected. The refresh token has expired or been revoked.'))
    fetchMock.mockResolvedValue(json({ title: 'Unauthorized' }, 401))
    const error = await refusal(xComments.listComments({ ...account } as SocialAccount, '555', { limit: 20 }))
    expect(isCommentsPlatformError(error) && error.kind).toBe('auth')
  })
})

describe('X in the comments service', () => {
  const POST_ID = 'post0000000000000001'
  const actor = { actorId: 'u1' }
  let root: string

  beforeEach(() => {
    root = idAt(Date.now() - DAY)
    col('posts')[POST_ID] = {
      workspaceId: 'ws1', platform: 'x', accountId: 'acc1', status: 'published',
      platformStatus: { x: { status: 'success', postId: root } },
    }
    col('social_accounts').acc1 = { ...account, maxCharacters: 280 } as unknown as Doc
  })

  it('X reads and replies, cached for 10 minutes', () => {
    expect(commentSupportFor('x')).toMatchObject({ read: { ok: true }, reply: { ok: true }, topLevelReply: true, cacheTtlMs: X_COMMENTS_CACHE_TTL_MS })
    expect(X_COMMENTS_CACHE_TTL_MS).toBe(10 * 60 * 1000)
    expect(commentSupportFor('mastodon').cacheTtlMs).toBeUndefined()
  })

  it('serves the second read from the cache, without a billed call', async () => {
    fetchMock.mockImplementation(async () => json(search(root)))
    const first = await listPostComments(POST_ID, actor)
    expect(first).toMatchObject({ ok: true, platform: 'x', reply: { allowed: true, topLevel: true } })
    expect(first.ok && first.cachedAt).toBeFalsy()
    const cached = col('comment_cache')[POST_ID] as { expireAt: { toMillis(): number }; platformPostId: string; limit: number }
    expect(cached.platformPostId).toBe(root)
    expect(cached.expireAt.toMillis() - Date.now()).toBeGreaterThan(9 * 60 * 1000)

    const second = await listPostComments(POST_ID, actor)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    if (!second.ok || !first.ok) throw new Error('refused')
    expect(second.comments).toEqual(first.comments)
    expect(second.cachedAt).toEqual(expect.any(String))
    expect(captured.map((c) => c.props.cached)).toEqual([false, true])
  })

  it('goes back to X once the copy expired, for a cursor, or for more than the copy holds', async () => {
    fetchMock.mockImplementation(async () => json(search(root)))
    await listPostComments(POST_ID, actor)
    await listPostComments(POST_ID, actor, { cursor: 'NEXT' })
    await listPostComments(POST_ID, actor, { limit: 50 })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const doc = col('comment_cache')[POST_ID] as Doc
    // A fixed past instant: `() => Date.now() - 1` is read after the cache
    // takes its own `now` across an await, so a slow machine saw it as fresh.
    const expired = Date.now() - 60_000
    doc.expireAt = { toMillis: () => expired }
    await listPostComments(POST_ID, actor, { limit: 50 })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('a reply clears the cache, so the next read shows it', async () => {
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) =>
      init?.method === 'POST' ? json({ data: { id: '990', text: 'thanks' } }, 201) : json(search(root)),
    )
    await listPostComments(POST_ID, actor)
    expect(col('comment_cache')[POST_ID]).toBeDefined()
    const out = await replyToPostComment(POST_ID, '901', 'thanks', actor)
    expect(out).toMatchObject({ ok: true, comment: { id: '990', parentId: '901' } })
    expect(col('comment_cache')[POST_ID]).toBeUndefined()
    await listPostComments(POST_ID, actor)
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method !== 'POST')).toHaveLength(2)
  })

  it('a reply X refuses keeps the cache', async () => {
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) =>
      init?.method === 'POST' ? json({ detail: 'You are not allowed to reply to this Tweet' }, 403) : json(search(root)),
    )
    await listPostComments(POST_ID, actor)
    expect(await replyToPostComment(POST_ID, '901', 'thanks', actor)).toMatchObject({ code: 'platform_error', message: expect.stringContaining('refused this reply') })
    expect(col('comment_cache')[POST_ID]).toBeDefined()
  })

  it('says when the post is older than the search reaches', async () => {
    col('posts')[POST_ID].platformStatus = { x: { status: 'success', postId: idAt(Date.now() - 30 * DAY) } }
    fetchMock.mockResolvedValue(json({ meta: { result_count: 0 } }))
    const out = await listPostComments(POST_ID, actor)
    expect(out).toMatchObject({ ok: true, comments: [], olderThanSearchWindow: true, note: expect.stringContaining('last 7 days') })
    expect(captured[0].props).toMatchObject({ older_than_search_window: true })
  })

  it('a 429 and a spent X allowance are platform_error with a plain message, counted, never a reconnect', async () => {
    fetchMock.mockResolvedValueOnce(json({ title: 'Too Many Requests' }, 429))
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'platform_error', status: 502, message: expect.stringContaining('rate-limiting') })

    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce(json({ title: 'CreditsDepleted' }, 402))
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'platform_error', message: expect.stringContaining('API allowance') })
    fetchMock.mockResolvedValueOnce(json({ detail: 'Your monthly spend cap has been reached' }, 403))
    expect(await replyToPostComment(POST_ID, null, 'hi', actor)).toMatchObject({ code: 'platform_error', message: expect.stringContaining('API allowance') })
    errorLog.mockRestore()

    expect(captured.filter((c) => c.event !== 'comments_refused').map((c) => [c.event, c.props.action, c.props.kind])).toEqual([
      ['comments_platform_refused', 'list', 'rate_limited'],
      ['comments_platform_refused', 'list', 'credits'],
      ['comments_platform_refused', 'reply', 'credits'],
    ])
    expect(col('comment_cache')[POST_ID]).toBeUndefined()
  })

  it('holds a reply to X\'s 280 characters', async () => {
    expect(await replyToPostComment(POST_ID, '901', 'x'.repeat(281), actor)).toMatchObject({ code: 'invalid_text' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
