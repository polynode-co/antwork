/**
 * Hiding and unhiding comments (#3279): what the Threads and Facebook
 * adapters send, the hidden state they read back, the gate that keeps it to
 * the allow-listed accounts while `threads_manage_replies` and
 * `pages_manage_engagement` are outside `META_COMMENTS_APPROVED`, and the
 * engine's refusals. Plus Threads' who-can-reply setting, which goes out on
 * the post's container.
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
jest.mock('@/lib/platforms/threads/token', () => ({ isThreadsTokenExpired: () => false, refreshThreadsToken: jest.fn() }))

import type { SocialAccount } from '@/types/database'
import { facebookComments } from '@/lib/platforms/facebook/comments'
import { threadsComments } from '@/lib/platforms/threads/comments'
import { canModerateComments } from '@/lib/comments/moderation'
import { META_COMMENTS_APPROVED } from '@/lib/socials/meta-comments-scopes'
import { listPostComments, setPostCommentHidden } from '@/lib/comments/service'
import { isCommentsPlatformError } from '@/lib/comments/types'
import { THREADS_COMMENTS_REPLY_SCOPES } from '@/lib/socials/meta-comments-scopes'
import { replyControlFor, THREADS_REPLY_CONTROLS } from '@/lib/platforms/threads/reply-control'
import { carriedMetadata } from '@/lib/posts/editor-carried-metadata'

const REVIEWER = 'TestUid010000000000000000000'
const OUTSIDER = 'someExternalUser'

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const acct = (over: Partial<SocialAccount> & Record<string, unknown>) =>
  ({ id: 'acc1', ownerId: REVIEWER, accessToken: 'tok', isActive: true, accountName: 'me', accountHandle: '@me', ...over }) as unknown as SocialAccount
const fb = acct({ platform: 'facebook', accountId: 'page1', accountName: 'Acme Page', accountType: 'page' })
const th = acct({ platform: 'threads', accountId: 't1' })

const calledUrl = (i = 0) => new URL(String(fetchMock.mock.calls[i][0]))
const calledBody = (i = 0) => new URLSearchParams(String(fetchMock.mock.calls[i][1]?.body))

beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  captured.length = 0
  for (const k of Object.keys(store)) delete store[k]
})

describe('the gate (META_COMMENTS_APPROVED, the reply permissions)', () => {
  it('is off outside META_COMMENTS_APPROVED: only the allow-listed accounts moderate, only on Threads and Facebook', () => {
    expect(META_COMMENTS_APPROVED.has('threads_manage_replies')).toBe(false)
    expect(META_COMMENTS_APPROVED.has('pages_manage_engagement')).toBe(false)
    expect(canModerateComments('threads', { ownerId: REVIEWER })).toBe(true)
    expect(canModerateComments('facebook', { ownerId: REVIEWER })).toBe(true)
    expect(canModerateComments('threads', { ownerId: OUTSIDER })).toBe(false)
    expect(canModerateComments('instagram', { ownerId: REVIEWER })).toBe(false)
    expect(canModerateComments('x', { ownerId: REVIEWER })).toBe(false)
  })
})

describe('Threads', () => {
  it('reads hide_status only when moderating; only top-level replies by others can be hidden', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          { id: 'r1', text: 'top', username: 'ana', timestamp: '2026-11-20T10:00:00+0000', replied_to: { id: 'm1' }, hide_status: 'HIDDEN' },
          { id: 'r2', text: 'under', username: 'bo', timestamp: '2026-11-20T11:00:00+0000', replied_to: { id: 'r1' }, hide_status: 'NOT_HUSHED' },
          { id: 'r3', text: 'mine', username: 'me', timestamp: '2026-11-20T12:00:00+0000', replied_to: { id: 'm1' } },
        ],
      }),
    )
    const page = await threadsComments.listComments(th, 'm1', { limit: 20, moderation: true })
    expect(calledUrl().searchParams.get('fields')).toContain('hide_status')
    const r1 = page.comments.find((c) => c.id === 'r1')!
    expect(r1).toMatchObject({ hidden: true, canHide: true })
    expect(r1.replies?.[0]).toMatchObject({ id: 'r2', hidden: false, canHide: false })
    expect(page.comments.find((c) => c.id === 'r3')).toMatchObject({ isOwn: true, canHide: false })

    fetchMock.mockResolvedValueOnce(json({ data: [] }))
    await threadsComments.listComments(th, 'm1', { limit: 20 })
    expect(calledUrl(1).searchParams.get('fields')).not.toContain('hide_status')
  })

  it('hides and unhides on manage_reply', async () => {
    fetchMock.mockImplementation(async () => json({ success: true }))
    await threadsComments.setCommentHidden!(th, 'r1', true)
    expect(calledUrl().pathname).toBe('/v1.0/r1/manage_reply')
    expect(calledBody().get('hide')).toBe('true')
    await threadsComments.setCommentHidden!(th, 'r1', false)
    expect(calledBody(1).get('hide')).toBe('false')
  })

  it('a token without threads_manage_replies is a permission error naming the scopes', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { message: '(#10) no permission', code: 10 } }, 400))
    const error = await threadsComments.setCommentHidden!(th, 'r1', true).catch((e: unknown) => e)
    expect(isCommentsPlatformError(error) && error.kind).toBe('permission')
    expect(isCommentsPlatformError(error) && error.scopes).toEqual(THREADS_COMMENTS_REPLY_SCOPES)
  })
})

describe('Facebook', () => {
  it('reads is_hidden / can_hide when moderating; the Page cannot hide its own comment', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          { id: 'c1', message: 'hi', from: { id: 'v1', name: 'Visitor' }, created_time: '2026-11-20T10:00:00+0000', is_hidden: true, can_hide: true },
          { id: 'c2', message: 'ours', from: { id: 'page1', name: 'Acme Page' }, created_time: '2026-11-20T11:00:00+0000', is_hidden: false, can_hide: true },
        ],
      }),
    )
    const page = await facebookComments.listComments(fb, 'page1_post1', { limit: 20, moderation: true })
    expect(calledUrl().searchParams.get('fields')).toContain('is_hidden')
    expect(page.comments.find((c) => c.id === 'c1')).toMatchObject({ hidden: true, canHide: true })
    expect(page.comments.find((c) => c.id === 'c2')).toMatchObject({ hidden: false, canHide: false })
  })

  it('falls back to the plain fields when Meta refuses the moderation ones', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ error: { message: 'Tried accessing nonexisting field (is_hidden)', code: 100 } }, 400))
      .mockResolvedValueOnce(json({ data: [{ id: 'c1', message: 'hi', from: { id: 'v1', name: 'V' } }] }))
    const page = await facebookComments.listComments(fb, 'page1_post1', { limit: 20, moderation: true })
    expect(calledUrl(1).searchParams.get('fields')).not.toContain('is_hidden')
    expect(page.comments[0]).not.toHaveProperty('hidden')
  })

  it('hides with is_hidden on the comment', async () => {
    fetchMock.mockResolvedValueOnce(json({ success: true }))
    await facebookComments.setCommentHidden!(fb, 'c1', true)
    expect(calledUrl().pathname).toBe('/v21.0/c1')
    expect(calledBody().get('is_hidden')).toBe('true')
  })
})

describe('through the service', () => {
  const POST = 'post0000000000000001'
  const seed = (platform: string, account: Doc) => {
    col('posts')[POST] = { workspaceId: 'ws1', platform, accountId: 'acc1', platformStatus: { [platform]: { status: 'success', postId: 'm1' } } }
    col('social_accounts').acc1 = { platform, isActive: true, accessToken: 'tok', accountName: 'me', accountHandle: '@me', ...account }
  }

  it('an allow-listed owner sees moderation and hides, counted', async () => {
    seed('threads', { ownerId: REVIEWER, accountId: 't1' })
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: 'r1', text: 'x', username: 'ana', replied_to: { id: 'm1' }, hide_status: 'NOT_HUSHED' }] }))
    expect(await listPostComments(POST, { actorId: 'u1' })).toMatchObject({ ok: true, moderation: { allowed: true }, comments: [{ id: 'r1', canHide: true }] })
    fetchMock.mockResolvedValueOnce(json({ success: true }))
    expect(await setPostCommentHidden(POST, 'r1', true, { actorId: 'u1' })).toEqual({ ok: true, postId: POST, platform: 'threads', commentId: 'r1', hidden: true })
    expect(captured.map((c) => c.event)).toEqual(['post_comments_viewed', 'comment_hidden_set'])
  })

  it('a network without moderation refuses before any call, counted as a hide refusal', async () => {
    seed('mastodon', { ownerId: REVIEWER, instanceUrl: 'https://m.example' })
    expect(await setPostCommentHidden(POST, 'c1', true, { actorId: 'u1' })).toMatchObject({ ok: false, code: 'comments_unsupported', status: 409 })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(captured).toEqual([{ event: 'comments_refused', props: expect.objectContaining({ action: 'hide', code: 'comments_unsupported' }) }])
  })

  it('a refused hide is a platform_error with words for it', async () => {
    seed('facebook', { ownerId: REVIEWER, accountId: 'page1' })
    fetchMock.mockResolvedValueOnce(json({ error: { message: 'bad', code: 100 } }, 400))
    expect(await setPostCommentHidden(POST, 'c1', true, { actorId: 'u1' })).toMatchObject({
      code: 'platform_error',
      message: expect.stringContaining('refused to hide or unhide'),
    })
  })

  it('an empty comment id is refused', async () => {
    expect(await setPostCommentHidden(POST, ' ', true, { actorId: 'u1' })).toMatchObject({ code: 'invalid_text', status: 400 })
  })
})

describe('Threads who can reply', () => {
  it('takes Threads reply_control values, and the default stores nothing', () => {
    expect(THREADS_REPLY_CONTROLS).toEqual(['everyone', 'accounts_you_follow', 'followers_only', 'mentioned_only', 'parent_post_author_only'])
    expect(replyControlFor({ acc1: { replyControl: 'accounts_you_follow' } }, 'acc1')).toBe('accounts_you_follow')
    expect(replyControlFor({ acc1: { replyControl: 'everyone' } }, 'acc1')).toBeUndefined()
    expect(replyControlFor({ acc1: { replyControl: 'nobody' } }, 'acc1')).toBeUndefined()
    expect(replyControlFor(undefined, 'acc1')).toBeUndefined()
  })

  it('is an editor field, not carried past the composer', () => {
    expect(carriedMetadata({ acc1: { replyControl: 'mentioned_only', playlist: 'p' } })).toEqual({ acc1: { playlist: 'p' } })
  })
})
