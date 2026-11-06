/**
 * Viral discovery ranks by how far a post beat its baseline, not by raw
 * likes, and describes each post by the traits the AI compares. Fixtures in
 * the shape each network's fetcher returns.
 */
import { rankDiscovered, signalMetric, signalOf, traitsOf } from '@/lib/platforms/discovery/rank'
import type { RawDiscoveredPost } from '@/lib/platforms/discovery/types'

const post = (id: string, followers: number | null, metrics: RawDiscoveredPost['metrics'], text = `post ${id}`): RawDiscoveredPost => ({
  id,
  text,
  url: `https://example.com/${id}`,
  author: { handle: `@${id}`, followers },
  publishedAt: '2026-11-05T10:00:00Z',
  format: 'text',
  metrics,
})

describe('signal', () => {
  it('follows the network ranking: engagement on X, Bluesky and Mastodon, views on YouTube', () => {
    expect(signalMetric('x')).toBe('engagement')
    expect(signalMetric('bluesky')).toBe('engagement')
    expect(signalMetric('mastodon')).toBe('engagement')
    expect(signalMetric('youtube')).toBe('impressions')
  })

  it('adds every public interaction on X and only views on YouTube', () => {
    const x = post('a', 100, { likes: 10, comments: 2, shares: 3, quotes: 1, bookmarks: 4, views: 9000 })
    expect(signalOf('x', x)).toBe(20)
    expect(signalOf('youtube', x)).toBe(9000)
  })
})

describe('outlierScore', () => {
  it('ranks a small account breakout above a big account ordinary post on a search (X)', () => {
    const { posts, scoreBasis } = rankDiscovered(
      'x',
      [
        post('big', 1_000_000, { likes: 2000 }),
        post('small', 1_000, { likes: 300 }),
        post('mid', 10_000, { likes: 50 }),
      ],
      'search',
    )
    expect(scoreBasis).toBe('followers')
    expect(posts.map((p) => p.id)).toEqual(['small', 'mid', 'big'])
    // Per follower: 0.002, 0.3, 0.005; the median is 0.005.
    expect(posts[0].outlierScore).toBe(60)
    expect(posts[1].outlierScore).toBe(1)
  })

  it("gives a hidden follower count the set's median, so one hidden channel does not switch a search to raw views", () => {
    const { posts, scoreBasis } = rankDiscovered(
      'bluesky',
      [post('a', null, { likes: 100 }), post('b', 500, { likes: 400 }), post('c', 800, { likes: 200 })],
      'search',
    )
    expect(scoreBasis).toBe('followers')
    // a is read as 650 followers (median of 500 and 800): 100/650; b 400/500; c 200/800.
    expect(posts.map((p) => [p.id, p.outlierScore])).toEqual([
      ['b', 3.2],
      ['c', 1],
      ['a', 0.62],
    ])
  })

  it('falls back to the raw signal when most follower counts are unknown', () => {
    const { posts, scoreBasis } = rankDiscovered(
      'bluesky',
      [post('a', null, { likes: 10 }), post('b', null, { likes: 40 }), post('c', 80, { likes: 20 })],
      'search',
    )
    expect(scoreBasis).toBe('set')
    expect(posts.map((p) => p.id)).toEqual(['b', 'c', 'a'])
  })

  it('ranks a tiny channel that beat its size above a big one with more raw views (YouTube)', () => {
    const { posts } = rankDiscovered(
      'youtube',
      [post('big', 217000, { views: 23731 }), post('tiny', 19, { views: 1261 }), post('hidden', null, { views: 3086 })],
      'search',
    )
    expect(posts[0].id).toBe('tiny')
  })

  it('compares a creator with their own median (YouTube views)', () => {
    const { posts, scoreBasis } = rankDiscovered(
      'youtube',
      [post('v1', 5000, { views: 1000 }), post('v2', 5000, { views: 4000 }), post('v3', 5000, { views: 1200 }), post('v4', 5000, { views: 800 })],
      'account',
    )
    expect(scoreBasis).toBe('author')
    expect(posts[0].id).toBe('v2')
    // Median of 800, 1000, 1200, 4000 is 1100.
    expect(posts[0].outlierScore).toBe(3.64)
  })

  it('does not divide by a zero median (Mastodon, most posts with nothing)', () => {
    const { posts } = rankDiscovered(
      'mastodon',
      [post('a', 10, { likes: 0 }), post('b', 10, { likes: 0 }), post('c', 10, { likes: 9 })],
      'account',
    )
    expect(posts[0].id).toBe('c')
    expect(Number.isFinite(posts[0].outlierScore)).toBe(true)
    expect(posts[0].outlierScore).toBe(3)
  })

  it('answers an empty set', () => {
    expect(rankDiscovered('x', [], 'search')).toEqual({ posts: [], scoreBasis: 'set' })
  })
})

describe('traits', () => {
  it('uses the sharedTraits length buckets and reads the hook', () => {
    const t = traitsOf('\nI quit my job to build this.\nHere is what happened #buildinpublic #indie https://x.co/a')
    expect(t).toEqual({
      length: 'short (≤100 characters)',
      firstLine: 'I quit my job to build this.',
      hashtags: 2,
      hasLink: true,
      hasQuestion: false,
    })
  })

  it('flags a question in either language and buckets long posts', () => {
    expect(traitsOf('¿Qué harías tú').hasQuestion).toBe(true)
    expect(traitsOf('a'.repeat(401)).length).toBe('long (over 400 characters)')
    expect(traitsOf('a'.repeat(150)).length).toBe('medium (101-400 characters)')
  })

  it('clips long text to DISCOVERED_TEXT_MAX but reads traits from the full text', () => {
    const long = `Hook line\n${'x'.repeat(2000)} https://example.com`
    const { posts } = rankDiscovered('youtube', [post('a', 10, { views: 5 }, long)], 'account')
    expect([...posts[0].text].length).toBe(601)
    expect(posts[0].text.endsWith('…')).toBe(true)
    expect(posts[0].traits.hasLink).toBe(true)
  })

  it('measures a tiny account against a floor, so 23 views on a 3-subscriber channel is not viral', () => {
    const { posts } = rankDiscovered(
      'youtube',
      [post('micro', 3, { views: 23 }), post('real', 5000, { views: 60000 }), post('mid', 20000, { views: 20000 })],
      'search',
    )
    expect(posts[0].id).toBe('real')
    expect(posts.at(-1)?.id).toBe('micro')
  })
})
