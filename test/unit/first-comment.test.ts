import fs from 'node:fs'
import path from 'node:path'

/**
 * The first comment (`platformMetadata[accountId].firstComment`): posted by the
 * publish route right after a Facebook or LinkedIn post goes live.
 *
 * Pinned here: the post counts as published whatever the comment does, a
 * comment refused for a missing scope is recorded as `missing_permission`
 * rather than thrown, and nothing in this path can fail the publish.
 */

jest.mock('@/lib/platforms/common/token-utils', () => ({
  ensureValidToken: async () => undefined,
}))
jest.mock('@/lib/platforms/linkedin/token', () => ({
  refreshLinkedInToken: async () => undefined,
}))

import {
  FIRST_COMMENT_MAX,
  firstCommentFor,
  firstCommentTooLong,
  postFirstComment,
  supportsFirstComment,
  tagFirstComment,
} from '@/lib/platforms/common/first-comment'
import type { SocialAccount } from '@/types/database'

const linkedin = {
  id: 'li1',
  platform: 'linkedin',
  accountId: 'abc',
  accountName: 'Iker',
  accountType: 'personal',
  accessToken: 'tok',
} as unknown as SocialAccount

const facebook = {
  id: 'fb1',
  platform: 'facebook',
  accountId: '111',
  accountName: 'Page',
  accessToken: 'page-tok',
} as unknown as SocialAccount

function respond(status: number, body: unknown = {}, headers: Record<string, string> = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
}

const fetchMock = jest.fn()
beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(console, 'log').mockImplementation(() => {})
})

describe('first comment settings', () => {
  it('reads the trimmed per-account value, nothing for other accounts', () => {
    const meta = { li1: { firstComment: '  link: https://x.co  ' }, other: { firstComment: 'no' } }
    expect(firstCommentFor(meta, 'li1')).toBe('link: https://x.co')
    expect(firstCommentFor(meta, 'nope')).toBeUndefined()
    expect(firstCommentFor({ li1: { firstComment: '   ' } }, 'li1')).toBeUndefined()
    expect(firstCommentFor(undefined, 'li1')).toBeUndefined()
  })

  it('is Facebook and LinkedIn only', () => {
    expect(supportsFirstComment('linkedin')).toBe(true)
    // Built, but off until the connect flow requests pages_manage_engagement.
    expect(supportsFirstComment('facebook')).toBe(false)
    expect(supportsFirstComment('instagram')).toBe(false)
    expect(supportsFirstComment('x')).toBe(false)
  })

  it('knows each platform limit', () => {
    expect(firstCommentTooLong('linkedin', 'a'.repeat(FIRST_COMMENT_MAX.linkedin))).toBe(false)
    expect(firstCommentTooLong('linkedin', 'a'.repeat(FIRST_COMMENT_MAX.linkedin + 1))).toBe(true)
    expect(firstCommentTooLong('facebook', 'a'.repeat(FIRST_COMMENT_MAX.linkedin + 1))).toBe(false)
  })

  it('tags own-domain links, and ships as written when tagging would overflow', () => {
    const tagged = tagFirstComment('linkedin', 'Read it: https://antwork.io/blog', { website: 'https://antwork.io' })
    expect(tagged).toContain('utm_source=linkedin')
    const long = 'x'.repeat(FIRST_COMMENT_MAX.linkedin - 20) + ' antwork.io/a'
    expect(tagFirstComment('linkedin', long, { website: 'https://antwork.io' })).toBe(long)
  })
})

