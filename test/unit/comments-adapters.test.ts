/**
 * What each comments adapter asks its network for, and how it maps the
 * answer to `Comment`: Mastodon, Bluesky, LinkedIn company pages, YouTube.
 * The fixtures are trimmed from each API's documented response shapes.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn(), set: jest.fn() }) }) }),
}))
jest.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.216.34', family: 4 }] }))

import type { SocialAccount } from '@/types/database'
import { mastodonComments } from '@/lib/platforms/mastodon/comments'
import { blueskyComments } from '@/lib/platforms/bluesky/comments'
import { linkedinComments } from '@/lib/platforms/linkedin/comments'
import { youtubeComments } from '@/lib/platforms/youtube/comments'
import { isCommentsPlatformError } from '@/lib/comments/types'
import { nestOneLevel } from '@/lib/comments/tree'

const fetchMock = jest.fn()
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })

beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

const inFuture = new Date(Date.now() + 30 * 24 * 3600 * 1000)

async function refusal(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a refusal')
}

describe('nestOneLevel', () => {
  it('puts every reply under its top-level comment, newest comments first, replies oldest first', () => {
    const c = (id: string, parentId: string | null, createdAt: string) => ({
      id, parentId, createdAt, text: id, canReply: true, author: { name: id, handle: null, avatarUrl: null },
    })
    const out = nestOneLevel(
      [c('a', 'root', '2026-10-01'), c('b', 'root', '2026-10-03'), c('a1', 'a', '2026-10-04'), c('a1x', 'a1', '2026-10-02'), c('orphan', 'gone', '2026-10-05')],
      'root',
    )
    expect(out.map((x) => x.id)).toEqual(['orphan', 'b', 'a'])
    expect(out[2].replies!.map((x) => x.id)).toEqual(['a1x', 'a1'])
    expect(out[2].replies![0].parentId).toBe('a1')
  })
})

describe('Mastodon', () => {
  const account = {
    id: 'acc1', platform: 'mastodon', accountId: 'm.example:109', accountName: 'Me', accountHandle: 'me@m.example',
    instanceUrl: 'https://m.example', accessToken: 'tok', isActive: true,
  } as unknown as SocialAccount

  it('reads the context and nests the descendants', async () => {
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      expect(url.href).toBe('https://m.example/api/v1/statuses/555/context')
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok')
      return json({
        ancestors: [],
        descendants: [
          { id: '1', in_reply_to_id: '555', content: '<p>Nice <a href="x">post</a></p>', created_at: '2026-10-20T10:00:00Z', favourites_count: 2, url: 'https://m.example/@ana/1', account: { id: '7', acct: 'ana@other.social', display_name: 'Ana', avatar_static: 'https://a/ana.png' } },
          { id: '2', in_reply_to_id: '1', content: '<p>Thanks!</p>', created_at: '2026-10-20T11:00:00Z', account: { id: '109', acct: 'me', display_name: 'Me' } },
        ],
      })
    })
    const page = await mastodonComments.listComments(account, '555', { limit: 20 })
    expect(page.nextCursor).toBeNull()
    expect(page.comments).toHaveLength(1)
    const [top] = page.comments
    expect(top).toMatchObject({
      id: '1', parentId: '555', text: 'Nice post', likeCount: 2, url: 'https://m.example/@ana/1',
      author: { name: 'Ana', handle: '@ana@other.social', avatarUrl: 'https://a/ana.png' },
      mention: '@ana@other.social ', isOwn: false, canReply: true,
    })
    expect(top.replies).toHaveLength(1)
    expect(top.replies![0]).toMatchObject({ id: '2', parentId: '1', isOwn: true })
    expect(top.replies![0].mention).toBeUndefined()
  })

  it('replies with in_reply_to_id, to the post when no comment is named', async () => {
    const bodies: unknown[] = []
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://m.example/api/v1/statuses')
      expect(init?.method).toBe('POST')
      bodies.push(JSON.parse(String(init?.body)))
      return json({ id: '9', in_reply_to_id: '1', content: '<p>hi</p>', created_at: '2026-10-21T00:00:00Z', account: { id: '109', acct: 'me' } })
    })
    const reply = await mastodonComments.replyToComment!(account, '555', '1', '@ana@other.social hi')
    await mastodonComments.replyToComment!(account, '555', null, 'to the post')
    expect(bodies).toEqual([
      { status: '@ana@other.social hi', in_reply_to_id: '1' },
      { status: 'to the post', in_reply_to_id: '555' },
    ])
    expect(reply).toMatchObject({ id: '9', parentId: '1', isOwn: true, text: 'hi' })
  })

  it('turns a 401 into an auth refusal', async () => {
    fetchMock.mockResolvedValue(json({ error: 'The access token is invalid' }, 401))
    const error = await refusal(mastodonComments.listComments(account, '555', { limit: 20 }))
    expect(isCommentsPlatformError(error)).toBe(true)
    expect(error).toMatchObject({ kind: 'auth', status: 401, platform: 'mastodon' })
  })
})

describe('Bluesky', () => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const ACCESS = `${b64({ alg: 'ES256K' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`
  const account = {
    id: 'acc1', platform: 'bluesky', accountId: 'did:plc:me', accountName: 'Me', accountHandle: 'me.bsky.social',
    pdsUrl: 'https://pds.example.com', accessToken: ACCESS, refreshToken: 'r', isActive: true,
  } as unknown as SocialAccount
  const ROOT = 'at://did:plc:me/app.bsky.feed.post/root'
  const view = (rkey: string, did: string, handle: string, text: string, createdAt: string) => ({
    uri: `at://${did}/app.bsky.feed.post/${rkey}`, cid: `cid-${rkey}`,
    author: { did, handle, displayName: handle.split('.')[0], avatar: `https://cdn/${rkey}.jpg` },
    record: { text, createdAt }, likeCount: 1,
  })

  it('reads the thread from the public AppView and flattens it to one level', async () => {
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = new URL(String(input))
      expect(url.origin + url.pathname).toBe('https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread')
      expect(url.searchParams.get('uri')).toBe(ROOT)
      return json({
        thread: {
          $type: 'app.bsky.feed.defs#threadViewPost',
          post: { uri: ROOT, cid: 'cid-root' },
          replies: [
            {
              $type: 'app.bsky.feed.defs#threadViewPost',
              post: view('r1', 'did:plc:ana', 'ana.bsky.social', 'first', '2026-10-20T10:00:00Z'),
              replies: [{ $type: 'app.bsky.feed.defs#threadViewPost', post: view('r2', 'did:plc:me', 'me.bsky.social', 'thanks', '2026-10-20T11:00:00Z'), replies: [] }],
            },
            { $type: 'app.bsky.feed.defs#blockedPost', uri: 'at://x' },
          ],
        },
      })
    })
    const page = await blueskyComments.listComments(account, `${ROOT}|cid-root`, { limit: 20 })
    expect(page.comments).toHaveLength(1)
    expect(page.comments[0]).toMatchObject({
      id: 'at://did:plc:ana/app.bsky.feed.post/r1|cid-r1',
      parentId: `${ROOT}|cid-root`,
      text: 'first',
      author: { name: 'ana', handle: '@ana.bsky.social' },
      url: 'https://bsky.app/profile/ana.bsky.social/post/r1',
    })
    expect(page.comments[0].replies![0]).toMatchObject({ parentId: 'at://did:plc:ana/app.bsky.feed.post/r1|cid-r1', isOwn: true })
  })

  it('replies with the post as root and the comment as parent', async () => {
    let record: Record<string, unknown> | undefined
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      expect(url.href).toBe('https://pds.example.com/xrpc/com.atproto.repo.createRecord')
      const body = JSON.parse(String(init?.body))
      expect(body.repo).toBe('did:plc:me')
      record = body.record
      return json({ uri: 'at://did:plc:me/app.bsky.feed.post/new', cid: 'cid-new' })
    })
    const reply = await blueskyComments.replyToComment!(account, `${ROOT}|cid-root`, 'at://did:plc:ana/app.bsky.feed.post/r1|cid-r1', 'thank you')
    expect(record).toMatchObject({
      $type: 'app.bsky.feed.post',
      text: 'thank you',
      reply: { root: { uri: ROOT, cid: 'cid-root' }, parent: { uri: 'at://did:plc:ana/app.bsky.feed.post/r1', cid: 'cid-r1' } },
    })
    expect(reply).toMatchObject({ id: 'at://did:plc:me/app.bsky.feed.post/new|cid-new', isOwn: true, text: 'thank you' })
  })
})

describe('LinkedIn (company pages)', () => {
  const account = {
    id: 'acc1', platform: 'linkedin', accountId: '12345', accountType: 'organization', accountName: 'Polynode',
    accessToken: 'li-tok', refreshToken: 'r', expiresAt: inFuture, isActive: true,
  } as unknown as SocialAccount
  const liKey = (urn: string) => encodeURIComponent(urn).replace(/\(/g, '%28').replace(/\)/g, '%29')
  const POST = 'urn:li:share:777'
  const C1 = 'urn:li:comment:(urn:li:activity:777,1)'

  it('lists comments, expands replies, and names only the page itself', async () => {
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      const headers = init?.headers as Record<string, string>
      expect(headers.Authorization).toBe('Bearer li-tok')
      expect(headers['LinkedIn-Version']).toMatch(/^\d{6}$/)
      if (url.startsWith(`https://api.linkedin.com/rest/socialActions/${liKey(POST)}/comments`)) {
        expect(url).toContain('start=0&count=20')
        return json({
          paging: { start: 0, count: 20, total: 25 },
          elements: [{ commentUrn: C1, actor: 'urn:li:person:abc', message: { text: 'Great' }, created: { time: Date.UTC(2026, 9, 20) }, likesSummary: { totalLikes: 3 }, commentsSummary: { aggregatedTotalComments: 1 } }],
        })
      }
      expect(url).toContain('%28')
      expect(url).toBe(`https://api.linkedin.com/rest/socialActions/${liKey(C1)}/comments?start=0&count=50`)
      return json({ elements: [{ commentUrn: 'urn:li:comment:(urn:li:activity:777,2)', actor: 'urn:li:organization:12345', parentComment: C1, message: { text: 'Thanks' }, created: { time: Date.UTC(2026, 9, 21) } }] })
    })
    const page = await linkedinComments.listComments(account, POST, { limit: 20 })
    expect(page.nextCursor).toBe('1')
    expect(page.comments[0]).toMatchObject({ id: C1, text: 'Great', likeCount: 3, author: { name: '' }, isOwn: false })
    expect(page.comments[0].replies![0]).toMatchObject({ parentId: C1, author: { name: 'Polynode' }, isOwn: true })
  })

  it('replies as the organization, nested replies under the parent comment', async () => {
    const calls: Array<{ url: string; body: unknown }> = []
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) })
      return json({ commentUrn: 'urn:li:comment:(urn:li:activity:777,3)', created: { time: Date.UTC(2026, 9, 22) } }, 201)
    })
    const reply = await linkedinComments.replyToComment!(account, POST, C1, 'Thank you')
    await linkedinComments.replyToComment!(account, POST, null, 'To everyone')
    expect(calls[0]).toEqual({
      url: `https://api.linkedin.com/rest/socialActions/${liKey(C1)}/comments`,
      body: { actor: 'urn:li:organization:12345', object: 'urn:li:activity:777', message: { text: 'Thank you' }, parentComment: C1 },
    })
    expect(calls[1]).toEqual({
      url: `https://api.linkedin.com/rest/socialActions/${liKey(POST)}/comments`,
      body: { actor: 'urn:li:organization:12345', object: POST, message: { text: 'To everyone' } },
    })
    expect(reply).toMatchObject({ id: 'urn:li:comment:(urn:li:activity:777,3)', parentId: C1, isOwn: true })
  })

  it('a 403 (scope or page role missing) is an auth refusal', async () => {
    fetchMock.mockResolvedValue(new Response('{"message":"Not enough permissions"}', { status: 403 }))
    const error = await refusal(linkedinComments.listComments(account, POST, { limit: 20 }))
    expect(error).toMatchObject({ kind: 'auth', status: 403, platform: 'linkedin' })
  })
})

describe('YouTube (read)', () => {
  const account = {
    id: 'acc1', platform: 'youtube', accountId: 'UC1', accountName: 'Chan', accessToken: 'yt-tok', isActive: true,
  } as unknown as SocialAccount

  it('maps commentThreads with their replies, and pages by token', async () => {
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = new URL(String(input))
      expect(url.pathname).toBe('/youtube/v3/commentThreads')
      expect(url.searchParams.get('videoId')).toBe('vid1')
      expect(url.searchParams.get('pageToken')).toBe('tok2')
      return json({
        nextPageToken: 'tok3',
        items: [{
          id: 't1',
          snippet: { videoId: 'vid1', topLevelComment: { id: 'c1', snippet: { authorDisplayName: 'Ana', authorChannelUrl: 'http://www.youtube.com/@ana', textOriginal: 'Loved it', publishedAt: '2026-10-20T10:00:00Z', likeCount: 4 } } },
          replies: { comments: [{ id: 'c1.r1', snippet: { authorDisplayName: 'Chan', textOriginal: 'Thanks', publishedAt: '2026-10-20T12:00:00Z', parentId: 'c1' } }] },
        }],
      })
    })
    const page = await youtubeComments.listComments(account, 'vid1', { cursor: 'tok2', limit: 20 })
    expect(page.nextCursor).toBe('tok3')
    expect(page.comments[0]).toMatchObject({ id: 'c1', text: 'Loved it', likeCount: 4, canReply: true, author: { name: 'Ana', handle: '@ana' } })
    // YouTube threads one level: only a top-level comment can be a parentId.
    expect(page.comments[0].replies![0]).toMatchObject({ id: 'c1.r1', parentId: 'c1', canReply: false })
  })

  it('a video with comments turned off is an empty list', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":{"errors":[{"reason":"commentsDisabled"}]}}', { status: 403 }))
    await expect(youtubeComments.listComments(account, 'vid1', { limit: 20 })).resolves.toEqual({ comments: [], nextCursor: null })
  })
})

describe('YouTube replies (youtube.force-ssl)', () => {
  const account = {
    id: 'acc1', platform: 'youtube', accountId: 'UC1', accountName: 'Chan', accessToken: 'yt-tok', isActive: true,
  } as unknown as SocialAccount
  const sent = (i: number) => ({ url: new URL(String(fetchMock.mock.calls[i][0])), init: fetchMock.mock.calls[i][1] as RequestInit })

  it('answers a comment with comments.insert (parentId)', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'c1.r2', snippet: { textOriginal: 'Thanks!', parentId: 'c1', authorChannelId: { value: 'UC1' }, publishedAt: '2026-10-28T10:00:00Z' } }))
    const reply = await youtubeComments.replyToComment!(account, 'vid1', 'c1', 'Thanks!')
    const { url, init } = sent(0)
    expect(url.pathname).toBe('/youtube/v3/comments')
    expect(url.searchParams.get('part')).toBe('snippet')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer yt-tok')
    expect(JSON.parse(String(init.body))).toEqual({ snippet: { parentId: 'c1', textOriginal: 'Thanks!' } })
    expect(reply).toMatchObject({ id: 'c1.r2', parentId: 'c1', text: 'Thanks!', isOwn: true, canReply: false })
  })

  it('comments on the video itself with commentThreads.insert', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 't9', snippet: { videoId: 'vid1', topLevelComment: { id: 'c9', snippet: { textOriginal: 'Hello all' } } } }))
    const reply = await youtubeComments.replyToComment!(account, 'vid1', null, 'Hello all')
    const { url, init } = sent(0)
    expect(url.pathname).toBe('/youtube/v3/commentThreads')
    expect(JSON.parse(String(init.body))).toEqual({ snippet: { videoId: 'vid1', topLevelComment: { snippet: { textOriginal: 'Hello all' } } } })
    expect(reply).toMatchObject({ id: 'c9', parentId: null, text: 'Hello all', author: { name: 'Chan' } })
  })

  it('a token without the scope is a permission error carrying youtube.force-ssl', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 403, errors: [{ reason: 'insufficientPermissions' }] } }, 403))
    let error: unknown
    try {
      await youtubeComments.replyToComment!(account, 'vid1', 'c1', 'x')
    } catch (e) {
      error = e
    }
    expect(isCommentsPlatformError(error) && error.kind).toBe('permission')
    expect(isCommentsPlatformError(error) && error.scopes).toEqual(['https://www.googleapis.com/auth/youtube.force-ssl'])
  })

  it('a reply on a video with comments off is refused, not swallowed', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"error":{"errors":[{"reason":"commentsDisabled"}]}}', { status: 403 }))
    await expect(youtubeComments.replyToComment!(account, 'vid1', 'c1', 'x')).rejects.toMatchObject({ kind: 'rejected' })
  })
})
