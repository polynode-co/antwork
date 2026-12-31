/**
 * Comments on an account's own post made outside Antwork (#3367): addressed
 * by the account and the id fetch_platform_posts gave the post, checked as
 * the account's own (`findOwnPlatformPost`) before anything is read or sent.
 */
const docs: Record<string, Record<string, Record<string, unknown>>> = {}
const writes: Array<{ collection: string; id: string; op: 'set' | 'delete' }> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({ id, exists: id in (docs[name] ?? {}), data: () => docs[name]?.[id] }),
        set: async (value: Record<string, unknown>) => {
          writes.push({ collection: name, id, op: 'set' })
          docs[name] = { ...(docs[name] ?? {}), [id]: value }
        },
        delete: async () => {
          writes.push({ collection: name, id, op: 'delete' })
          delete docs[name]?.[id]
        },
        update: jest.fn(),
      }),
    }),
  }),
}))
const members = new Set<string>()
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: async (uid: string, wid: string) => members.has(`${uid}:${wid}`),
  canInWorkspace: async (uid: string, wid: string) => members.has(`${uid}:${wid}`),
}))
const captured: Array<{ event: string; props: Record<string, unknown> }> = []
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props: Record<string, unknown>) => {
    captured.push({ event, props })
  },
}))
const freeOwners = new Set<string>()
jest.mock('@/lib/billing/analytics-access', () => ({
  ownerHasComments: async (ownerId: string | undefined) => !ownerId || !freeOwners.has(ownerId),
}))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: async () => 'token' }))
/** The account's own posts, as each network's fetcher reads them. */
const ownPosts: Record<string, Array<{ platformPostId: string; permalink?: string }>> = {}
const fetchHistoricalPosts = jest.fn(async (account: { platform: string }) =>
  (ownPosts[account.platform] ?? []).map((p) => ({
    id: '',
    platformPostId: p.platformPostId,
    text: 'a post',
    publishedAt: new Date('2026-11-20T10:00:00Z'),
    mediaType: 'text',
    permalink: p.permalink,
  })),
)
/** Instagram's pages of 25, newest first: the network cursor is the page number. */
const instagramPages: string[][] = []
const fetchPostsPage = jest.fn(async (_account: unknown, { cursor }: { cursor?: string }) => {
  const page = cursor ? Number(cursor) : 0
  return {
    posts: (instagramPages[page] ?? []).map((platformPostId) => ({ id: '', platformPostId, text: 'a post', publishedAt: new Date(), mediaType: 'image' })),
    nextCursor: page + 1 < instagramPages.length ? String(page + 1) : undefined,
  }
})
jest.mock('@/lib/platforms/common/post-fetchers', () => ({
  getRefreshFn: async () => undefined,
  getFetcher: async (platform: string) => (platform === 'instagram' ? { fetchHistoricalPosts, fetchPostsPage } : { fetchHistoricalPosts }),
}))
const mockInstagram = { listComments: jest.fn(), replyToComment: jest.fn() }
jest.mock('@/lib/platforms/instagram/comments', () => ({ get instagramComments() { return mockInstagram } }))
const mockMastodon = { listComments: jest.fn(), replyToComment: jest.fn() }
jest.mock('@/lib/platforms/mastodon/comments', () => ({ get mastodonComments() { return mockMastodon } }))
const mockThreads = { listComments: jest.fn(), replyToComment: jest.fn() }
jest.mock('@/lib/platforms/threads/comments', () => ({ get threadsComments() { return mockThreads } }))
const mockX = { listComments: jest.fn(), replyToComment: jest.fn() }
jest.mock('@/lib/platforms/x/comments', () => ({ X_COMMENTS_CACHE_TTL_MS: 600_000, get xComments() { return mockX } }))

import { SKIP_ACCOUNT_NEXT_STEP, listPostComments, replyToPostComment } from '@/lib/comments/service'
import { commentsPostRefFrom } from '@/lib/comments/post-ref'

const actor = { actorId: 'u1', workspaceId: 'ws1' }
const comment = (id: string) => ({ id, parentId: null, author: { name: 'A', handle: '@a', avatarUrl: null }, text: 'hi', createdAt: null, canReply: true })
const account = (platform: string, extra: Record<string, unknown> = {}) => ({
  platform,
  workspaceId: 'ws1',
  ownerId: 'owner1',
  accountType: 'personal',
  isActive: true,
  accessToken: 't',
  maxCharacters: 500,
  ...extra,
})

