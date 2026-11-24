/**
 * Threads' native topic tag (#3301): `platform_options.topicTag` / API
 * `options.threads.topicTag` / the composer's "Topic", sent as `topic_tag`,
 * and Threads' `hashtags` turned into it instead of appended to the text.
 */

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: jest.fn() })),
  getAdminStorage: jest.fn(),
}))
jest.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: jest.fn() } }))

import { normalizeTopicTag, topicTagFor, topicTagProblem, validTopicTag } from '@/lib/platforms/threads/topic-tag'
import { normalizePlatformOptions, platformSettingFields } from '@/lib/posts/draft-input'
import { foldHashtagsForPlatform, HASHTAG_FIELD_PLATFORMS } from '@/lib/posts/fold-hashtags'
import { dispatchText } from '@/lib/posts/post-readiness'
import { carriedMetadata } from '@/lib/posts/editor-carried-metadata'
import { publishToThreads } from '@/lib/platforms/threads/publisher'
import type { ScheduledPost, SocialAccount } from '@/types/database'

describe('the topic value', () => {
  it('takes spaces, drops a leading # and squeezes whitespace', () => {
    expect(normalizeTopicTag('#Coffee   Threads ')).toBe('Coffee Threads')
    expect(topicTagProblem('Coffee Threads')).toBeNull()
    expect(validTopicTag(' #Café ')).toBe('Café')
  })

  it('refuses what Threads refuses: over 50 characters, a period, an ampersand', () => {
    expect(topicTagProblem('x'.repeat(51))).toMatch(/51 characters; the limit is 50/)
    expect(topicTagProblem('x'.repeat(50))).toBeNull()
    expect(topicTagProblem('Node.js')).toMatch(/period/)
    expect(topicTagProblem('Rock & Roll')).toMatch(/ampersand/)
    expect(validTopicTag('Rock & Roll')).toBeUndefined()
  })

  it("reads this account's topic from platformMetadata", () => {
    expect(topicTagFor({ acc1: { topicTag: 'Coffee Threads' } }, 'acc1')).toBe('Coffee Threads')
    expect(topicTagFor({ acc1: { topicTag: 'a.b' } }, 'acc1')).toBeUndefined()
    expect(topicTagFor({ acc2: { topicTag: 'x' } }, 'acc1')).toBeUndefined()
    expect(topicTagFor(undefined, 'acc1')).toBeUndefined()
  })

  it('is a composer-written key, not carried as an unknown one', () => {
    expect(carriedMetadata({ acc1: { topicTag: 'Coffee', playlist: 'p' } })).toEqual({ acc1: { playlist: 'p' } })
  })
})

describe('platform_options.topicTag', () => {
  it('is a Threads setting in the shared postSettings table', () => {
    expect(platformSettingFields('threads').map((f) => f.key)).toContain('topicTag')
  })

  it('stores a topic with spaces, normalized', () => {
    for (const caller of ['mcp', 'api'] as const) {
      expect(normalizePlatformOptions('threads', { topicTag: '#Coffee  Threads' }, { caller })).toEqual({
        patch: { topicTag: 'Coffee Threads' },
      })
    }
  })

  it('clears with an empty string or null', () => {
    expect(normalizePlatformOptions('threads', { topicTag: '' }, { caller: 'mcp', allowActions: true })).toEqual({ patch: { topicTag: null } })
    expect(normalizePlatformOptions('threads', { topicTag: null }, { caller: 'mcp', allowActions: true })).toEqual({ patch: { topicTag: null } })
  })

  it('refuses a topic Threads would refuse, in each caller’s shape', () => {
    expect(normalizePlatformOptions('threads', { topicTag: 'Rock & Roll' }, { caller: 'mcp' })).toEqual({
      error: expect.stringMatching(/^topicTag cannot contain .*Threads takes one topic per post\.$/),
    })
    const api = normalizePlatformOptions('threads', { topicTag: 'x'.repeat(60) }, { caller: 'api' })
    expect(api).toMatchObject({ error: 'invalid_option', problems: [{ field: 'topicTag' }] })
  })
})

describe('hashtags on a Threads post', () => {
  it('are never appended to the text', () => {
    expect(HASHTAG_FIELD_PLATFORMS.has('threads')).toBe(true)
    expect(dispatchText({ platform: 'threads', text: 'Morning pour', content: { hashtags: ['cafe'] } } as never)).toBe('Morning pour')
  })

  it('one becomes the topic, with a note, and the text is unchanged', () => {
    const folded = foldHashtagsForPlatform('threads', 'Morning pour', ['#Cafe'])
    expect(folded).toMatchObject({ text: 'Morning pour', hashtags: [], topicTag: 'Cafe' })
    expect(folded.note).toMatch(/"Cafe" is the post's topic/)
  })

  it('a multi-word one keeps its spaces', () => {
    expect(foldHashtagsForPlatform('threads', 'x', ['Coffee Threads']).topicTag).toBe('Coffee Threads')
  })

  it('several are not kept, and the note says Threads takes one topic', () => {
    const folded = foldHashtagsForPlatform('threads', 'Morning pour', ['cafe', 'coffee'])
    expect(folded).toEqual({
      text: 'Morning pour',
      hashtags: [],
      note: expect.stringMatching(/Threads takes one topic per post, set with platform_options\.topicTag.*2 were given/),
    })
  })

  it('one Threads would refuse is not kept either', () => {
    const folded = foldHashtagsForPlatform('threads', 'x', ['Node.js'])
    expect(folded.topicTag).toBeUndefined()
    expect(folded.note).toMatch(/"Node\.js" cannot contain a period/)
  })

  it('other platforms still fold them into the text', () => {
    expect(foldHashtagsForPlatform('x', 'Hi', ['ai'])).toEqual({ text: 'Hi\n\n#ai', hashtags: [] })
  })
})

describe('publishToThreads', () => {
  const account = { id: 'acc1', accountId: 'th-1', accountName: 'cafe', accessToken: 'tok' } as unknown as SocialAccount
  let bodies: Array<Record<string, unknown>>

  beforeEach(() => {
    bodies = []
    global.fetch = jest.fn(async (_url: unknown, init?: { body?: unknown }) => {
      if (typeof init?.body === 'string') bodies.push(JSON.parse(init.body))
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: '123', status: 'FINISHED', permalink: 'https://www.threads.net/@cafe/post/abc' }),
        text: async () => '',
      }
    }) as unknown as typeof fetch
    jest.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => jest.restoreAllMocks())

  const post = (extra: Partial<ScheduledPost>) =>
    ({ id: 'p1', content: { text: 'Morning pour', mediaUrls: [] }, ...extra }) as unknown as ScheduledPost

  it('sends the topic as topic_tag on the container, not in the text', async () => {
    await publishToThreads(account, post({ platformMetadata: { acc1: { topicTag: 'Coffee Threads' } } } as never))
    expect(bodies[0]).toMatchObject({ media_type: 'TEXT', text: 'Morning pour', topic_tag: 'Coffee Threads' })
  })

  it('uses a single stored hashtag as the topic for an older draft', async () => {
    await publishToThreads(account, post({ content: { text: 'Morning pour', mediaUrls: [], hashtags: ['Cafe'] } } as never))
    expect(bodies[0]).toMatchObject({ text: 'Morning pour', topic_tag: 'Cafe' })
  })

  it('sends no topic_tag when the post has none', async () => {
    await publishToThreads(account, post({}))
    expect(bodies[0]).not.toHaveProperty('topic_tag')
  })
})
