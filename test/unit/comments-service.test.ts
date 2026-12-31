/**
 * `listPostComments` / `replyToPostComment`: the refusals every surface
 * shares, the character limit, and that a network's refusal is a counted
 * product outcome rather than a throw.
 */
const docs: Record<string, Record<string, Record<string, unknown>>> = {
  posts: {},
  social_accounts: {},
  workspaces: { ws1: { ownerId: 'owner1' } },
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({ id, exists: id in (docs[name] ?? {}), data: () => docs[name]?.[id] }),
        update: jest.fn(),
      }),
    }),
  }),
}))
const members = new Set<string>()
/** Members whose role does not hold `send_post`. */
const nonSenders = new Set<string>()
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: async (uid: string, wid: string) => members.has(`${uid}:${wid}`),
  canInWorkspace: async (uid: string, wid: string, action: string) =>
    members.has(`${uid}:${wid}`) && !(action === 'send_post' && nonSenders.has(`${uid}:${wid}`)),
}))
const captured: Array<{ event: string; props: Record<string, unknown> }> = []
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props: Record<string, unknown>) => {
    captured.push({ event, props })
  },
}))
/** Workspace owners on Free under the plans model: no comments. */
const freeOwners = new Set<string>()
jest.mock('@/lib/billing/analytics-access', () => ({
  ownerHasComments: async (ownerId: string | undefined) => !ownerId || !freeOwners.has(ownerId),
}))
const mockMastodon = { listComments: jest.fn(), replyToComment: jest.fn() }
jest.mock('@/lib/platforms/mastodon/comments', () => ({ get mastodonComments() { return mockMastodon } }))

import { SKIP_ACCOUNT_NEXT_STEP, listPostComments, replyToPostComment } from '@/lib/comments/service'
import { CommentsPlatformError } from '@/lib/comments/types'

const POST_ID = 'post0000000000000001'
const actor = { actorId: 'u1' }

function seed(post: Record<string, unknown>, account: Record<string, unknown> = {}) {
  docs.posts = {
    [POST_ID]: {
      workspaceId: 'ws1',
      platform: 'mastodon',
      accountId: 'acc1',
      status: 'published',
      platformStatus: { mastodon: { status: 'success', postId: '555' } },
      ...post,
    },
  }
  docs.social_accounts = { acc1: { platform: 'mastodon', accountType: 'personal', isActive: true, maxCharacters: 500, ...account } }
}

const comment = (id: string) => ({ id, parentId: '555', author: { name: 'A', handle: '@a', avatarUrl: null }, text: 'hi', createdAt: null, canReply: true, replies: [] })

beforeEach(() => {
  members.clear()
  members.add('u1:ws1')
  nonSenders.clear()
  freeOwners.clear()
  captured.length = 0
  mockMastodon.listComments.mockReset()
  mockMastodon.replyToComment.mockReset()
  seed({})
})