beforeEach(() => {
  for (const key of Object.keys(docs)) delete docs[key]
  docs.workspaces = { ws1: { ownerId: 'owner1' } }
  docs.social_accounts = {
    accMasto: account('mastodon'),
    accThreads: account('threads'),
    accX: account('x', { maxCharacters: 280 }),
    accOther: account('mastodon', { workspaceId: 'ws2' }),
  }
  for (const key of Object.keys(ownPosts)) delete ownPosts[key]
  ownPosts.mastodon = [{ platformPostId: '111', permalink: 'https://mastodon.social/@me/111' }, { platformPostId: '222' }]
  ownPosts.threads = [{ platformPostId: 'th9', permalink: 'https://www.threads.net/@me/post/ABC' }]
  ownPosts.x = [{ platformPostId: '1849' }]
  members.clear()
  members.add('u1:ws1')
  freeOwners.clear()
  captured.length = 0
  writes.length = 0
  fetchHistoricalPosts.mockClear()
  fetchPostsPage.mockClear()
  instagramPages.length = 0
  for (const m of [mockMastodon, mockThreads, mockX, mockInstagram]) {
    m.listComments.mockReset()
    m.replyToComment.mockReset()
  }
})

describe('reading the comments on an outside post', () => {
  it("reads the account's posts again when that connection drops (#504)", async () => {
    fetchHistoricalPosts.mockRejectedValueOnce(
      Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) }),
    )
    mockMastodon.listComments.mockResolvedValue({ comments: [comment('c1')], nextCursor: null })
    expect(await listPostComments({ accountId: 'accMasto', platformPostId: '222' }, actor)).toMatchObject({ ok: true, platformPostId: '222' })
    expect(fetchHistoricalPosts).toHaveBeenCalledTimes(2)
  })

  it('reads them by the id fetch_platform_posts gave, and says replies are open', async () => {
    mockMastodon.listComments.mockResolvedValue({ comments: [comment('c1')], nextCursor: null })
    const out = await listPostComments({ accountId: 'accMasto', platformPostId: '222' }, actor)
    expect(out).toMatchObject({
      ok: true,
      postId: null,
      platformPostId: '222',
      platform: 'mastodon',
      accountId: 'accMasto',
      reply: { allowed: true, topLevel: true },
      moderation: { allowed: false },
    })
    expect(mockMastodon.listComments.mock.calls[0][1]).toBe('222')
    expect(captured).toContainEqual({ event: 'post_comments_viewed', props: expect.objectContaining({ platform: 'mastodon', account_post: true }) })
  })

  it("takes the post's permalink in place of its id", async () => {
    mockThreads.listComments.mockResolvedValue({ comments: [], nextCursor: null })
    const out = await listPostComments({ accountId: 'accThreads', platformPostId: 'https://www.threads.net/@me/post/ABC/?x=1' }, actor)
    expect(out).toMatchObject({ ok: true, platformPostId: 'th9' })
    expect(mockThreads.listComments.mock.calls[0][1]).toBe('th9')
  })

  it('a network that reads but cannot reply reads, and refuses the reply before any send', async () => {
    mockThreads.listComments.mockResolvedValue({ comments: [comment('c1')], nextCursor: null })
    const read = await listPostComments({ accountId: 'accThreads', platformPostId: 'th9' }, actor)
    expect(read).toMatchObject({ ok: true, reply: { allowed: false, reason: 'meta_reply_permission' } })
    if (!read.ok) throw new Error('refused')
    expect(read.comments[0].canReply).toBe(false)

    const reply = await replyToPostComment({ accountId: 'accThreads', platformPostId: 'th9' }, 'c1', 'thanks', actor)
    expect(reply).toMatchObject({ ok: false, code: 'comments_unsupported', reason: 'meta_reply_permission' })
    expect(mockThreads.replyToComment).not.toHaveBeenCalled()
  })

  it("refuses a post that is not one of the account's own, before reading its comments", async () => {
    const out = await listPostComments({ accountId: 'accMasto', platformPostId: '999' }, actor)
    expect(out).toMatchObject({ ok: false, code: 'not_own_post', status: 404 })
    expect(mockMastodon.listComments).not.toHaveBeenCalled()
    expect(captured).toContainEqual({ event: 'comments_refused', props: expect.objectContaining({ code: 'not_own_post', account_post: true }) })
    // Another person's permalink is not one either.
    expect(await listPostComments({ accountId: 'accMasto', platformPostId: 'https://mastodon.social/@someone/111' }, actor)).toMatchObject({ code: 'not_own_post' })
  })

  it('answers account_not_found for an unknown account, one in another workspace, or for a non-member', async () => {
    const other = await listPostComments({ accountId: 'accOther', platformPostId: '111' }, actor)
    expect(other).toMatchObject({ ok: false, code: 'account_not_found', status: 404 })
    // The id that is wrong is the account's, and the refusal says where the right ones are.
    expect(other).toMatchObject({ nextStep: expect.stringContaining('list_social_accounts') })
    expect(await listPostComments({ accountId: 'accMissing', platformPostId: '111' }, actor)).toMatchObject({ code: 'account_not_found' })
    members.clear()
    expect(await listPostComments({ accountId: 'accMasto', platformPostId: '111' }, actor)).toMatchObject({ code: 'account_not_found' })
    expect(await listPostComments({ accountId: 'not/an/id', platformPostId: '111' }, actor)).toMatchObject({ code: 'account_not_found' })
    expect(fetchHistoricalPosts).not.toHaveBeenCalled()
    // A wrong id is not someone the feature turned away.
    expect(captured.filter((c) => c.event === 'comments_refused')).toEqual([])
  })

  it('keeps the plan rule: a Free owner is offered the upgrade, and nothing is read', async () => {
    freeOwners.add('owner1')
    expect(await listPostComments({ accountId: 'accMasto', platformPostId: '111' }, actor)).toMatchObject({ code: 'comments_requires_upgrade', status: 402 })
    expect(fetchHistoricalPosts).not.toHaveBeenCalled()
  })

  it('keeps the network rule: one that shares no comments refuses without reading its posts', async () => {
    docs.social_accounts.accTik = account('tiktok')
    expect(await listPostComments({ accountId: 'accTik', platformPostId: 'v1' }, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'no_comments_api' })
    expect(fetchHistoricalPosts).not.toHaveBeenCalled()
  })

  // A comment sweep asked TikTok and Pinterest post by post, refused each time within seconds (#3420).
  it('a network that never shares comments says so for the whole account, and to skip its posts', async () => {
    docs.social_accounts.accTik = account('tiktok')
    const refusal = await listPostComments({ accountId: 'accTik', platformPostId: 'v1' }, actor)
    expect(refusal).toMatchObject({ code: 'comments_unsupported', reason: 'no_comments_api', nextStep: SKIP_ACCOUNT_NEXT_STEP })
    expect(refusal.ok === false && refusal.message).toMatch(/no post on it has comments/)
    expect(SKIP_ACCOUNT_NEXT_STEP).toMatch(/skip all of its posts/)
  })

  it('asks for a reconnect when the account cannot read, without reading', async () => {
    docs.social_accounts.accMasto = account('mastodon', { tokenHealthStatus: 'needs_reconnection' })
    expect(await listPostComments({ accountId: 'accMasto', platformPostId: '111' }, actor)).toMatchObject({ code: 'reconnect_for_comments' })
    expect(fetchHistoricalPosts).not.toHaveBeenCalled()
  })

  it("X: finds the post in the account's kept read, spending no X read, and caches the comments under the account", async () => {
    docs.account_draft_posts = {
      accX: { posts: [{ id: '1849', text: 'kept' }], requested: 10, fetchedAt: Date.now() },
    }
    mockX.listComments.mockResolvedValue({ comments: [comment('r1')], nextCursor: null })
    const out = await listPostComments({ accountId: 'accX', platformPostId: '1849' }, actor)
    expect(out).toMatchObject({ ok: true, platformPostId: '1849' })
    expect(fetchHistoricalPosts).not.toHaveBeenCalled()
    const cacheWrite = writes.find((w) => w.collection === 'comment_cache')
    expect(cacheWrite?.id).toMatch(/^acct_accX_[0-9a-f]{40}$/)

    // The second read is served from that cache.
    const again = await listPostComments({ accountId: 'accX', platformPostId: '1849' }, actor)
    expect(again).toMatchObject({ ok: true, cachedAt: expect.any(String) })
    expect(mockX.listComments).toHaveBeenCalledTimes(1)
  })

  it('Instagram: pages back to find an older post, and stops after 100', async () => {
    docs.social_accounts.accIg = account('instagram', { loginType: 'instagram' })
    for (let p = 0; p < 6; p++) instagramPages.push(Array.from({ length: 25 }, (_, i) => `ig${p * 25 + i}`))
    mockInstagram.listComments.mockResolvedValue({ comments: [], nextCursor: null })
    expect(await listPostComments({ accountId: 'accIg', platformPostId: 'ig60' }, actor)).toMatchObject({ ok: true, platformPostId: 'ig60' })
    expect(fetchPostsPage).toHaveBeenCalledTimes(3)

    fetchPostsPage.mockClear()
    const old = await listPostComments({ accountId: 'accIg', platformPostId: 'ig120' }, actor)
    expect(old).toMatchObject({ ok: false, code: 'not_own_post' })
    expect(old.ok === false && old.message).toContain('100 newest')
    expect(fetchPostsPage).toHaveBeenCalledTimes(4)
  })

  it('X: a kept read from before posts carried their id is read again, once', async () => {
    docs.account_draft_posts = { accX: { posts: [{ id: '', text: 'old' }], requested: 25, fetchedAt: Date.now() } }
    mockX.listComments.mockResolvedValue({ comments: [], nextCursor: null })
    expect(await listPostComments({ accountId: 'accX', platformPostId: '1849' }, actor)).toMatchObject({ ok: true })
    expect(fetchHistoricalPosts).toHaveBeenCalledTimes(1)
  })
})

