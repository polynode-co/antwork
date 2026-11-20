/**
 * The Free discovery preview (#2944): a count, top topics and formats, never
 * the posts; the searched words are not a topic, and one post is not a trend.
 */
import { discoveryPreview } from '@/lib/platforms/discovery/preview'
import type { DiscoveredPost } from '@/lib/platforms/discovery/types'

const post = (text: string, format: DiscoveredPost['format'] = 'text'): DiscoveredPost => ({
  id: text,
  text,
  url: null,
  author: { handle: 'a', followers: 1 },
  publishedAt: null,
  format,
  metrics: {},
  signal: 1,
  outlierScore: 1,
  traits: { length: 'short', firstLine: text, hashtags: 0, hasLink: false, hasQuestion: false },
})

it('ranks shared hashtags and words, skips the query, stopwords, links and one-offs', () => {
  const preview = discoveryPreview(
    [
      post('Ambience rain video for #sleep https://x.co/abc with that cozy fireplace'),
      post('New #sleep ambience: rain and fireplace', 'video'),
      post('#Sleep sounds, fireplace crackle', 'video'),
      post('A lonely unique word here'),
    ],
    '#ambience',
  )
  expect(preview.postCount).toBe(4)
  expect(preview.topTopics).toEqual([
    { topic: '#sleep', posts: 3 },
    { topic: 'fireplace', posts: 3 },
    { topic: 'rain', posts: 2 },
  ])
  expect(preview.topTopics.map((t) => t.topic)).not.toContain('ambience')
  expect(preview.topTopics.map((t) => t.topic)).not.toContain('that')
  expect(preview.formats).toEqual([
    { format: 'text', posts: 2 },
    { format: 'video', posts: 2 },
  ])
})

it('answers an empty read with a zero count', () => {
  expect(discoveryPreview([], 'x')).toEqual({ postCount: 0, topTopics: [], formats: [] })
})