describe('the plan', () => {
  it('refuses reading and replying when the workspace owner is on Free, before any network call', async () => {
    freeOwners.add('owner1')
    const read = await listPostComments(POST_ID, actor)
    expect(read).toMatchObject({ ok: false, code: 'comments_requires_upgrade', status: 402 })
    expect(read.ok === false && read.upgradeUrl).toContain('/workspace/ws1/settings?section=billing&plan=pro&reason=comments')
    const reply = await replyToPostComment(POST_ID, 'c1', 'thanks', actor)
    expect(reply).toMatchObject({ ok: false, code: 'comments_requires_upgrade', status: 402 })
    expect(mockMastodon.listComments).not.toHaveBeenCalled()
    expect(mockMastodon.replyToComment).not.toHaveBeenCalled()
  })

  it('a Free owner on a network that shares no comments hears comments_unsupported, not an upgrade (#3325)', async () => {
    freeOwners.add('owner1')
    seed({ platform: 'tiktok', platformStatus: { tiktok: { status: 'success', postId: 'v1' } } }, { platform: 'tiktok' })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'no_comments_api', status: 409 })
    expect(await replyToPostComment(POST_ID, null, 'hi', actor)).toMatchObject({ code: 'comments_unsupported', reason: 'no_comments_api' })
    seed({ platform: 'pinterest', platformStatus: { pinterest: { status: 'success', postId: 'p' } } }, { platform: 'pinterest' })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'no_comments_api' })
    seed({ platform: 'linkedin', platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:1' } } }, { platform: 'linkedin', accountType: 'personal' })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'linkedin_personal' })
    seed({ platform: 'youtube', platformStatus: { youtube: { status: 'success', postId: 'vid' } } }, { platform: 'youtube' })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'youtube_comments_scope' })
    expect(captured.at(-1)).toMatchObject({ event: 'comments_refused', props: { code: 'comments_unsupported', platform: 'youtube' } })
  })

  // #3420: an AI sweeping comments asked every TikTok and Pinterest post in turn.
  it('a network or account that never shares comments tells the AI to skip all of its posts', async () => {
    const skip = { nextStep: SKIP_ACCOUNT_NEXT_STEP }
    for (const platform of ['tiktok', 'pinterest', 'google_business', 'slack', 'discord', 'telegram']) {
      seed({ platform, platformStatus: { [platform]: { status: 'success', postId: 'p' } } }, { platform })
      expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', ...skip })
    }
    seed({ platform: 'linkedin', platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:1' } } }, { platform: 'linkedin', accountType: 'personal' })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ reason: 'linkedin_personal', ...skip })
    // YouTube's refusal is a permission gated to the allow-listed accounts, not the network: no skip-forever.
    seed({ platform: 'youtube', platformStatus: { youtube: { status: 'success', postId: 'vid' } } }, { platform: 'youtube' })
    expect(await listPostComments(POST_ID, actor)).not.toHaveProperty('nextStep')
  })

  it('a Free owner keeps the upgrade where a paid plan reads, and hears read-only where it cannot reply', async () => {
    freeOwners.add('owner1')
    seed({ platform: 'linkedin', platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:1' } } }, { platform: 'linkedin', accountType: 'organization' })
    const page = await listPostComments(POST_ID, actor)
    expect(page).toMatchObject({ code: 'comments_requires_upgrade' })
    expect(page).not.toHaveProperty('readOnly')
    seed({ platform: 'threads', platformStatus: { threads: { status: 'success', postId: 't1' } } }, { platform: 'threads' })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_requires_upgrade', readOnly: true })
    expect(await replyToPostComment(POST_ID, 'c1', 'hi', actor)).toMatchObject({ code: 'comments_unsupported', reason: 'meta_reply_permission' })
  })

  it('answers post_not_found, not the plan, to someone outside the workspace', async () => {
    freeOwners.add('owner1')
    expect(await listPostComments(POST_ID, { actorId: 'stranger' })).toMatchObject({ code: 'post_not_found' })
  })
})

describe('listPostComments', () => {
  it('reads through the adapter, caps at the limit, and counts the view', async () => {
    mockMastodon.listComments.mockResolvedValue({ comments: [comment('1'), comment('2'), comment('3')], nextCursor: null })
    const out = await listPostComments(POST_ID, actor, { limit: 2 })
    expect(out).toMatchObject({ ok: true, platform: 'mastodon', accountId: 'acc1', reply: { allowed: true, topLevel: true } })
    if (!out.ok) throw new Error('refused')
    expect(out.comments.map((c) => c.id)).toEqual(['1', '2'])
    expect(mockMastodon.listComments.mock.calls[0][1]).toBe('555')
    expect(captured).toEqual([{ event: 'post_comments_viewed', props: expect.objectContaining({ platform: 'mastodon', comment_count: 2 }) }])
  })

  it('answers post_not_found for a non-member, a deleted post, another workspace, or a bad id', async () => {
    members.clear()
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ ok: false, code: 'post_not_found', status: 404 })
    members.add('u1:ws1')
    expect(await listPostComments(POST_ID, { actorId: 'u1', workspaceId: 'other' })).toMatchObject({ code: 'post_not_found' })
    expect(await listPostComments('not/an/id', actor)).toMatchObject({ code: 'post_not_found' })
    seed({ deletedAt: new Date() })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'post_not_found' })
  })

  it('answers not_published for a draft or a failed post', async () => {
    seed({ status: 'draft', platformStatus: {} })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'not_published', status: 409 })
    seed({ platformStatus: { mastodon: { status: 'failed' } } })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'not_published' })
  })

  it('answers comments_unsupported with the reason, without calling any network', async () => {
    seed({ platform: 'tiktok', platformStatus: { tiktok: { status: 'success', postId: 'v1' } } }, { platform: 'tiktok' })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'no_comments_api', status: 409 })
    seed({ platform: 'linkedin', platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:1' } } }, { platform: 'linkedin', accountType: 'personal' })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'linkedin_personal' })
    seed({ platform: 'discord', platformStatus: { discord: { status: 'success', postId: '1' } } }, { platform: 'discord' })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'discord_webhook' })
  })

  it('a Facebook or Instagram story has no comments: comments_unsupported, whatever the plan, with no network call (#3387)', async () => {
    const fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
    for (const platform of ['facebook', 'instagram']) {
      seed(
        { platform, platformStatus: { [platform]: { status: 'success', postId: 'story1' } }, platformMetadata: { acc1: { publishType: 'story' } } },
        { platform, accessToken: 'tok', accountType: 'page' },
      )
      expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'story', status: 409 })
      expect(await replyToPostComment(POST_ID, null, 'hi', actor)).toMatchObject({ code: 'comments_unsupported', reason: 'story' })
      freeOwners.add('owner1')
      expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'comments_unsupported', reason: 'story' })
      freeOwners.clear()
    }
    expect(fetchMock).not.toHaveBeenCalled()
    expect(captured.filter((c) => c.event === 'comments_platform_refused')).toEqual([])
  })

  it('counts every turn-away as comments_refused, but not a wrong id or an empty reply', async () => {
    seed({ platform: 'discord', platformStatus: { discord: { status: 'success', postId: '1' } } }, { platform: 'discord' })
    await listPostComments(POST_ID, actor)
    expect(captured).toEqual([{
      event: 'comments_refused',
      props: { action: 'read', code: 'comments_unsupported', reason: 'discord_webhook', platform: 'discord', workspace_id: 'ws1' },
    }])
    captured.length = 0
    await listPostComments('nope', actor)
    await replyToPostComment(POST_ID, '1', '   ', actor)
    expect(captured).toEqual([])
  })

  it('answers reconnect_for_comments for an account marked for reconnection, account_inactive for a removed one', async () => {
    seed({}, { isActive: false })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({
      code: 'reconnect_for_comments',
      reconnect: { platform: 'mastodon', accountId: 'acc1' },
    })
    docs.social_accounts = {}
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'account_inactive' })
  })

  it("turns the network's refusal into a code and a product event, never a throw", async () => {
    mockMastodon.listComments.mockRejectedValue(new CommentsPlatformError('mastodon', 'auth', 401, 'revoked'))
    // It names the account, so the MCP routes can sign its reconnect link (#3543).
    expect(await listPostComments(POST_ID, actor)).toMatchObject({
      code: 'reconnect_for_comments',
      reconnect: { platform: 'mastodon', accountId: 'acc1' },
    })
    mockMastodon.listComments.mockRejectedValue(new CommentsPlatformError('mastodon', 'unavailable', 503, 'down'))
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'platform_error', status: 502 })
    expect(captured.map((c) => c.event)).toEqual(['comments_platform_refused', 'comments_refused', 'comments_platform_refused', 'comments_refused'])
    expect(captured[0].props).toMatchObject({ action: 'list', kind: 'auth', platform_status: 401 })
    expect(captured[3].props).toMatchObject({ action: 'read', code: 'platform_error', platform: 'mastodon' })
  })

  it('rethrows a failure in our own code', async () => {
    mockMastodon.listComments.mockRejectedValue(new TypeError('cannot read x of undefined'))
    await expect(listPostComments(POST_ID, actor)).rejects.toThrow(TypeError)
    expect(mockMastodon.listComments).toHaveBeenCalledTimes(1)
  })

  describe('a dropped connection (#504)', () => {
    const dropped = () =>
      Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) })

    it('reads again once, and answers the comments with no refusal counted', async () => {
      mockMastodon.listComments.mockRejectedValueOnce(dropped()).mockResolvedValueOnce({ comments: [comment('1')], nextCursor: null })
      expect(await listPostComments(POST_ID, actor)).toMatchObject({ ok: true, comments: [{ id: '1' }] })
      expect(mockMastodon.listComments).toHaveBeenCalledTimes(2)
      expect(captured.map((c) => c.event)).toEqual(['post_comments_viewed'])
    })

    it('that drops twice answers platform_error, not a throw', async () => {
      mockMastodon.listComments.mockImplementation(async () => { throw dropped() })
      expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'platform_error', status: 502 })
      expect(mockMastodon.listComments).toHaveBeenCalledTimes(2)
      expect(captured[0]).toMatchObject({ event: 'comments_platform_refused', props: { action: 'list', kind: 'unavailable' } })
    })

    it('is the only failure read again: a refusal and a timeout are not', async () => {
      // An adapter wraps a failed token refresh in its own error, whose text can still say `fetch failed`.
      mockMastodon.listComments.mockRejectedValueOnce(new CommentsPlatformError('mastodon', 'unavailable', 503, 'fetch failed'))
      expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'platform_error' })
      mockMastodon.listComments.mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))
      expect(await listPostComments(POST_ID, actor)).toMatchObject({ code: 'platform_error' })
      expect(mockMastodon.listComments).toHaveBeenCalledTimes(2)
    })

    it('never sends a reply again', async () => {
      mockMastodon.replyToComment.mockImplementation(async () => { throw dropped() })
      await expect(replyToPostComment(POST_ID, '1', 'thanks', actor)).rejects.toThrow('fetch failed')
      expect(mockMastodon.replyToComment).toHaveBeenCalledTimes(1)
    })
  })

  it('YouTube says comments are unavailable without force-ssl, without calling it or asking for a reconnect (#2770)', async () => {
    seed({ platform: 'youtube', platformStatus: { youtube: { status: 'success', postId: 'vid' } } }, { platform: 'youtube' })
    const fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
    docs.social_accounts.acc1.accessToken = 'yt'
    const read = await listPostComments(POST_ID, actor)
    expect(read).toMatchObject({ code: 'comments_unsupported', reason: 'youtube_comments_scope' })
    expect(read).not.toHaveProperty('reauthUrl')
    expect(await replyToPostComment(POST_ID, 'c1', 'hi', actor)).toMatchObject({ code: 'comments_unsupported', reason: 'youtube_comments_scope' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('YouTube replies for an allow-listed account (YOUTUBE_REPLIES_LIVE off); a missing scope asks for a reconnect', async () => {
    seed({ platform: 'youtube', platformStatus: { youtube: { status: 'success', postId: 'vid' } } }, { platform: 'youtube', ownerId: 'TestUid010000000000000000000', accessToken: 'yt' })
    const fetchMock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }))
    global.fetch = fetchMock as unknown as typeof fetch
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ ok: true, reply: { allowed: true, topLevel: true } })
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { errors: [{ reason: 'insufficientPermissions' }] } }), { status: 403 }))
    expect(await replyToPostComment(POST_ID, 'c1', 'hi', actor)).toMatchObject({
      code: 'reconnect_for_comments',
      scopes: ['https://www.googleapis.com/auth/youtube.force-ssl'],
    })
    expect(captured.at(-2)).toMatchObject({ event: 'comments_platform_refused', props: { platform: 'youtube', action: 'reply', kind: 'permission' } })
  })
})