describe('replying on an outside post', () => {
  it('replies to a comment as the account, and to the post itself', async () => {
    mockMastodon.replyToComment.mockResolvedValue(comment('new'))
    const out = await replyToPostComment({ accountId: 'accMasto', platformPostId: '111' }, 'c1', '@a thanks', actor)
    expect(out).toMatchObject({ ok: true, postId: null, platformPostId: '111', platform: 'mastodon', comment: { id: 'new', canReply: true } })
    expect(mockMastodon.replyToComment.mock.calls[0].slice(1)).toEqual(['111', 'c1', '@a thanks'])
    expect(captured).toContainEqual({ event: 'comment_replied', props: expect.objectContaining({ account_post: true, is_top_level: false }) })

    await replyToPostComment({ accountId: 'accMasto', platformPostId: '111' }, null, 'More here', actor)
    expect(mockMastodon.replyToComment.mock.calls[1].slice(1)).toEqual(['111', null, 'More here'])
  })

  it("refuses a reply on a post that is not the account's own, and sends nothing", async () => {
    const out = await replyToPostComment({ accountId: 'accMasto', platformPostId: '999' }, 'c1', 'hi', actor)
    expect(out).toMatchObject({ ok: false, code: 'not_own_post' })
    expect(mockMastodon.replyToComment).not.toHaveBeenCalled()
  })

  it("holds the reply to the network's character limit", async () => {
    const out = await replyToPostComment({ accountId: 'accX', platformPostId: '1849' }, 'r1', 'x'.repeat(281), actor)
    expect(out).toMatchObject({ ok: false, code: 'invalid_text' })
    expect(mockX.replyToComment).not.toHaveBeenCalled()
  })

  it('X: a reply clears the cached comments of that post', async () => {
    docs.account_draft_posts = { accX: { posts: [{ id: '1849', text: 'kept' }], requested: 10, fetchedAt: Date.now() } }
    mockX.replyToComment.mockResolvedValue(comment('new'))
    expect(await replyToPostComment({ accountId: 'accX', platformPostId: '1849' }, 'r1', 'thanks', actor)).toMatchObject({ ok: true })
    expect(writes).toContainEqual({ collection: 'comment_cache', id: expect.stringMatching(/^acct_accX_/), op: 'delete' })
  })
})

describe('commentsPostRefFrom', () => {
  it('takes a post id, or an account and a network id, and never both', () => {
    expect(commentsPostRefFrom({ postId: 'p1' })).toBe('p1')
    expect(commentsPostRefFrom({ accountId: 'a1', platformPostId: '111' })).toEqual({ accountId: 'a1', platformPostId: '111' })
    expect(commentsPostRefFrom({ postId: 'p1', accountId: 'a1', platformPostId: '111' })).toBeNull()
    expect(commentsPostRefFrom({ accountId: 'a1' })).toBeNull()
    expect(commentsPostRefFrom({})).toBeNull()
  })
})
