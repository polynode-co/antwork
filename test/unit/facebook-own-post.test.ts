/**
 * Finding a Page's own post for its comments: a Reel by its video id, a post
 * by its bare id, one with no caption, and never another Page's. The real
 * Facebook fetcher runs against a stubbed Graph API.
 */
type Doc = Record<string, unknown>
let posts: Array<Doc & { platformStatus: { facebook: { postId: string; status: string } } }> = []
const account = { workspaceId: 'ws1', platform: 'facebook', accountId: '100', accountName: 'Page', isActive: true, accessToken: 'tok' }
const accountUpdates: Doc[] = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({ id, exists: name === 'social_accounts' && id === 'acc1', data: () => account }),
        update: async (d: Doc) => void accountUpdates.push(d),
      }),
      where: (_field: string, _op: string, ids: string[]) => ({
        limit: () => ({
          get: async () => ({ docs: posts.filter((p) => ids.includes(p.platformStatus.facebook.postId)).map((p) => ({ data: () => p })) }),
        }),
      }),
    }),
  }),
}))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: async () => 'tok' }))
jest.mock('@/lib/utils', () => ({ ...jest.requireActual('@/lib/utils'), sleep: async () => undefined }))
jest.mock('@/lib/webhooks/emit', () => ({ emitAccountEvent: async () => undefined }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: async () => undefined }))

import { fetchPlatformPosts, findOwnPlatformPost } from '@/lib/platforms/common/fetch-platform-posts'
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor'
import { facebookPostRef } from '@/lib/platforms/facebook/own-post'
import type { SocialAccount } from '@/types/database'

let feed: Doc[] = []
let reels: () => Response
const calls: string[] = []
const find = (idOrPermalink: string) => findOwnPlatformPost({ workspaceId: 'ws1', accountId: 'acc1', platform: 'facebook', idOrPermalink })
const published = (postId: string, over: Doc = {}) => ({
  accountId: 'acc1',
  workspaceId: 'ws1',
  platformStatus: { facebook: { postId, status: 'success' } },
  ...over,
})
const item = (id: string, message: string | undefined, permalink_url?: string) => ({ id, message, permalink_url, created_time: '2026-12-01T00:00:00Z' })

beforeEach(() => {
  posts = []
  feed = [item('100_1', 'words', 'https://www.facebook.com/acme/posts/1'), item('100_2', undefined), item('100_3', 'clip', 'https://www.facebook.com/acme/videos/33/')]
  reels = () => Response.json({ data: [{ id: '55' }] })
  calls.length = 0
  accountUpdates.length = 0
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  global.fetch = jest.fn(async (input: string) => {
    calls.push(new URL(input).pathname)
    return input.includes('/video_reels') ? reels() : Response.json({ data: feed })
  }) as unknown as typeof fetch
})
afterEach(() => jest.restoreAllMocks())

describe('a Reel Antwork published', () => {
  it.each(['777', '100_777', 'https://www.facebook.com/reel/777', 'https://m.facebook.com/reel/777/?s=1'])('is found by %s, with no Facebook read', async (wanted) => {
    posts = [published('777')]
    expect(await find(wanted)).toEqual({ ok: true, id: '777' })
    expect(calls).toEqual([])
  })

  it.each([
    ['from another account', { accountId: 'acc2' }],
    ['in another workspace', { workspaceId: 'ws2' }],
    ['as a story', { platformMetadata: { acc1: { publishType: 'story' } } }],
    ['without success', { platformStatus: { facebook: { postId: '777', status: 'failed' } } }],
  ])('is not taken from a post that went out %s', async (_, over) => {
    posts = [published('777', over)]
    expect(await find('777')).toEqual({ ok: false, reason: 'not_own_post' })
  })
})

describe("a post made on Facebook", () => {
  it("is found in the feed by either id, and by its video's id", async () => {
    expect(await find('100_1')).toEqual({ ok: true, id: '100_1' })
    expect(await find('1')).toEqual({ ok: true, id: '100_1' })
    expect(await find('33')).toEqual({ ok: true, id: '100_3' })
    expect(await find('https://www.facebook.com/watch/?v=33')).toEqual({ ok: true, id: '100_3' })
  })

  it('is found with no caption, which listing the posts still leaves out', async () => {
    expect(await find('100_2')).toEqual({ ok: true, id: '100_2' })
    const listed = await fetchPlatformPosts({ workspaceId: 'ws1', accountId: 'acc1', platform: 'facebook', maxPosts: 25 })
    expect(listed.ok && listed.posts.map((p) => (p as { id: string }).id)).toEqual(['100_1', '100_3'])
  })

  it("is found among the Page's own Reels", async () => {
    expect(await find('55')).toEqual({ ok: true, id: '55' })
    expect(await find('100_55')).toEqual({ ok: true, id: '55' })
  })
})

describe('a link ending in <pageId>_<postId>', () => {
  // The link Antwork itself gives for a published Facebook post.
  const link = constructPlatformUrl('facebook', '100_1', account as unknown as SocialAccount)!

  it('finds the post Antwork published, with no Facebook read', async () => {
    posts = [published('100_1')]
    expect(await find(link)).toEqual({ ok: true, id: '100_1' })
    expect(calls).toEqual([])
  })

  it('finds the post in the feed', async () => {
    expect(await find(link)).toEqual({ ok: true, id: '100_1' })
  })
})

describe('anything else', () => {
  it.each(['999', '200_1', '200_55', 'https://www.facebook.com/acme/posts/200_1', 'https://www.facebook.com/reel/999', 'https://www.facebook.com/watch/?v=999'])('%s is not an own post', async (wanted) => {
    expect(await find(wanted)).toEqual({ ok: false, reason: 'not_own_post' })
  })

  it('a Page whose Reels Facebook will not list keeps the answer of its feed', async () => {
    reels = () => Response.json({ error: { code: 100 } }, { status: 400 })
    expect(await find('999')).toEqual({ ok: false, reason: 'not_own_post' })
  })

  it('Facebook failing is "could not check", not "not yours"', async () => {
    reels = () => new Response('', { status: 503 })
    expect(await find('999')).toMatchObject({ ok: false, reason: 'unreadable', outcome: { reason: 'platform_error', status: 503 } })
  })

  it('a revoked token asks for a reconnect and marks the account', async () => {
    reels = () => Response.json({ error: { code: 190, message: 'Error validating access token' } }, { status: 400 })
    expect(await find('999')).toMatchObject({ reason: 'unreadable', outcome: { status: 401 } })
    expect(accountUpdates).toEqual([expect.objectContaining({ tokenHealthStatus: 'needs_reconnection' })])
  })
})

it('facebookPostRef reads ids and facebook.com links only', () => {
  expect(facebookPostRef('100_5')).toEqual({ pageId: '100', id: '5' })
  expect(facebookPostRef('https://www.facebook.com/acme/videos/title/5/')).toEqual({ pageId: null, id: '5' })
  expect(facebookPostRef('https://www.facebook.com/acme/posts/100_5')).toEqual({ pageId: '100', id: '5' })
  expect(facebookPostRef('https://notfacebook.com/reel/5')).toBeNull()
  expect(facebookPostRef('https://www.facebook.com/acme/posts/pfbid0')).toBeNull()
  expect(facebookPostRef(undefined)).toBeNull()
})