describe('replyToPostComment', () => {
  it('sends the trimmed text and counts the reply', async () => {
    mockMastodon.replyToComment.mockResolvedValue({ ...comment('9'), isOwn: true })
    const out = await replyToPostComment(POST_ID, '1', '  thanks!  ', actor)
    expect(out).toMatchObject({ ok: true, comment: { id: '9', canReply: true } })
    expect(mockMastodon.replyToComment.mock.calls[0].slice(1)).toEqual(['555', '1', 'thanks!'])
    expect(captured).toEqual([{ event: 'comment_replied', props: expect.objectContaining({ platform: 'mastodon', is_top_level: false }) }])
  })

  it('a member whose role cannot send reads the comments but cannot reply', async () => {
    nonSenders.add('u1:ws1')
    mockMastodon.listComments.mockResolvedValue({ comments: [comment('1')], nextCursor: null })
    expect(await listPostComments(POST_ID, actor)).toMatchObject({ ok: true })
    expect(await replyToPostComment(POST_ID, '1', 'thanks', actor)).toMatchObject({ ok: false, code: 'post_not_found' })
    expect(mockMastodon.replyToComment).not.toHaveBeenCalled()
  })

  it('refuses an empty reply and one over the network limit before calling it', async () => {
    expect(await replyToPostComment(POST_ID, '1', '   ', actor)).toMatchObject({ code: 'invalid_text', status: 400 })
    expect(await replyToPostComment(POST_ID, '1', 'x'.repeat(501), actor)).toMatchObject({ code: 'invalid_text' })
    seed({}, { maxCharacters: 1000 })
    mockMastodon.replyToComment.mockResolvedValue(comment('9'))
    expect(await replyToPostComment(POST_ID, '1', 'x'.repeat(501), actor)).toMatchObject({ ok: true })
    expect(mockMastodon.replyToComment).toHaveBeenCalledTimes(1)
  })

  it('refuses a reply on a network that shares no comments', async () => {
    seed({ platform: 'pinterest', platformStatus: { pinterest: { status: 'success', postId: 'p' } } }, { platform: 'pinterest' })
    expect(await replyToPostComment(POST_ID, null, 'hi', actor)).toMatchObject({ code: 'comments_unsupported', reason: 'no_comments_api' })
  })

  it("a network's refusal of the reply is a code and an event", async () => {
    mockMastodon.replyToComment.mockRejectedValue(new CommentsPlatformError('mastodon', 'rejected', 422, 'Validation failed'))
    expect(await replyToPostComment(POST_ID, null, 'hi', actor)).toMatchObject({ code: 'platform_error' })
    expect(captured[0]).toMatchObject({ event: 'comments_platform_refused', props: { action: 'reply', kind: 'rejected' } })
  })
})