describe('postFirstComment', () => {
  it('posts a LinkedIn comment on the published URN', async () => {
    fetchMock.mockResolvedValueOnce(respond(201, {}, { 'x-restli-id': 'c-1' }))
    const out = await postFirstComment('linkedin', linkedin, 'urn:li:share:9', 'hello')
    expect(out).toEqual({ status: 'posted', commentId: 'c-1' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`https://api.linkedin.com/rest/socialActions/${encodeURIComponent('urn:li:share:9')}/comments`)
    expect(JSON.parse(init.body)).toMatchObject({ actor: 'urn:li:person:abc', message: { text: 'hello' } })
  })

  it('records a LinkedIn 403 (connected before the comment scope) as missing_permission, never throws', async () => {
    fetchMock.mockResolvedValue(respond(403, { message: 'Not enough permissions' }))
    const out = await postFirstComment('linkedin', linkedin, 'urn:li:share:9', 'hello')
    expect(out).toMatchObject({ status: 'failed', reason: 'missing_permission' })
    expect(out.status === 'failed' && out.errorMessage).toMatch(/Reconnect/)
  })

  it('posts a Facebook comment on the feed post id with the Page token', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { id: '111_222_333' }))
    const out = await postFirstComment('facebook', facebook, '111_222', 'hi')
    expect(out).toEqual({ status: 'posted', commentId: '111_222_333' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://graph.facebook.com/v21.0/111_222/comments')
    expect(JSON.parse(init.body)).toEqual({ message: 'hi', access_token: 'page-tok' })
  })

  it("reads Meta's 400 permission error (code 200) as missing_permission", async () => {
    fetchMock.mockResolvedValueOnce(
      respond(400, { error: { message: '(#200) requires pages_manage_engagement', type: 'OAuthException', code: 200 } }),
    )
    const out = await postFirstComment('facebook', facebook, '111_222', 'hi')
    expect(out).toMatchObject({ status: 'failed', reason: 'missing_permission' })
  })

  it('calls any other refusal platform_rejected', async () => {
    fetchMock.mockResolvedValueOnce(respond(400, { error: { message: 'bad', code: 100 } }))
    const out = await postFirstComment('facebook', facebook, '111_222', 'hi')
    expect(out).toMatchObject({ status: 'failed', reason: 'platform_rejected' })
  })

  it('calls a non-HTTP failure unexpected', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    const out = await postFirstComment('facebook', facebook, '111_222', 'hi')
    expect(out).toMatchObject({ status: 'failed', reason: 'unexpected' })
  })

  it('refuses without calling the platform when there is no post id or the text is too long', async () => {
    expect(await postFirstComment('linkedin', linkedin, undefined, 'hi')).toMatchObject({ reason: 'no_post_id' })
    expect(
      await postFirstComment('linkedin', linkedin, 'urn:li:share:9', 'a'.repeat(FIRST_COMMENT_MAX.linkedin + 1)),
    ).toMatchObject({ reason: 'too_long' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('publish route wiring', () => {
  const ROUTE = fs.readFileSync(path.join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

  it('comments only after the post is written as published', () => {
    const published = ROUTE.indexOf("status: 'published',")
    const comment = ROUTE.indexOf('await postFirstComment(')
    expect(published).toBeGreaterThan(-1)
    expect(comment).toBeGreaterThan(published)
  })

  it('records the outcome on the post without letting the write fail the publish', () => {
    const block = ROUTE.slice(ROUTE.indexOf('await postFirstComment('))
    expect(block.slice(0, 600)).toMatch(/firstCommentStatus: firstCommentOutcome[\s\S]*catch \(error\)/)
  })

  it('reports a failed comment as a product event, not an exception', () => {
    expect(ROUTE).toMatch(/captureServer\(post\.ownerId, EVENTS\.FIRST_COMMENT_FAILED/)
    const block = ROUTE.slice(ROUTE.indexOf('let firstCommentOutcome'), ROUTE.indexOf('rememberPostDefaults('))
    expect(block).not.toMatch(/reportServerError/)
  })

  it('skips a Facebook Story, which has no comments', () => {
    expect(ROUTE).toMatch(/isFacebookStoryPost\(post\)\s*\n?\s*\? \{ status: 'skipped', reason: 'story' \}/)
  })
})
