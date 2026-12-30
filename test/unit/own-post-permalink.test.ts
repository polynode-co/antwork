/**
 * Finding an account's own post by its link: the post the link names, also
 * where the network keeps the post's id in the query (YouTube's `v`), and
 * whatever tracking parameters came with it.
 */
const mockPosts: Array<{ platformPostId: string; permalink: string }> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ id, exists: true, data: () => ({ workspaceId: 'ws1', isActive: true, accessToken: 't' }) }),
        set: async () => undefined,
      }),
    }),
  }),
}))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: async () => 't' }))
jest.mock('@/lib/platforms/common/post-fetchers', () => ({
  getRefreshFn: async () => undefined,
  getFetcher: async () => ({ fetchHistoricalPosts: async () => mockPosts.map((p) => ({ id: '', text: 'a post', publishedAt: new Date(), mediaType: 'text', ...p })) }),
}))

import { findOwnPlatformPost } from '@/lib/platforms/common/fetch-platform-posts'

const NOT_OWN = { ok: false, reason: 'not_own_post' }
const find = (platform: string, idOrPermalink: string) => findOwnPlatformPost({ workspaceId: 'ws1', accountId: 'acc1', platform, idOrPermalink })
const own = (...posts: Array<[id: string, permalink: string]>) => {
  mockPosts.splice(0, mockPosts.length, ...posts.map(([platformPostId, permalink]) => ({ platformPostId, permalink })))
}

describe('YouTube', () => {
  beforeEach(() => own(['newest', 'https://www.youtube.com/watch?v=newest'], ['Older', 'https://www.youtube.com/watch?v=Older']))

  it('finds the video the link names, not the newest', async () => {
    expect(await find('youtube', 'https://www.youtube.com/watch?v=Older')).toEqual({ ok: true, id: 'Older' })
    expect(await find('youtube', 'https://www.youtube.com/watch?v=newest')).toEqual({ ok: true, id: 'newest' })
  })

  it.each([
    'https://www.youtube.com/watch?v=Older&t=30s&utm_source=mail',
    'https://www.youtube.com/watch?si=share&v=Older#top',
    ' https://WWW.youtube.com/watch/?v=Older ',
  ])('ignores everything else in the link: %s', async (link) => {
    expect(await find('youtube', link)).toEqual({ ok: true, id: 'Older' })
  })

  it.each([
    ["another channel's video", 'https://www.youtube.com/watch?v=foreign'],
    ['an id that differs only in case', 'https://www.youtube.com/watch?v=older'],
    ['a watch link with no video', 'https://www.youtube.com/watch'],
    ['an own id in another parameter', 'https://www.youtube.com/watch?v=foreign&list=Older'],
  ])('refuses %s', async (_, link) => {
    expect(await find('youtube', link)).toEqual(NOT_OWN)
  })
})

it('Facebook: a permalink.php link is the post its story_fbid names', async () => {
  const link = (id: string) => `https://www.facebook.com/permalink.php?story_fbid=${id}&id=100`
  own(['100_1', link('pfbidA')], ['100_2', link('pfbidB')])
  expect(await find('facebook', `${link('pfbidB')}&ref=share`)).toEqual({ ok: true, id: '100_2' })
  expect(await find('facebook', link('pfbidC'))).toEqual(NOT_OWN)
})

it.each([
  ['threads', 'https://www.threads.net/@acme/post/abc'],
  ['mastodon', 'https://mastodon.social/@acme/111'],
  ['bluesky', 'https://bsky.app/profile/example.bsky.social/post/abc'],
  ['x', 'https://x.com/acme/status/111'],
  ['linkedin', 'https://www.linkedin.com/feed/update/urn:li:share:111'],
])('%s: the id is in the path, so the whole query is ignored', async (platform, permalink) => {
  own(['first', `${permalink}0`], ['wanted', permalink])
  expect(await find(platform, `${permalink}/?v=1&utm_source=mail`)).toEqual({ ok: true, id: 'wanted' })
  expect(await find(platform, `${permalink}9`)).toEqual(NOT_OWN)
})
