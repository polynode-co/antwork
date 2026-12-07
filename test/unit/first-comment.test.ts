/**
 * The first comment: which platforms take one, how it is set through the
 * shared settings table, and what `postFirstComment` does with each answer.
 * The post itself is never failed by any of it.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn(), set: jest.fn() }) }) }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import type { SocialAccount } from '@/types/database'
import {
  FIRST_COMMENT_PLATFORMS,
  firstCommentFor,
  firstCommentMax,
  supportsFirstComment,
} from '@/lib/platforms/common/first-comment'
import { NOT_READY_RETRY_DELAYS_SECONDS, firstCommentCommenter, postFirstComment } from '@/lib/comments/first-comment'
import { mastodonComments } from '@/lib/platforms/mastodon/comments'
import { commentActor, linkedinComments } from '@/lib/platforms/linkedin/comments'
import { CommentsPlatformError } from '@/lib/comments/types'
import { normalizePlatformOptions } from '@/lib/posts/draft-input'
import { reportServerError } from '@/lib/server-error-reporting'

const mastodon = {
  id: 'acc-m', platform: 'mastodon', accountId: 'm.example:109', accountName: 'Me', accountHandle: 'me@m.example',
  instanceUrl: 'https://m.example', accessToken: 'tok', isActive: true,
} as unknown as SocialAccount

afterEach(() => jest.restoreAllMocks())

describe('which platforms take a first comment', () => {
  it('is every network whose comments Antwork can write, with its own limit', () => {
    expect(FIRST_COMMENT_PLATFORMS.sort()).toEqual(
      ['bluesky', 'facebook', 'instagram', 'linkedin', 'mastodon', 'threads', 'youtube'].sort(),
    )
    expect(firstCommentMax('linkedin')).toBe(1250)
    expect(firstCommentMax('bluesky')).toBe(300)
  })

  it('leaves X out: a self-reply is a billed post, and a link in it would get around x_link_requires_paid', () => {
    expect(supportsFirstComment('x')).toBe(false)
    expect(supportsFirstComment('tiktok')).toBe(false)
  })

  it('reads the comment off the account\'s own settings, trimmed', () => {
    expect(firstCommentFor({ a1: { firstComment: '  link: https://x.io ' } }, 'a1')).toBe('link: https://x.io')
    expect(firstCommentFor({ a1: { firstComment: '   ' } }, 'a1')).toBeUndefined()
    expect(firstCommentFor({ a2: { firstComment: 'other' } }, 'a1')).toBeUndefined()
    expect(firstCommentFor(undefined, 'a1')).toBeUndefined()
  })
})

describe('setting it: the same postSettings check for MCP and the API', () => {
  it('takes firstComment on LinkedIn and stores it trimmed', () => {
    expect(normalizePlatformOptions('linkedin', { firstComment: ' Read more: https://a.io ' }, { caller: 'mcp' })).toEqual({
      patch: { firstComment: 'Read more: https://a.io' },
    })
  })

  it('refuses one over the platform limit, on both surfaces', () => {
    const long = 'x'.repeat(301)
    expect(normalizePlatformOptions('bluesky', { firstComment: long }, { caller: 'mcp' })).toMatchObject({
      error: expect.stringContaining('limit is 300'),
    })
    expect(normalizePlatformOptions('bluesky', { firstComment: long }, { caller: 'api' })).toMatchObject({
      error: 'invalid_option',
    })
  })

  it('is not a setting on X', () => {
    expect(normalizePlatformOptions('x', { firstComment: 'hi' }, { caller: 'api' })).toMatchObject({ error: 'invalid_option' })
  })
})

describe('who comments', () => {
  it('writes on a LinkedIn personal profile as the member, and on a page as the organization', () => {
    expect(commentActor({ accountId: '42', accountType: 'personal' } as unknown as SocialAccount)).toBe('urn:li:person:42')
    expect(commentActor({ accountId: '7', accountType: 'organization' } as unknown as SocialAccount)).toBe('urn:li:organization:7')
    expect('adapter' in firstCommentCommenter('linkedin', { accountType: 'personal' })).toBe(true)
  })

  it('skips YouTube for an owner not yet asked for the reply scope, with the reason', () => {
    const commenter = firstCommentCommenter('youtube', { accountType: 'personal', ownerId: 'someone-else' })
    expect(commenter).toEqual({ skip: expect.any(String) })
  })
})

describe('postFirstComment', () => {
  const base = { platform: 'mastodon', account: mastodon, platformPostId: '111', text: 'Link: https://a.io' }

  it('posts it through the network\'s comment adapter, on the post itself', async () => {
    const spy = jest.spyOn(mastodonComments, 'replyToComment').mockResolvedValue({
      id: 'c1', parentId: '111', author: { name: 'Me', handle: null, avatarUrl: null }, text: base.text, createdAt: null, canReply: true,
    })
    await expect(postFirstComment(base)).resolves.toEqual({ status: 'posted', commentId: 'c1' })
    expect(spy).toHaveBeenCalledWith(mastodon, '111', null, base.text)
  })

  it('skips a story, which has no comments', async () => {
    await expect(postFirstComment({ ...base, platform: 'instagram', publishType: 'story' })).resolves.toMatchObject({
      status: 'skipped',
      reason: 'story',
    })
  })

  it('fails soft without a post id or over the limit', async () => {
    await expect(postFirstComment({ ...base, platformPostId: undefined })).resolves.toMatchObject({ status: 'failed', reason: 'no_post_id' })
    await expect(postFirstComment({ ...base, text: 'x'.repeat(501) })).resolves.toMatchObject({ status: 'failed', reason: 'too_long' })
  })

  it('records a refused permission as a reconnect, and another refusal as rejected, without reporting either', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest.spyOn(mastodonComments, 'replyToComment').mockRejectedValueOnce(new CommentsPlatformError('mastodon', 'auth', 401, 'no'))
    await expect(postFirstComment(base)).resolves.toMatchObject({ status: 'failed', reason: 'missing_permission' })
    jest.spyOn(mastodonComments, 'replyToComment').mockRejectedValueOnce(new CommentsPlatformError('mastodon', 'rejected', 422, 'dup'))
    await expect(postFirstComment(base)).resolves.toMatchObject({ status: 'failed', reason: 'platform_rejected' })
    expect(reportServerError).not.toHaveBeenCalled()
  })

  const stubWait = () => jest.fn<Promise<void>, [number]>(async () => undefined)

  describe('a LinkedIn post still processing (404 until LinkedIn has the video ready)', () => {
    const linkedin = {
      id: 'acc-l', platform: 'linkedin', accountId: '123', accountType: 'personal', accountName: 'Me', accessToken: 'tok', isActive: true,
    } as unknown as SocialAccount
    const li = { platform: 'linkedin', account: linkedin, platformPostId: 'urn:li:ugcPost:1', text: 'Repo: https://a.io' }
    const notFound = () => new CommentsPlatformError('linkedin', 'not_found', 404, 'Received error for urn:li:ugcPost:1')
    const posted = { id: 'urn:li:comment:(urn:li:ugcPost:1,9)', parentId: null, author: { name: 'Me', handle: null, avatarUrl: null }, text: li.text, createdAt: null, canReply: true }

    it('waits and tries again until LinkedIn takes it', async () => {
      const spy = jest.spyOn(linkedinComments, 'replyToComment')
        .mockRejectedValueOnce(notFound())
        .mockRejectedValueOnce(notFound())
        .mockResolvedValueOnce(posted)
      const wait = stubWait()
      await expect(postFirstComment({ ...li, wait })).resolves.toEqual({ status: 'posted', commentId: posted.id })
      expect(spy).toHaveBeenCalledTimes(3)
      expect(wait.mock.calls.map(([ms]) => ms)).toEqual([10_000, 20_000])
    })

    it('gives up after about four minutes as not_ready, telling the user to paste it', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {})
      const spy = jest.spyOn(linkedinComments, 'replyToComment').mockRejectedValue(notFound())
      const wait = stubWait()
      const outcome = await postFirstComment({ ...li, wait })
      expect(outcome).toMatchObject({ status: 'failed', reason: 'not_ready' })
      expect((outcome as { message: string }).message).toMatch(/Paste it as a comment/)
      const delays = NOT_READY_RETRY_DELAYS_SECONDS.linkedin
      expect(spy).toHaveBeenCalledTimes(delays.length + 1)
      expect(delays.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(300)
      expect(reportServerError).not.toHaveBeenCalled()
    })

    it('does not wait on any other refusal', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {})
      jest.spyOn(linkedinComments, 'replyToComment').mockRejectedValueOnce(new CommentsPlatformError('linkedin', 'rejected', 422, 'no'))
      const wait = stubWait()
      await expect(postFirstComment({ ...li, wait })).resolves.toMatchObject({ status: 'failed', reason: 'platform_rejected' })
      expect(wait).not.toHaveBeenCalled()
    })
  })

  it('does not wait on a 404 from a network that answers it at once', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest.spyOn(mastodonComments, 'replyToComment').mockRejectedValueOnce(new CommentsPlatformError('mastodon', 'not_found', 404, 'gone'))
    const wait = stubWait()
    await expect(postFirstComment({ ...base, wait })).resolves.toMatchObject({ status: 'failed', reason: 'platform_rejected' })
    expect(wait).not.toHaveBeenCalled()
  })

  it('reports our own defect as an exception, and still never throws', async () => {
    jest.spyOn(mastodonComments, 'replyToComment').mockRejectedValueOnce(new TypeError('boom'))
    await expect(postFirstComment(base)).resolves.toMatchObject({ status: 'failed', reason: 'unexpected' })
    expect(reportServerError).toHaveBeenCalledWith(expect.any(TypeError), 'publish.first_comment', { platform: 'mastodon' })
  })
})
