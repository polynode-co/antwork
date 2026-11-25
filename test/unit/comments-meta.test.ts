/**
 * Instagram, Facebook and Threads comments: what each adapter asks the Graph
 * API for and how it maps the answer, the reply payloads (Threads' two steps
 * included), Meta's permission error as `reconnect_for_comments` with the
 * scopes, and the per-scope switch (`META_COMMENTS_APPROVED`) that keeps a
 * scope outside it to the allow-listed accounts.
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
  getAdminStorage: () => ({}),
}))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: async () => true, canInWorkspace: async () => true }))
const captured: Array<{ event: string; props: Record<string, unknown> }> = []
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props: Record<string, unknown>) => {
    captured.push({ event, props })
  },
}))
jest.mock('@/lib/platforms/instagram/token', () => ({ isInstagramTokenExpired: () => false, refreshInstagramToken: jest.fn() }))
jest.mock('@/lib/platforms/threads/token', () => ({ isThreadsTokenExpired: () => false, refreshThreadsToken: jest.fn() }))

import type { SocialAccount } from '@/types/database'
import { instagramComments } from '@/lib/platforms/instagram/comments'
import { facebookComments } from '@/lib/platforms/facebook/comments'
import { threadsComments } from '@/lib/platforms/threads/comments'
import { metaErrorKind } from '@/lib/platforms/common/meta-comments'
import { commentSupportFor } from '@/lib/comments/registry'
import { listPostComments, replyToPostComment } from '@/lib/comments/service'
import { isCommentsPlatformError } from '@/lib/comments/types'
import {
  FACEBOOK_COMMENTS_READ_SCOPES,
  FACEBOOK_COMMENTS_REPLY_SCOPES,
  FACEBOOK_COMMENTS_SCOPES,
  INSTAGRAM_COMMENTS_SCOPES,
  INSTAGRAM_UNIFIED_COMMENTS_SCOPES,
  META_COMMENTS_APPROVED,
  THREADS_COMMENTS_REPLY_SCOPES,
  THREADS_COMMENTS_SCOPES,
  metaCommentReplyPlatformsFor,
  metaCommentScopesToRequest,
} from '@/lib/socials/meta-comments-scopes'
import { facebookConnectScopes } from '@/lib/socials/facebook-scopes'
import { firstCommentCommenter } from '@/lib/comments/first-comment'
import { firstCommentAccessKey } from '@/lib/access/flags'

const REVIEWER = 'TestUid010000000000000000000'
const OUTSIDER = 'someExternalUser'

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const permissionError = (code = 10) =>
  json({ error: { message: '(#10) Application does not have permission for this action', type: 'OAuthException', code } }, 400)

const acct = (over: Partial<SocialAccount> & Record<string, unknown>) =>
  ({ id: 'acc1', ownerId: REVIEWER, accessToken: 'tok', isActive: true, accountName: 'me', accountHandle: '@me', ...over }) as unknown as SocialAccount

const ig = acct({ platform: 'instagram', accountId: '178', loginType: 'instagram_business_login' })
const fb = acct({ platform: 'facebook', accountId: 'page1', accountName: 'Acme Page', accountType: 'page' })
const th = acct({ platform: 'threads', accountId: 't1' })

async function thrown(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a throw')
}

const calledUrl = (i = 0) => new URL(String(fetchMock.mock.calls[i][0]))
const calledBody = (i = 0) => new URLSearchParams(String(fetchMock.mock.calls[i][1]?.body))

beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  captured.length = 0
  for (const k of Object.keys(store)) delete store[k]
})

describe('Meta Graph errors', () => {
  it('reads Meta codes, not only the status', () => {
    const body = (code: number, sub?: number) => JSON.stringify({ error: { message: 'x', code, error_subcode: sub } })
    expect(metaErrorKind(400, body(190))).toBe('auth')
    expect(metaErrorKind(400, body(10))).toBe('permission')
    expect(metaErrorKind(403, body(200))).toBe('permission')
    expect(metaErrorKind(400, body(4))).toBe('rate_limited')
    expect(metaErrorKind(400, body(100, 33))).toBe('not_found')
    expect(metaErrorKind(500, body(2))).toBe('unavailable')
    expect(metaErrorKind(400, body(100))).toBe('rejected')
    expect(metaErrorKind(400, 'Missing permission')).toBe('permission')
    expect(metaErrorKind(502, '<html>')).toBe('unavailable')
  })

  it("logs Meta's code on a refusal it cannot place, without the message (#3387)", async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce(json({ error: { message: 'Unsupported get request. Object 123', type: 'GraphMethodException', code: 100, error_subcode: 2018218 } }, 400))
    expect(await thrown(facebookComments.listComments(fb, 'page1_9', { limit: 20 }))).toMatchObject({ kind: 'rejected', status: 400 })
    const line = warn.mock.calls.map((c) => String(c[0])).find((l) => l.includes('Graph refusal'))
    expect(line).toBe('[comments] facebook Graph refusal: HTTP 400, code 100, subcode 2018218, type GraphMethodException')
    warn.mockRestore()
  })
})

describe('Instagram', () => {
  it('lists top-level comments with their replies, newest first, replies not answerable', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          { id: 'c1', text: 'love it', username: 'ana', timestamp: '2026-10-27T10:00:00+0000', like_count: 2, replies: { data: [{ id: 'r1', text: 'thanks', username: 'me', timestamp: '2026-10-27T11:00:00+0000' }] } },
          { id: 'c2', text: 'where?', username: 'bob', timestamp: '2026-10-27T12:00:00+0000' },
        ],
        paging: { cursors: { after: 'A1' }, next: 'https://next' },
      }),
    )
    const page = await instagramComments.listComments(ig, 'm1', { limit: 20 })
    const url = calledUrl()
    expect(url.origin + url.pathname).toBe('https://graph.instagram.com/v23.0/m1/comments')
    expect(url.searchParams.get('fields')).toBe(
      'id,text,username,from{id,username},timestamp,like_count,replies{id,text,username,from{id,username},timestamp,like_count}',
    )
    expect(url.searchParams.get('access_token')).toBe('tok')
    expect(page.nextCursor).toBe('A1')
    expect(page.comments.map((c) => c.id)).toEqual(['c2', 'c1'])
    const [, c1] = page.comments
    expect(c1).toMatchObject({ parentId: null, canReply: true, likeCount: 2, author: { name: 'ana', handle: '@ana' }, createdAt: '2026-10-27T10:00:00.000Z' })
    expect(c1.replies?.[0]).toMatchObject({ id: 'r1', parentId: 'c1', canReply: false, isOwn: true })
  })

  it("drops the account's own reply that Instagram repeats as a top-level comment, keeping its username", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          { id: 'r1', text: 'replying', username: 'me', timestamp: '2026-11-03T15:43:00+0000' },
          { id: 'c1', text: 'nice', username: 'ana', timestamp: '2026-11-03T15:41:00+0000', replies: { data: [{ id: 'r1', text: 'replying', timestamp: '2026-11-03T15:43:00+0000' }] } },
          { id: 'c2', text: 'hi', from: { id: '9', username: 'bob' }, timestamp: '2026-11-03T15:30:00+0000' },
        ],
      }),
    )
    const page = await instagramComments.listComments(ig, 'm1', { limit: 20 })
    expect(page.comments.map((c) => c.id)).toEqual(['c1', 'c2'])
    expect(page.comments[0].replies).toEqual([expect.objectContaining({ id: 'r1', author: expect.objectContaining({ name: 'me', handle: '@me' }), isOwn: true })])
    expect(page.comments[1].author).toMatchObject({ name: 'bob', handle: '@bob' })
  })

  it('replies to a comment on /replies and to the post on /comments', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'new1' })).mockResolvedValueOnce(json({ id: 'new2' }))
    const reply = await instagramComments.replyToComment!(ig, 'm1', 'c1', 'thank you')
    expect(calledUrl(0).pathname).toBe('/v23.0/c1/replies')
    expect(fetchMock.mock.calls[0][1].method).toBe('POST')
    expect(Object.fromEntries(calledBody(0))).toEqual({ message: 'thank you', access_token: 'tok' })
    expect(reply).toMatchObject({ id: 'new1', parentId: 'c1', text: 'thank you', isOwn: true })
    await instagramComments.replyToComment!(ig, 'm1', null, 'hello all')
    expect(calledUrl(1).pathname).toBe('/v23.0/m1/comments')
  })

  it('reads the old Facebook Login accounts from graph.facebook.com', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [] }))
    await instagramComments.listComments({ ...ig, loginType: 'facebook_login' } as SocialAccount, 'm1', { limit: 5 })
    expect(calledUrl().origin).toBe('https://graph.facebook.com')
  })

  it('a permission error carries the scope a reconnect grants', async () => {
    fetchMock.mockResolvedValueOnce(permissionError())
    const error = await thrown(instagramComments.listComments(ig, 'm1', { limit: 5 }))
    expect(isCommentsPlatformError(error) && error.kind).toBe('permission')
    expect(isCommentsPlatformError(error) && error.scopes).toEqual(INSTAGRAM_COMMENTS_SCOPES)
  })
})

describe('Facebook', () => {
  it('lists top-level comments with the page token, replies nested', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          {
            id: 'p_c1', message: 'great', from: { id: 'u9', name: 'Ana' }, created_time: '2026-10-27T10:00:00+0000', like_count: 1,
            permalink_url: 'https://facebook.com/c1',
            comments: { data: [{ id: 'p_r1', message: 'thanks', from: { id: 'page1', name: 'Acme Page' }, created_time: '2026-10-27T11:00:00+0000' }] },
          },
          { id: 'p_c2', message: 'no name shared', created_time: '2026-10-27T09:00:00+0000' },
        ],
      }),
    )
    const page = await facebookComments.listComments(fb, 'page1_post1', { limit: 20 })
    const url = calledUrl()
    expect(url.pathname).toBe('/v21.0/page1_post1/comments')
    expect(url.searchParams.get('filter')).toBe('toplevel')
    expect(url.searchParams.get('fields')).toContain('comments{id,message,from,created_time,like_count')
    expect(page.nextCursor).toBeNull()
    expect(page.comments[0]).toMatchObject({ id: 'p_c1', author: { name: 'Ana', handle: null }, canReply: true, url: 'https://facebook.com/c1' })
    expect(page.comments[0].replies?.[0]).toMatchObject({ id: 'p_r1', parentId: 'p_c1', canReply: false, isOwn: true })
    expect(page.comments[1].author.name).toBe('')
  })

  it('replies on the comment, or on the post itself', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'x1' })).mockResolvedValueOnce(json({ id: 'x2' }))
    const reply = await facebookComments.replyToComment!(fb, 'page1_post1', 'p_c1', 'thanks Ana')
    expect(calledUrl(0).pathname).toBe('/v21.0/p_c1/comments')
    expect(Object.fromEntries(calledBody(0))).toEqual({ message: 'thanks Ana', access_token: 'tok' })
    expect(reply).toMatchObject({ id: 'x1', parentId: 'p_c1', isOwn: true, author: { name: 'Acme Page' } })
    await facebookComments.replyToComment!(fb, 'page1_post1', null, 'hi')
    expect(calledUrl(1).pathname).toBe('/v21.0/page1_post1/comments')
  })

  it('#200 on a read is a missing permission naming the read scope', async () => {
    fetchMock.mockResolvedValueOnce(permissionError(200))
    const error = await thrown(facebookComments.listComments(fb, 'page1_post1', { limit: 5 }))
    expect(isCommentsPlatformError(error) && error.scopes).toEqual(['pages_read_user_content'])
  })

  it('#200 on a reply names the reply scope', async () => {
    fetchMock.mockResolvedValueOnce(permissionError(200))
    const error = await thrown(facebookComments.replyToComment!(fb, 'page1_post1', 'p_c1', 'x'))
    expect(isCommentsPlatformError(error) && error.scopes).toEqual(['pages_manage_engagement'])
  })
})

describe('Threads', () => {
  it('flattens the conversation into one nesting level by replied_to', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          { id: 'r3', text: 'deep', username: 'cat', timestamp: '2026-10-27T13:00:00+0000', replied_to: { id: 'r2' }, is_reply: true },
          { id: 'r2', text: 'yes', username: 'me', timestamp: '2026-10-27T12:00:00+0000', replied_to: { id: 'r1' }, is_reply: true },
          { id: 'r1', text: 'nice', username: 'ana', timestamp: '2026-10-27T10:00:00+0000', replied_to: { id: 'post1' }, is_reply: true, permalink: 'https://threads.net/p/r1' },
        ],
        paging: { cursors: { after: 'C' } },
      }),
    )
    const page = await threadsComments.listComments(th, 'post1', { limit: 20 })
    const url = calledUrl()
    expect(url.pathname).toBe('/v1.0/post1/conversation')
    expect(url.searchParams.get('fields')).toContain('replied_to')
    expect(page.nextCursor).toBeNull()
    expect(page.comments).toHaveLength(1)
    expect(page.comments[0]).toMatchObject({ id: 'r1', parentId: 'post1', url: 'https://threads.net/p/r1' })
    expect(page.comments[0].replies?.map((r) => [r.id, r.parentId, r.canReply])).toEqual([
      ['r2', 'r1', true],
      ['r3', 'r2', true],
    ])
    expect(page.comments[0].replies?.[0].isOwn).toBe(true)
  })

  it('replies in two steps: a TEXT container with reply_to_id, then threads_publish', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ id: 'cont1' }))
      .mockResolvedValueOnce(json({ status: 'FINISHED' }))
      .mockResolvedValueOnce(json({ id: 'pub1' }))
    const reply = await threadsComments.replyToComment!(th, 'post1', 'r1', 'thanks!')
    expect(calledUrl(0).pathname).toBe('/v1.0/me/threads')
    expect(Object.fromEntries(calledBody(0))).toEqual({ media_type: 'TEXT', text: 'thanks!', reply_to_id: 'r1', access_token: 'tok' })
    expect(calledUrl(1).pathname).toBe('/v1.0/cont1')
    expect(calledUrl(2).pathname).toBe('/v1.0/me/threads_publish')
    expect(Object.fromEntries(calledBody(2))).toEqual({ creation_id: 'cont1', access_token: 'tok' })
    expect(reply).toMatchObject({ id: 'pub1', parentId: 'r1', text: 'thanks!', isOwn: true })
  })

  it('a reply to the post itself answers the post id', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'cont1' })).mockResolvedValueOnce(json({ status: 'FINISHED' })).mockResolvedValueOnce(json({ id: 'pub1' }))
    await threadsComments.replyToComment!(th, 'post1', null, 'hi')
    expect(calledBody(0).get('reply_to_id')).toBe('post1')
  })

  it('a token without the reply scope is a permission error naming it', async () => {
    fetchMock.mockResolvedValueOnce(permissionError())
    const error = await thrown(threadsComments.replyToComment!(th, 'post1', 'r1', 'x'))
    expect(isCommentsPlatformError(error) && error.scopes).toEqual(['threads_manage_replies'])
  })

  it('a token without the read scope is a permission error naming it', async () => {
    fetchMock.mockResolvedValueOnce(permissionError())
    const error = await thrown(threadsComments.listComments(th, 'post1', { limit: 5 }))
    expect(isCommentsPlatformError(error) && error.scopes).toEqual(['threads_read_replies'])
  })
})

describe('META_COMMENTS_APPROVED, per permission', () => {
  it('asked of everyone: Instagram Login comments and the Facebook and Threads read scopes; not: both reply scopes and Unified Login comments', () => {
    for (const s of ['instagram_business_manage_comments', 'pages_read_user_content', 'threads_read_replies']) {
      expect(META_COMMENTS_APPROVED.has(s)).toBe(true)
    }
    for (const s of [...FACEBOOK_COMMENTS_REPLY_SCOPES, ...THREADS_COMMENTS_REPLY_SCOPES, ...INSTAGRAM_UNIFIED_COMMENTS_SCOPES]) {
      expect(META_COMMENTS_APPROVED.has(s)).toBe(false)
    }
  })

  it('a connect asks everyone for the switched-on scopes, and only the allow-listed accounts for the rest', () => {
    expect(metaCommentScopesToRequest(INSTAGRAM_COMMENTS_SCOPES, OUTSIDER)).toEqual(['instagram_business_manage_comments'])
    expect(metaCommentScopesToRequest(THREADS_COMMENTS_SCOPES, OUTSIDER)).toEqual(['threads_read_replies'])
    expect(metaCommentScopesToRequest(THREADS_COMMENTS_SCOPES, REVIEWER)).toEqual(['threads_read_replies', 'threads_manage_replies'])
    const outsider = facebookConnectScopes({ businessAccess: false, userId: OUTSIDER })
    expect(outsider).toContain('pages_read_user_content')
    expect(outsider).not.toContain('pages_manage_engagement')
    expect(facebookConnectScopes({ businessAccess: false, userId: REVIEWER })).toEqual(expect.arrayContaining([...FACEBOOK_COMMENTS_SCOPES]))
  })

  it('Instagram Login reads and replies for everyone', () => {
    for (const extra of [{}, { loginType: 'instagram_business_login' }]) {
      expect(commentSupportFor('instagram', { ownerId: OUTSIDER, ...extra } as SocialAccount)).toMatchObject({
        read: { ok: true },
        reply: { ok: true },
        topLevelReply: true,
        adapter: instagramComments,
      })
    }
  })

  it('Unified Login Instagram refuses reading and replying as not available yet, never "reconnect", whatever its grant (#3283)', () => {
    for (const grantedPermissions of [undefined, ['instagram_basic'], ['instagram_basic', 'instagram_manage_comments']]) {
      const support = commentSupportFor('instagram', { ownerId: OUTSIDER, loginType: 'unified_login', grantedPermissions } as unknown as SocialAccount)
      for (const ability of [support.read, support.reply]) {
        expect(ability).toMatchObject({ ok: false, reason: 'meta_comments_permission', scopes: ['instagram_manage_comments'] })
        expect(ability).not.toHaveProperty('reconnect')
        expect((ability as { message: string }).message).toMatch(/not available yet.*reconnecting the account will not help/)
      }
      expect(support).toMatchObject({ topLevelReply: false, adapter: null })
    }
  })

  it('the allow-listed accounts keep reading and replying on Unified Login Instagram', () => {
    expect(commentSupportFor('instagram', { ownerId: REVIEWER, loginType: 'unified_login' } as SocialAccount)).toMatchObject({
      read: { ok: true },
      reply: { ok: true },
      topLevelReply: true,
      adapter: instagramComments,
    })
  })

  it('first comments: Instagram Login posts one, Unified Login skips it with the reason', () => {
    expect(firstCommentCommenter('instagram', { ownerId: OUTSIDER, loginType: 'instagram_business_login' } as SocialAccount)).toEqual({ adapter: instagramComments })
    const skipped = firstCommentCommenter('instagram', { ownerId: OUTSIDER, loginType: 'unified_login' } as SocialAccount)
    expect(skipped).toEqual({ skip: expect.stringMatching(/Instagram comments through Antwork is not available yet/) })
    expect(firstCommentCommenter('instagram', { ownerId: REVIEWER, loginType: 'unified_login' } as SocialAccount)).toEqual({ adapter: instagramComments })
  })

  it('the composer looks a Unified Login Instagram account up by its own key', () => {
    expect(firstCommentAccessKey({ platform: 'instagram', loginType: 'unified_login' })).toBe('instagram:unified_login')
    expect(firstCommentAccessKey({ platform: 'Instagram', loginType: 'instagram_business_login' })).toBe('instagram')
    expect(firstCommentAccessKey({ platform: 'facebook', loginType: 'unified_login' })).toBe('facebook')
  })

  it('Facebook and Threads read for everyone; the reply is refused as not available yet, never "reconnect" or "coming soon"', () => {
    const cases: Array<[string, string[]]> = [
      ['facebook', ['pages_manage_engagement']],
      ['threads', ['threads_manage_replies']],
    ]
    for (const [platform, scopes] of cases) {
      const support = commentSupportFor(platform, { ownerId: OUTSIDER } as SocialAccount)
      expect(support.read).toEqual({ ok: true })
      expect(support.adapter).not.toBeNull()
      expect(support.topLevelReply).toBe(false)
      expect(support.reply).toMatchObject({ ok: false, reason: 'meta_reply_permission', scopes })
      expect(support.reply).not.toHaveProperty('reconnect')
      expect((support.reply as { message: string }).message).toMatch(/not available yet.*reconnecting the account will not help/)
    }
  })

  it('the allow-listed accounts still reply on Facebook and Threads', () => {
    for (const platform of ['facebook', 'threads']) {
      expect(commentSupportFor(platform, { ownerId: REVIEWER } as SocialAccount)).toMatchObject({ read: { ok: true }, reply: { ok: true }, topLevelReply: true })
    }
  })

  it('first comments open on Instagram Login for everyone; Unified Login Instagram, Facebook and Threads only for the allow-listed accounts', () => {
    expect(metaCommentReplyPlatformsFor(OUTSIDER)).toEqual(['instagram'])
    expect(metaCommentReplyPlatformsFor(REVIEWER)).toEqual(['instagram', 'instagram:unified_login', 'facebook', 'threads'])
  })

  it('an Instagram account whose recorded grant lacks the scope asks for a reconnect, whoever owns it', () => {
    for (const owner of [OUTSIDER, REVIEWER]) {
      const support = commentSupportFor('instagram', { ownerId: owner, grantedPermissions: ['instagram_business_basic'] } as unknown as SocialAccount)
      expect(support.read).toMatchObject({ ok: false, reconnect: true, scopes: ['instagram_business_manage_comments'] })
      expect(support.reply).toMatchObject({ ok: false, reconnect: true })
    }
    const granted = commentSupportFor('instagram', { ownerId: OUTSIDER, grantedPermissions: ['instagram_business_manage_comments'] } as unknown as SocialAccount)
    expect(granted.read.ok).toBe(true)
  })

  it('the connect routes ask through the per-scope switch', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFileSync } = require('fs') as typeof import('fs')
    expect(readFileSync('src/app/api/socials/instagram/connect/route.ts', 'utf8')).toContain('metaCommentScopesToRequest(INSTAGRAM_COMMENTS_SCOPES, userId)')
    expect(readFileSync('src/app/api/socials/threads/connect/route.ts', 'utf8')).toContain('metaCommentScopesToRequest(THREADS_COMMENTS_SCOPES, userId)')
    expect(readFileSync('src/lib/socials/facebook-connect-dialog.ts', 'utf8')).toContain('facebookConnectScopes({ businessAccess: claims.businessAccess, userId: claims.userId })')
  })
})

describe('through the service', () => {
  const POST = 'post0000000000000001'
  const seed = (platform: string, account: Doc) => {
    col('posts')[POST] = { workspaceId: 'ws1', platform, accountId: 'acc1', platformStatus: { [platform]: { status: 'success', postId: 'm1' } } }
    col('social_accounts').acc1 = { platform, isActive: true, accessToken: 'tok', accountName: 'me', accountHandle: '@me', maxCharacters: 2200, ...account }
  }

  // A Page connected before connect asked for pages_read_user_content never
  // granted it: the reconnect prompt, naming the one scope a reconnect grants.
  it("Meta's permission error is reconnect_for_comments with the read scope, counted", async () => {
    seed('facebook', { ownerId: OUTSIDER, accountId: 'page1' })
    fetchMock.mockResolvedValueOnce(permissionError())
    const out = await listPostComments(POST, { actorId: 'u1' })
    expect(out).toMatchObject({ ok: false, code: 'reconnect_for_comments', status: 409, scopes: [...FACEBOOK_COMMENTS_READ_SCOPES] })
    expect(captured).toEqual([
      { event: 'comments_platform_refused', props: expect.objectContaining({ platform: 'facebook', kind: 'permission' }) },
      { event: 'comments_refused', props: expect.objectContaining({ platform: 'facebook', code: 'reconnect_for_comments' }) },
    ])
  })

  it('a recorded Instagram grant without the scope refuses before calling Meta', async () => {
    seed('instagram', { ownerId: OUTSIDER, grantedPermissions: ['instagram_business_basic'] })
    expect(await listPostComments(POST, { actorId: 'u1' })).toMatchObject({ code: 'reconnect_for_comments', scopes: ['instagram_business_manage_comments'] })
    expect(await replyToPostComment(POST, 'c1', 'hi', { actorId: 'u1' })).toMatchObject({ code: 'reconnect_for_comments' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['threads', 'facebook'])('%s: anyone reads; a reply is refused with no call to Meta', async (platform) => {
    seed(platform, { ownerId: OUTSIDER, accountId: 'page1' })
    fetchMock.mockResolvedValueOnce(
      json(platform === 'threads'
        ? { data: [{ id: 'r1', text: 'nice', username: 'ana', timestamp: '2026-10-27T10:00:00+0000', replied_to: { id: 'm1' } }] }
        : { data: [{ id: 'c1', message: 'nice', from: { id: 'u9', name: 'Ana' }, created_time: '2026-10-27T10:00:00+0000' }] }),
    )
    const read = await listPostComments(POST, { actorId: 'u1' })
    expect(read).toMatchObject({ ok: true, reply: { allowed: false, topLevel: false, reason: 'meta_reply_permission' } })
    expect((read as { comments: Array<{ canReply: boolean }> }).comments).toEqual([expect.objectContaining({ canReply: false })])

    const refusal = await replyToPostComment(POST, 'c1', 'thanks', { actorId: 'u1' })
    expect(refusal).toMatchObject({ ok: false, code: 'comments_unsupported', status: 409, reason: 'meta_reply_permission' })
    // Agents re-polled a refusal every few hours: told, agent-facing, not to.
    expect(refusal).toMatchObject({ nextStep: expect.stringContaining("Don't check again until Antwork announces it") })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(captured.map((c) => [c.event, c.props.reason])).toEqual([
      ['post_comments_viewed', undefined],
      ['comments_refused', 'meta_reply_permission'],
    ])
  })

  it('Unified Login Instagram: reading and replying are refused with no call to Meta, told not to re-check', async () => {
    seed('instagram', { ownerId: OUTSIDER, loginType: 'unified_login', accountId: '1789', grantedPermissions: ['instagram_basic'] })
    const read = await listPostComments(POST, { actorId: 'u1' })
    expect(read).toMatchObject({ ok: false, code: 'comments_unsupported', status: 409, reason: 'meta_comments_permission', scopes: ['instagram_manage_comments'] })
    expect(read).toMatchObject({ nextStep: expect.stringContaining("Don't check again until Antwork announces it") })
    expect(await replyToPostComment(POST, 'c1', 'thanks', { actorId: 'u1' })).toMatchObject({ code: 'comments_unsupported', reason: 'meta_comments_permission' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('anyone reads and replies on Instagram, and the reply is counted', async () => {
    seed('instagram', { ownerId: OUTSIDER, loginType: 'instagram_business_login' })
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: 'c1', text: 'hey', username: 'ana', timestamp: '2026-10-27T10:00:00+0000' }] }))
    expect(await listPostComments(POST, { actorId: 'u1' })).toMatchObject({ ok: true, reply: { allowed: true, topLevel: true }, comments: [{ id: 'c1', canReply: true }] })
    fetchMock.mockResolvedValueOnce(json({ id: 'r9' }))
    expect(await replyToPostComment(POST, 'c1', 'thanks', { actorId: 'u1' })).toMatchObject({ ok: true, comment: { id: 'r9' } })
    expect(captured.map((c) => c.event)).toEqual(['post_comments_viewed', 'comment_replied'])
  })
})
